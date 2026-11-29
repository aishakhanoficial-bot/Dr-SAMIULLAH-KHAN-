import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage';
import { auth, db, handleFirestoreError, isStaticHosting, OperationType, storage } from '../lib/firebase';
import { INITIAL_10_MEDICINES, INITIAL_STORE_SETTINGS } from '../data/initialCatalog';
import {
  type AdminNotification,
  type BackupLog,
  type CartItem,
  type FcmTokenRecord,
  type Medicine,
  type NotificationLog,
  type Order,
  type OrderCancellation,
  type OrderStatus,
  type OrderTracker,
  type Review,
  type StoreSettings,
  VALIDATION_LIMITS,
} from '../types/store';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function generateOrderId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ORD-${code}`;
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  try {
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    }
    if (ts instanceof Date) {
      return ts.toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' });
    }
  } catch {
    return '—';
  }
  return '—';
}

export function formatPkr(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-PK')}`;
}

export async function uploadMediaToStorage(
  file: File,
  folder: 'medicines' | 'reviews' | 'branding'
): Promise<{ url: string; storagePath: string }> {
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const path = `${folder}/${Date.now()}_${cleanName}`;
  const fileRef = storageRef(storage, path);
  try {
    const snap = await uploadBytes(fileRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    const url = await getDownloadURL(snap.ref);
    return { url, storagePath: path };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Firebase Storage upload failed (${msg}). Verify Firebase Storage is enabled and storage.rules are deployed in your Firebase Console.`
    );
  }
}

export async function removeMediaFromStorage(storagePath?: string): Promise<void> {
  if (!storagePath) return;
  try {
    await deleteObject(storageRef(storage, storagePath));
  } catch (err) {
    console.warn('Could not delete old file from Firebase Storage:', err);
  }
}

export function subscribeStoreSettings(
  onData: (settings: StoreSettings) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'storeSettings/main';
  return onSnapshot(
    doc(db, 'storeSettings', 'main'),
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as StoreSettings);
      } else {
        onData({ ...INITIAL_STORE_SETTINGS });
      }
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveStoreSettings(settings: StoreSettings): Promise<void> {
  const path = 'storeSettings/main';
  try {
    await setDoc(doc(db, 'storeSettings', 'main'), {
      storeName: settings.storeName.trim().slice(0, 100) || 'Dr. Samiullah Khan',
      contactNumber: settings.contactNumber.trim().slice(0, 32) || '0312 686 5001',
      logoUrl: (settings.logoUrl || '').slice(0, 1024),
      logoStoragePath: (settings.logoStoragePath || '').slice(0, 512),
      currency: 'PKR',
      deliveryCharges: Math.max(0, Number(settings.deliveryCharges) || 0),
      freeDeliveryThreshold: Math.max(0, Number(settings.freeDeliveryThreshold) || 0),
      cancellationPolicy: (settings.cancellationPolicy || '').slice(0, 1000),
      storeAvailable: Boolean(settings.storeAvailable),
      soundNotificationsEnabled: Boolean(settings.soundNotificationsEnabled),
      pushNotificationsEnabled: Boolean(settings.pushNotificationsEnabled),
      whatsappNotificationsEnabled: Boolean(settings.whatsappNotificationsEnabled),
      whatsappDestinationNumber: (settings.whatsappDestinationNumber || '').trim().slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeMedicines(
  onData: (medicines: Medicine[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'medicines';
  const q = query(collection(db, path), orderBy('slotOrder', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Medicine[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Medicine, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveMedicine(
  input: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<string> {
  const id = (input.id && /^[a-zA-Z0-9_-]+$/.test(input.id) ? input.id : makeSafeId('med')).slice(0, 128);
  const path = `medicines/${id}`;
  try {
    const existingSnap = await getDoc(doc(db, 'medicines', id));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data().createdAt : null;

    await setDoc(doc(db, 'medicines', id), {
      name: input.name.trim().slice(0, VALIDATION_LIMITS.NAME_MAX),
      genericName: (input.genericName || '').trim().slice(0, 120),
      category: input.category.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX),
      description: input.description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
      dosage: (input.dosage || '').trim().slice(0, 300),
      manufacturer: (input.manufacturer || '').trim().slice(0, 120),
      packSize: (input.packSize || '').trim().slice(0, 80),
      warnings: (input.warnings || '').trim().slice(0, 600),
      pricePkr: Math.max(0, Number(input.pricePkr) || 0),
      stock: Math.max(0, Math.floor(Number(input.stock) || 0)),
      available: Boolean(input.available),
      prescriptionRequired: Boolean(input.prescriptionRequired),
      imageUrl: (input.imageUrl || '').slice(0, 1024),
      storagePath: (input.storagePath || '').slice(0, 512),
      slotOrder: Math.max(0, Number(input.slotOrder) || 99),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMedicine(medicine: Medicine): Promise<void> {
  const path = `medicines/${medicine.id}`;
  try {
    await deleteDoc(doc(db, 'medicines', medicine.id));
    if (medicine.storagePath) {
      await removeMediaFromStorage(medicine.storagePath);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function initializeAdminAndCatalog(): Promise<{
  seededMedicinesCount: number;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Must be signed in to initialize administrator account.');

  // 1. Create / verify admin document
  const adminRef = doc(db, 'admins', user.uid);
  const adminSnap = await getDoc(adminRef);
  if (!adminSnap.exists()) {
    await setDoc(adminRef, {
      uid: user.uid,
      email: user.email || '',
      displayName: (user.displayName || 'Store Administrator').slice(0, 120),
      role: 'admin',
      createdAt: serverTimestamp(),
    });
  }

  // 2. Initialize Store Settings if absent
  const settingsRef = doc(db, 'storeSettings', 'main');
  const settingsSnap = await getDoc(settingsRef);
  if (!settingsSnap.exists()) {
    await setDoc(settingsRef, {
      ...INITIAL_STORE_SETTINGS,
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Seed 10 starter medicines only if collection is currently empty
  const existingMeds = await getDocs(collection(db, 'medicines'));
  let seededCount = 0;
  if (existingMeds.empty) {
    const batch = writeBatch(db);
    for (const item of INITIAL_10_MEDICINES) {
      const medRef = doc(db, 'medicines', item.id);
      batch.set(medRef, {
        name: item.name,
        genericName: item.genericName,
        category: item.category,
        description: item.description,
        dosage: item.dosage,
        manufacturer: item.manufacturer,
        packSize: item.packSize,
        warnings: item.warnings,
        pricePkr: item.pricePkr,
        stock: item.stock,
        available: item.available,
        prescriptionRequired: item.prescriptionRequired,
        imageUrl: item.imageUrl,
        storagePath: '',
        slotOrder: item.slotOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      seededCount += 1;
    }
    await batch.commit();
  }

  return { seededMedicinesCount: seededCount };
}

async function dispatchWhatsAppAlert(payload: {
  eventType: 'new_order' | 'cancellation_request' | 'order_cancelled' | 'test';
  destinationPhone: string;
  orderId?: string;
  customerName?: string;
  customerPhone?: string;
  medicineSummary?: string;
  quantity?: number;
  totalPkr?: number;
  deliveryAddress?: string;
  status?: string;
  cancellationDate?: string;
  reason?: string;
}): Promise<{ delivered: boolean; error?: string }> {
  try {
    if (isStaticHosting()) {
      return {
        delivered: false,
        error:
          'WhatsApp Business API dispatch requires the Node.js backend (server.ts). Your order/cancellation was saved in Cloud Firestore.',
      };
    }
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    const resp = await fetch('/api/notifications/whatsapp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        delivered: false,
        error: 'WhatsApp server endpoint (/api/notifications/whatsapp) is unavailable on static hosting.',
      };
    }
    const data = (await resp.json()) as { delivered?: boolean; error?: string };
    return { delivered: Boolean(data.delivered), error: data.error };
  } catch (err) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : 'Network error contacting WhatsApp server endpoint.',
    };
  }
}

async function dispatchPushToSavedAdminTokens(title: string, body: string, data: Record<string, string>) {
  try {
    if (isStaticHosting()) {
      return {
        delivered: false,
        error: 'Server FCM HTTP v1 push requires the Node.js backend (server.ts).',
      };
    }
    if (!auth.currentUser) return { delivered: false, error: 'Push requires admin session context for token lookup.' };
    const snap = await getDocs(collection(db, 'fcmTokens'));
    const tokens = snap.docs.map((d) => String(d.data().token || '')).filter(Boolean);
    if (tokens.length === 0) {
      return { delivered: false, error: 'No registered Android/Web FCM tokens.' };
    }
    const resp = await fetch('/api/notifications/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokens, title, body, data }),
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        delivered: false,
        error: 'Push server endpoint (/api/notifications/push) is unavailable on static hosting.',
      };
    }
    const resJson = (await resp.json()) as { delivered?: boolean; error?: string };
    return { delivered: Boolean(resJson.delivered), error: resJson.error };
  } catch (err) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : 'Network error sending FCM push notification.',
    };
  }
}

export async function logNotificationDelivery(entry: {
  channel: 'in_app' | 'fcm_push' | 'whatsapp';
  eventType: string;
  relatedId: string;
  destination?: string;
  status: 'sent' | 'failed';
  errorMessage?: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const id = makeSafeId('nlog');
    await setDoc(doc(db, 'notificationLogs', id), {
      channel: entry.channel,
      eventType: entry.eventType.slice(0, 60),
      relatedId: entry.relatedId.slice(0, 128),
      destination: (entry.destination || '').slice(0, 200),
      status: entry.status,
      errorMessage: (entry.errorMessage || '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-admin callers cannot write notificationLogs; admin listeners log on delivery
  }
}

export async function placeCustomerOrder(
  input: {
    customerName: string;
    customerPhone: string;
    deliveryAddress: string;
    city: string;
    notes: string;
    cart: CartItem[];
    prescriptionConfirmed: boolean;
  },
  settings: StoreSettings
): Promise<{
  orderId: string;
  totalPkr: number;
  whatsappResult?: { delivered: boolean; error?: string };
}> {
  if (input.cart.length === 0) {
    throw new Error('Your cart is empty.');
  }

  const orderId = generateOrderId();
  const items = input.cart.map((c) => ({
    medicineId: c.medicine.id,
    name: c.medicine.name.slice(0, 100),
    pricePkr: c.medicine.pricePkr,
    quantity: c.quantity,
    prescriptionRequired: c.medicine.prescriptionRequired,
  }));
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalPkr = items.reduce((sum, item) => sum + item.pricePkr * item.quantity, 0);
  const deliveryChargesPkr =
    subtotalPkr >= settings.freeDeliveryThreshold ? 0 : settings.deliveryCharges;
  const totalPkr = subtotalPkr + deliveryChargesPkr;
  const medicineSummary = items
    .map((i) => `${i.name} (x${i.quantity})`)
    .join(', ')
    .slice(0, 390);

  const normalizedPhone = input.customerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);
  const customerName = input.customerName.trim().slice(0, VALIDATION_LIMITS.CUSTOMER_NAME_MAX);
  const deliveryAddress = input.deliveryAddress.trim().slice(0, VALIDATION_LIMITS.ADDRESS_MAX);

  const batch = writeBatch(db);
  const orderRef = doc(db, 'orders', orderId);
  const trackerRef = doc(db, 'orderTrackers', orderId);
  const notifId = makeSafeId('notif');
  const notifRef = doc(db, 'adminNotifications', notifId);

  const orderPayload: Record<string, unknown> = {
    orderId,
    customerName,
    customerPhone: normalizedPhone,
    deliveryAddress,
    city: input.city.trim().slice(0, 80),
    notes: input.notes.trim().slice(0, 500),
    items,
    medicineSummary,
    totalQuantity,
    subtotalPkr,
    deliveryChargesPkr,
    totalPkr,
    status: 'New Order',
    prescriptionConfirmed: Boolean(input.prescriptionConfirmed),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (auth.currentUser?.uid) {
    orderPayload.customerUid = auth.currentUser.uid;
  }

  batch.set(orderRef, orderPayload);

  batch.set(trackerRef, {
    orderId,
    medicineSummary,
    totalQuantity,
    totalPkr,
    status: 'New Order',
    cancellationRequested: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(notifRef, {
    type: 'new_order',
    title: `New Order ${orderId}`,
    message: `${customerName} ordered ${medicineSummary} · Rs. ${totalPkr.toLocaleString('en-PK')}`.slice(0, 590),
    relatedId: orderId,
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
  }

  // Send WhatsApp Business API notification ONLY after Firestore commit succeeds
  let whatsappResult: { delivered: boolean; error?: string } | undefined;
  if (settings.whatsappNotificationsEnabled && settings.whatsappDestinationNumber) {
    whatsappResult = await dispatchWhatsAppAlert({
      eventType: 'new_order',
      destinationPhone: settings.whatsappDestinationNumber,
      orderId,
      customerName,
      customerPhone: normalizedPhone,
      medicineSummary,
      quantity: totalQuantity,
      totalPkr,
      deliveryAddress: `${deliveryAddress}${input.city ? `, ${input.city}` : ''}`,
      status: 'New Order',
    });
  }

  return { orderId, totalPkr, whatsappResult };
}

export async function lookupOrderTracker(orderId: string): Promise<OrderTracker | null> {
  const normalized = orderId.trim().toUpperCase();
  if (!/^ORD-[A-Z0-9]{4,16}$/.test(normalized)) {
    throw new Error('Please enter a valid Order ID (format: ORD-XXXXXX).');
  }
  const path = `orderTrackers/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'orderTrackers', normalized));
    if (!snap.exists()) return null;
    return snap.data() as OrderTracker;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitCustomerCancellation(
  input: {
    orderId: string;
    customerPhone: string;
    reason: string;
    mode: 'Cancellation Requested' | 'Cancelled';
  },
  settings: StoreSettings
): Promise<{ whatsappResult?: { delivered: boolean; error?: string } }> {
  const orderId = input.orderId.trim().toUpperCase();
  const phone = input.customerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);
  const reason = input.reason.trim().slice(0, VALIDATION_LIMITS.REASON_MAX);

  const trackerSnap = await getDoc(doc(db, 'orderTrackers', orderId));
  if (!trackerSnap.exists()) {
    throw new Error(`Order ${orderId} was not found.`);
  }
  const tracker = trackerSnap.data() as OrderTracker;
  if (!['New Order', 'Confirmed', 'Processing'].includes(tracker.status)) {
    throw new Error(
      `Order ${orderId} is already "${tracker.status}" and can no longer be cancelled online. Please call ${settings.contactNumber}.`
    );
  }

  const batch = writeBatch(db);
  const cancelRef = doc(db, 'orderCancellations', orderId);
  const orderRef = doc(db, 'orders', orderId);
  const trackerRef = doc(db, 'orderTrackers', orderId);
  const notifRef = doc(db, 'adminNotifications', makeSafeId('notif'));

  batch.set(cancelRef, {
    orderId,
    customerName: 'Customer',
    customerPhone: phone,
    medicineSummary: tracker.medicineSummary,
    previousStatus: tracker.status,
    cancellationStatus: input.mode,
    reason,
    cancelledBy: 'customer',
    createdAt: serverTimestamp(),
  });

  batch.update(orderRef, {
    status: input.mode,
    cancellationReason: reason,
    updatedAt: serverTimestamp(),
  });

  batch.update(trackerRef, {
    status: input.mode,
    cancellationRequested: true,
    cancellationReason: reason,
    updatedAt: serverTimestamp(),
  });

  batch.set(notifRef, {
    type: input.mode === 'Cancelled' ? 'order_cancelled' : 'cancellation_request',
    title:
      input.mode === 'Cancelled'
        ? `Order Cancelled: ${orderId}`
        : `Cancellation Request: ${orderId}`,
    message: `Reason: ${reason} (${tracker.medicineSummary})`.slice(0, 590),
    relatedId: orderId,
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      throw new Error(
        'Cancellation verification failed. Please ensure the Mobile Number matches the exact number used when placing the order.'
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `orderCancellations/${orderId}`);
  }

  let whatsappResult: { delivered: boolean; error?: string } | undefined;
  if (settings.whatsappNotificationsEnabled && settings.whatsappDestinationNumber) {
    whatsappResult = await dispatchWhatsAppAlert({
      eventType: input.mode === 'Cancelled' ? 'order_cancelled' : 'cancellation_request',
      destinationPhone: settings.whatsappDestinationNumber,
      orderId,
      customerName: 'Customer (Phone Verified)',
      medicineSummary: tracker.medicineSummary,
      cancellationDate: new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }),
      reason,
    });
  }

  return { whatsappResult };
}

export async function adminUpdateOrderStatus(
  order: Order,
  newStatus: OrderStatus,
  reason: string,
  settings: StoreSettings
): Promise<{
  whatsappResult?: { delivered: boolean; error?: string };
  pushResult?: { delivered: boolean; error?: string };
}> {
  const batch = writeBatch(db);
  const orderRef = doc(db, 'orders', order.orderId);
  const trackerRef = doc(db, 'orderTrackers', order.orderId);
  const notifRef = doc(db, 'adminNotifications', makeSafeId('notif'));

  batch.update(orderRef, {
    status: newStatus,
    cancellationReason: reason ? reason.slice(0, 500) : order.cancellationReason || '',
    updatedAt: serverTimestamp(),
  });

  batch.update(trackerRef, {
    status: newStatus,
    cancellationRequested: newStatus === 'Cancelled' || newStatus === 'Cancellation Requested',
    cancellationReason: reason ? reason.slice(0, 500) : order.cancellationReason || '',
    updatedAt: serverTimestamp(),
  });

  if (newStatus === 'Cancelled') {
    const cancelRef = doc(db, 'orderCancellations', order.orderId);
    const existingCancel = await getDoc(cancelRef);
    if (!existingCancel.exists()) {
      batch.set(cancelRef, {
        orderId: order.orderId,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        medicineSummary: order.medicineSummary,
        previousStatus: order.status,
        cancellationStatus: 'Cancelled',
        reason: reason.trim() || 'Cancelled by store administrator',
        cancelledBy: 'admin',
        createdAt: serverTimestamp(),
      });
    }
  }

  batch.set(notifRef, {
    type: newStatus === 'Cancelled' ? 'order_cancelled' : 'status_change',
    title:
      newStatus === 'Cancelled'
        ? `Order Cancelled: ${order.orderId}`
        : `Order ${order.orderId} -> ${newStatus}`,
    message: `${order.customerName} · ${order.medicineSummary}`.slice(0, 590),
    relatedId: order.orderId,
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }

  let whatsappResult: { delivered: boolean; error?: string } | undefined;
  let pushResult: { delivered: boolean; error?: string } | undefined;

  if (newStatus === 'Cancelled' && settings.whatsappNotificationsEnabled && settings.whatsappDestinationNumber) {
    whatsappResult = await dispatchWhatsAppAlert({
      eventType: 'order_cancelled',
      destinationPhone: settings.whatsappDestinationNumber,
      orderId: order.orderId,
      customerName: order.customerName,
      medicineSummary: order.medicineSummary,
      cancellationDate: new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }),
      reason: reason || 'Cancelled by administrator',
    });
    await logNotificationDelivery({
      channel: 'whatsapp',
      eventType: 'order_cancelled',
      relatedId: order.orderId,
      destination: settings.whatsappDestinationNumber,
      status: whatsappResult.delivered ? 'sent' : 'failed',
      errorMessage: whatsappResult.error,
    });
  }

  if (settings.pushNotificationsEnabled) {
    pushResult = await dispatchPushToSavedAdminTokens(
      newStatus === 'Cancelled' ? `Order Cancelled: ${order.orderId}` : `Order ${order.orderId}: ${newStatus}`,
      `${order.customerName} · ${order.medicineSummary}`,
      { orderId: order.orderId, status: newStatus }
    );
    await logNotificationDelivery({
      channel: 'fcm_push',
      eventType: newStatus === 'Cancelled' ? 'order_cancelled' : 'status_change',
      relatedId: order.orderId,
      status: pushResult.delivered ? 'sent' : 'failed',
      errorMessage: pushResult.error,
    });
  }

  return { whatsappResult, pushResult };
}

export async function submitCustomerReview(input: {
  medicineId: string;
  medicineName: string;
  customerName: string;
  rating: number;
  comment: string;
  mediaFile?: File | null;
}): Promise<string> {
  let mediaUrl = '';
  let mediaStoragePath = '';
  let mediaType: 'none' | 'image' | 'video' = 'none';

  if (input.mediaFile) {
    mediaType = input.mediaFile.type.startsWith('video/') ? 'video' : 'image';
    const uploaded = await uploadMediaToStorage(input.mediaFile, 'reviews');
    mediaUrl = uploaded.url;
    mediaStoragePath = uploaded.storagePath;
  }

  const reviewId = makeSafeId('rev');
  const notifId = makeSafeId('notif');
  const batch = writeBatch(db);

  batch.set(doc(db, 'reviews', reviewId), {
    medicineId: input.medicineId.slice(0, 128),
    medicineName: input.medicineName.slice(0, 120),
    customerName: input.customerName.trim().slice(0, 80),
    rating: Math.min(5, Math.max(1, Math.round(input.rating))),
    comment: input.comment.trim().slice(0, VALIDATION_LIMITS.REVIEW_COMMENT_MAX),
    mediaUrl,
    mediaType,
    mediaStoragePath,
    status: 'pending',
    flaggedInappropriate: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'adminNotifications', notifId), {
    type: 'new_review',
    title: `New Customer Review (${input.rating}/5)`,
    message: `${input.customerName.trim()} reviewed ${input.medicineName}`.slice(0, 590),
    relatedId: reviewId,
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return reviewId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `reviews/${reviewId}`);
  }
}

export function subscribeApprovedReviews(
  onData: (reviews: Review[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'reviews';
  const q = query(collection(db, path), where('status', '==', 'approved'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Review, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminAllReviews(
  onData: (reviews: Review[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'reviews';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Review, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function moderateReview(
  reviewId: string,
  status: 'approved' | 'rejected' | 'pending',
  flaggedInappropriate: boolean
): Promise<void> {
  const path = `reviews/${reviewId}`;
  try {
    await updateDoc(doc(db, 'reviews', reviewId), {
      status,
      flaggedInappropriate,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReviewRecord(review: Review): Promise<void> {
  const path = `reviews/${review.id}`;
  try {
    await deleteDoc(doc(db, 'reviews', review.id));
    if (review.mediaStoragePath) {
      await removeMediaFromStorage(review.mediaStoragePath);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeAdminOrders(
  onData: (orders: Order[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'orders';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Order, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeOrderCancellations(
  onData: (records: OrderCancellation[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'orderCancellations';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<OrderCancellation, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminNotifications(
  onData: (items: AdminNotification[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'adminNotifications';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminNotification, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeNotificationLogs(
  onData: (items: NotificationLog[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'notificationLogs'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationLog, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, 'notificationLogs');
    }
  );
}

export function subscribeFcmTokens(
  onData: (items: FcmTokenRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'fcmTokens'),
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<FcmTokenRecord, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, 'fcmTokens');
    }
  );
}

export function subscribeBackupLogs(
  onData: (items: BackupLog[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'backupLogs'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<BackupLog, 'id'>),
        }))
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, 'backupLogs');
    }
  );
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'adminNotifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adminNotifications/${notifId}`);
  }
}

export async function markAllNotificationsRead(items: AdminNotification[]): Promise<void> {
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  for (const item of unread.slice(0, 100)) {
    batch.update(doc(db, 'adminNotifications', item.id), { read: true });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'adminNotifications');
  }
}

export async function sendTestWhatsAppMessage(destinationPhone: string): Promise<{
  delivered: boolean;
  error?: string;
}> {
  const result = await dispatchWhatsAppAlert({
    eventType: 'test',
    destinationPhone,
  });
  await logNotificationDelivery({
    channel: 'whatsapp',
    eventType: 'test',
    relatedId: 'SETTINGS_TEST',
    destination: destinationPhone,
    status: result.delivered ? 'sent' : 'failed',
    errorMessage: result.error,
  });
  return result;
}

export async function exportFullBackupJson(adminUid: string): Promise<{
  counts: Record<string, number>;
}> {
  try {
    const [medsSnap, ordersSnap, cancelsSnap, reviewsSnap, settingsSnap, notifsSnap] =
      await Promise.all([
        getDocs(collection(db, 'medicines')),
        getDocs(collection(db, 'orders')),
        getDocs(collection(db, 'orderCancellations')),
        getDocs(collection(db, 'reviews')),
        getDocs(collection(db, 'storeSettings')),
        getDocs(collection(db, 'adminNotifications')),
      ]);

    const backupPayload = {
      exportedAt: new Date().toISOString(),
      store: 'Dr. Samiullah Khan — Medicine Store',
      collections: {
        storeSettings: settingsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        medicines: medsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        orders: ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        orderCancellations: cancelsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        reviews: reviewsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        adminNotifications: notifsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      },
    };

    const counts = {
      medicines: medsSnap.size,
      orders: ordersSnap.size,
      orderCancellations: cancelsSnap.size,
      reviews: reviewsSnap.size,
      adminNotifications: notifsSnap.size,
    };

    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `samiullah-store-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    await setDoc(doc(db, 'backupLogs', makeSafeId('bkp')), {
      type: 'manual_export',
      status: 'success',
      details: `Exported ${counts.medicines} medicines, ${counts.orders} orders, ${counts.orderCancellations} cancellations, ${counts.reviews} reviews.`,
      createdBy: adminUid,
      createdAt: serverTimestamp(),
    });

    return { counts };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await setDoc(doc(db, 'backupLogs', makeSafeId('bkp')), {
      type: 'error',
      status: 'failed',
      details: `Backup export failed: ${message}`.slice(0, 490),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
    }).catch(() => {});
    throw err;
  }
}
