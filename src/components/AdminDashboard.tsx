import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getRedirectResult, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ClipboardList,
  Database,
  Download,
  Edit3,
  Flag,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  PackagePlus,
  Pill,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Star,
  Store,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  firebaseConfig,
  formatFirebaseAuthError,
  googleProvider,
  isStaticHosting,
  playNotificationChime,
  PRIMARY_ADMIN_EMAIL,
  registerAdminPushDevice,
  resolveAssetUrl,
  testConnection,
} from '../lib/firebase';
import {
  adminUpdateOrderStatus,
  deleteMedicine,
  deleteReviewRecord,
  exportFullBackupJson,
  formatPkr,
  formatTimestamp,
  initializeAdminAndCatalog,
  markAllNotificationsRead,
  markNotificationRead,
  moderateReview,
  removeMediaFromStorage,
  saveMedicine,
  saveStoreSettings,
  sendTestWhatsAppMessage,
  subscribeAdminAllReviews,
  subscribeAdminNotifications,
  subscribeAdminOrders,
  subscribeBackupLogs,
  subscribeFcmTokens,
  subscribeNotificationLogs,
  subscribeOrderCancellations,
  uploadMediaToStorage,
} from '../services/storeService';
import {
  type AdminNotification,
  type BackupLog,
  type FcmTokenRecord,
  type Medicine,
  type NotificationLog,
  type Order,
  type OrderCancellation,
  type OrderStatus,
  type Review,
  type StoreSettings,
} from '../types/store';
import { PWAInstallButton } from './PWAInstallButton';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  settings: StoreSettings;
  medicines: Medicine[];
  onBackToStore: () => void;
}

type AdminTab = 'orders' | 'medicines' | 'reviews' | 'notifications' | 'settings';

const ORDER_STATUSES: OrderStatus[] = [
  'New Order',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancellation Requested',
  'Cancelled',
];

const EMPTY_MED_FORM: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt'> & { id?: string } = {
  name: '',
  genericName: '',
  category: 'Pain Relief',
  description: '',
  dosage: '',
  manufacturer: '',
  packSize: '',
  warnings: '',
  pricePkr: 0,
  stock: 20,
  available: true,
  prescriptionRequired: false,
  imageUrl: '',
  storagePath: '',
  slotOrder: 11,
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  authReady,
  settings,
  medicines,
  onBackToStore,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [isAdminVerified, setIsAdminVerified] = useState(false);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);
  const [skipSetup, setSkipSetup] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [checkingRedirect, setCheckingRedirect] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [initializingStore, setInitializingStore] = useState(false);

  // Admin real-time streams
  const [orders, setOrders] = useState<Order[]>([]);
  const [cancellations, setCancellations] = useState<OrderCancellation[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLog[]>([]);
  const [fcmTokens, setFcmTokens] = useState<FcmTokenRecord[]>([]);
  const [backupLogs, setBackupLogs] = useState<BackupLog[]>([]);

  // Order filters & print
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('All');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [orderActionFeedback, setOrderActionFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Medicine editor state
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [medForm, setMedForm] = useState(EMPTY_MED_FORM);
  const [medImageFile, setMedImageFile] = useState<File | null>(null);
  const [medSaving, setMedSaving] = useState(false);
  const [medFeedback, setMedFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<StoreSettings>(settings);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Health, Push, WhatsApp & Backup state
  const [serverHealth, setServerHealth] = useState<{
    whatsappConfigured: boolean;
    vapidConfigured: boolean;
    fcmServerConfigured: boolean;
  } | null>(null);
  const [dbHealth, setDbHealth] = useState<{
    connected: boolean;
    latencyMs: number;
    error?: string;
  } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [waTestBusy, setWaTestBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [opsFeedback, setOpsFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const prevUnreadIdsRef = useRef<Set<string>>(new Set());
  const firstNotifLoadRef = useRef(true);

  useEffect(() => {
    setSettingsForm(settings);
  }, [settings]);

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .catch((err) => {
        if (!active) return;
        setAuthError(formatFirebaseAuthError(err));
      })
      .finally(() => {
        if (active) setCheckingRedirect(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Verify admin authorization both in Firestore and server Bearer token
  useEffect(() => {
    let active = true;
    async function verifyAdmin() {
      if (!authReady || !user) {
        setIsAdminVerified(false);
        setHasAdminDoc(false);
        return;
      }
      setCheckingAdmin(true);
      setAuthError('');
      try {
        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        const isOwnerEmail =
          user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() && user.emailVerified;

        let serverAllows = isOwnerEmail;
        if (!isStaticHosting()) {
          const idToken = await user.getIdToken();
          try {
            const serverResp = await fetch('/api/admin/verify', {
              method: 'POST',
              headers: { Authorization: `Bearer ${idToken}` },
            });
            const ct = serverResp.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              if (serverResp.status === 403) {
                serverAllows = false;
              } else if (serverResp.ok) {
                serverAllows = true;
              }
            }
          } catch {
            // Static hosting or offline: rely on Firebase Auth + Firestore Security Rules
          }
        }

        if (!active) return;
        setHasAdminDoc(adminSnap.exists());
        setIsAdminVerified(Boolean((adminSnap.exists() || isOwnerEmail) && serverAllows));
      } catch (err) {
        if (!active) return;
        setIsAdminVerified(false);
        setAuthError(err instanceof Error ? err.message : 'Admin verification failed.');
      } finally {
        if (active) setCheckingAdmin(false);
      }
    }
    verifyAdmin();
    return () => {
      active = false;
    };
  }, [user, authReady]);

  // Attach real-time Firestore listeners ONLY once verified admin
  useEffect(() => {
    if (!isAdminVerified) return;

    const handleStreamError = (streamName: string) => (err: Error) => {
      setOpsFeedback({
        ok: false,
        text: `Firestore ${streamName} listener notice: ${err.message}`,
      });
    };

    const unsubOrders = subscribeAdminOrders(setOrders, handleStreamError('orders'));
    const unsubCancels = subscribeOrderCancellations(setCancellations, handleStreamError('cancellations'));
    const unsubReviews = subscribeAdminAllReviews(setReviews, handleStreamError('reviews'));
    const unsubNotifLogs = subscribeNotificationLogs(setNotificationLogs, handleStreamError('notificationLogs'));
    const unsubFcm = subscribeFcmTokens(setFcmTokens, handleStreamError('fcmTokens'));
    const unsubBackups = subscribeBackupLogs(setBackupLogs, handleStreamError('backupLogs'));
    const unsubNotifs = subscribeAdminNotifications(
      (items) => {
        setNotifications(items);
        const unreadItems = items.filter((n) => !n.read);
        if (firstNotifLoadRef.current) {
          firstNotifLoadRef.current = false;
          prevUnreadIdsRef.current = new Set(unreadItems.map((n) => n.id));
        } else {
          const hasNewUnread = unreadItems.some((n) => !prevUnreadIdsRef.current.has(n.id));
          prevUnreadIdsRef.current = new Set(unreadItems.map((n) => n.id));
          if (hasNewUnread && settings.soundNotificationsEnabled) {
            playNotificationChime();
          }
        }
      },
      handleStreamError('notifications')
    );

    // Check server health & Firestore connection
    if (!isStaticHosting()) {
      fetch('/api/health')
        .then((r) => {
          const ct = r.headers.get('content-type') || '';
          if (!r.ok || !ct.includes('application/json')) return null;
          return r.json();
        })
        .then((d) => {
          if (d) setServerHealth(d);
        })
        .catch(() => {});
    }
    testConnection().then(setDbHealth);

    return () => {
      unsubOrders();
      unsubCancels();
      unsubReviews();
      unsubNotifLogs();
      unsubFcm();
      unsubBackups();
      unsubNotifs();
    };
  }, [isAdminVerified, settings.soundNotificationsEnabled]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const statusOk = orderStatusFilter === 'All' || o.status === orderStatusFilter;
      const textOk =
        !q ||
        o.orderId.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.medicineSummary.toLowerCase().includes(q) ||
        o.deliveryAddress.toLowerCase().includes(q);
      return statusOk && textOk;
    });
  }, [orders, orderSearch, orderStatusFilter]);

  const handleGoogleSignIn = async (useRedirectOnly = false) => {
    if (signingIn) return;
    setAuthError('');
    setSigningIn(true);
    try {
      if (useRedirectOnly) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirErr) {
          setAuthError(formatFirebaseAuthError(redirErr));
          return;
        }
      }
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleInitializeAdminAndCatalog = async () => {
    setInitializingStore(true);
    setAuthError('');
    try {
      const res = await initializeAdminAndCatalog();
      setHasAdminDoc(true);
      setIsAdminVerified(true);
      setOpsFeedback({
        ok: true,
        text: `Administrator initialized in Firestore. ${
          res.seededMedicinesCount > 0
            ? `Seeded ${res.seededMedicinesCount} starter medicines.`
            : 'Existing medicine catalog preserved.'
        }`,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to initialize admin.');
    } finally {
      setInitializingStore(false);
    }
  };

  const handleOrderStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    setOrderActionFeedback(null);
    let reason = '';
    if (nextStatus === 'Cancelled') {
      reason = 'Cancelled by store administrator';
    }
    setOrderBusyId(order.orderId);
    try {
      const result = await adminUpdateOrderStatus(order, nextStatus, reason, settings);
      let msg = `Order ${order.orderId} updated to "${nextStatus}".`;
      if (result.whatsappResult && !result.whatsappResult.delivered) {
        msg += ` WhatsApp note: ${result.whatsappResult.error}`;
      }
      if (result.pushResult && !result.pushResult.delivered) {
        msg += ` Push note: ${result.pushResult.error}`;
      }
      setOrderActionFeedback({ ok: true, text: msg });
      if (selectedOrder?.orderId === order.orderId) {
        setSelectedOrder({ ...order, status: nextStatus });
      }
    } catch (err) {
      setOrderActionFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to update order status.',
      });
    } finally {
      setOrderBusyId(null);
    }
  };

  const handlePrintOrder = (order: Order) => {
    setPrintOrder(order);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const openNewMedicineModal = () => {
    setMedForm({
      ...EMPTY_MED_FORM,
      slotOrder: medicines.length + 1,
    });
    setMedImageFile(null);
    setMedFeedback(null);
    setMedModalOpen(true);
  };

  const openEditMedicineModal = (med: Medicine) => {
    setMedForm({
      id: med.id,
      name: med.name,
      genericName: med.genericName || '',
      category: med.category,
      description: med.description,
      dosage: med.dosage || '',
      manufacturer: med.manufacturer || '',
      packSize: med.packSize || '',
      warnings: med.warnings || '',
      pricePkr: med.pricePkr,
      stock: med.stock,
      available: med.available,
      prescriptionRequired: med.prescriptionRequired,
      imageUrl: med.imageUrl || '',
      storagePath: med.storagePath || '',
      slotOrder: med.slotOrder,
    });
    setMedImageFile(null);
    setMedFeedback(null);
    setMedModalOpen(true);
  };

  const handleSaveMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    setMedFeedback(null);
    setMedSaving(true);
    try {
      let imageUrl = medForm.imageUrl || '';
      let storagePath = medForm.storagePath || '';

      if (medImageFile) {
        const oldStoragePath = medForm.storagePath;
        const uploaded = await uploadMediaToStorage(medImageFile, 'medicines');
        imageUrl = uploaded.url;
        storagePath = uploaded.storagePath;
        if (oldStoragePath) {
          await removeMediaFromStorage(oldStoragePath);
        }
      }

      await saveMedicine({
        ...medForm,
        imageUrl,
        storagePath,
      });

      setMedModalOpen(false);
    } catch (err) {
      setMedFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save medicine.',
      });
    } finally {
      setMedSaving(false);
    }
  };

  const handleRemoveMedicinePicture = async () => {
    if (medForm.storagePath) {
      await removeMediaFromStorage(medForm.storagePath);
    }
    setMedForm((prev) => ({ ...prev, imageUrl: '', storagePath: '' }));
    setMedImageFile(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsFeedback(null);
    setSettingsSaving(true);
    try {
      let logoUrl = settingsForm.logoUrl || '';
      let logoStoragePath = settingsForm.logoStoragePath || '';

      if (logoFile) {
        const oldPath = settingsForm.logoStoragePath;
        const uploaded = await uploadMediaToStorage(logoFile, 'branding');
        logoUrl = uploaded.url;
        logoStoragePath = uploaded.storagePath;
        if (oldPath) {
          await removeMediaFromStorage(oldPath);
        }
      }

      await saveStoreSettings({
        ...settingsForm,
        logoUrl,
        logoStoragePath,
      });
      setLogoFile(null);
      setSettingsFeedback({
        ok: true,
        text: 'Store settings permanently saved to Cloud Firestore.',
      });
    } catch (err) {
      setSettingsFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleEnablePushNotifications = async () => {
    if (!user) return;
    setPushBusy(true);
    setOpsFeedback(null);
    const deviceLabel = /android/i.test(navigator.userAgent)
      ? 'Android Mobile Device'
      : 'Desktop Browser';
    const res = await registerAdminPushDevice(user.uid, deviceLabel);
    setPushBusy(false);
    if (res.ok) {
      setOpsFeedback({
        ok: true,
        text: 'Android / Web Push token registered and saved to Firestore.',
      });
    } else {
      setOpsFeedback({
        ok: false,
        text: res.error || 'Failed to register push notifications.',
      });
    }
  };

  const handleSendWhatsAppTest = async () => {
    setWaTestBusy(true);
    setOpsFeedback(null);
    try {
      const dest = settingsForm.whatsappDestinationNumber || settingsForm.contactNumber;
      const res = await sendTestWhatsAppMessage(dest);
      if (res.delivered) {
        setOpsFeedback({
          ok: true,
          text: `Live WhatsApp message dispatched to ${dest}.`,
        });
      } else {
        setOpsFeedback({
          ok: false,
          text: res.error || 'WhatsApp delivery failed.',
        });
      }
    } finally {
      setWaTestBusy(false);
    }
  };

  const handleExportBackup = async () => {
    if (!user) return;
    setBackupBusy(true);
    setOpsFeedback(null);
    try {
      const res = await exportFullBackupJson(user.uid);
      setOpsFeedback({
        ok: true,
        text: `Cloud backup downloaded (${res.counts.medicines} medicines, ${res.counts.orders} orders, ${res.counts.orderCancellations} cancellations) and logged in Firestore.`,
      });
    } catch (err) {
      setOpsFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Backup export failed.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  // Auth Gate Render
  if (!authReady || checkingRedirect || checkingAdmin) {
    return (
      <div className="min-h-screen bg-[#FAFAF8] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <RefreshCw className="w-7 h-7 animate-spin text-[#0F4C3A] mx-auto" />
          <p className="text-sm font-medium text-slate-700">
            Verifying Firebase administrator session...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    const isUnauthorizedDomain = authError.includes('not authorized in Firebase');
    const authSettingsUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
    return (
      <div className="min-h-screen bg-[#FAFAF8] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 shadow-sm space-y-5">
          <div>
            <p className="text-xs font-medium text-slate-500">{settings.storeName}</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Administrator Sign-In</h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Protected by Firebase Authentication and Firestore Security Rules. Public registration
              is disabled; sign in with your authorized administrator Google account.
            </p>
          </div>

          {authError && (
            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2">
              <p>{authError}</p>
              {isUnauthorizedDomain && (
                <div className="text-[11px] text-rose-900 space-y-1.5 pt-1 border-t border-rose-200/70">
                  <p className="font-medium">
                    Connected Firebase Project:{' '}
                    <span className="font-mono font-bold">{firebaseConfig.projectId}</span>
                  </p>
                  <p>
                    Open Firebase Console → Project{' '}
                    <span className="font-mono font-bold">{firebaseConfig.projectId}</span> →
                    Authentication → Settings → Authorized domains → Add domain:{' '}
                    <span className="font-mono font-bold">
                      {typeof window !== 'undefined'
                        ? window.location.hostname
                        : 'aishakhanoficial-bot.github.io'}
                    </span>
                  </p>
                  <a
                    href={authSettingsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block font-semibold underline text-rose-950"
                  >
                    Open Authorized Domains for {firebaseConfig.projectId} →
                  </a>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => handleGoogleSignIn(false)}
            className="w-full py-3 px-4 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:opacity-60 transition-colors min-h-[48px]"
          >
            {signingIn ? 'Signing in with Google...' : 'Sign in with Google'}
          </button>

          <button
            type="button"
            disabled={signingIn}
            onClick={() => handleGoogleSignIn(true)}
            className="w-full py-2 px-4 text-xs font-medium text-slate-600 hover:text-slate-900 underline disabled:opacity-50"
          >
            Popup blocked on mobile? Use redirect sign-in
          </button>

          <button
            type="button"
            onClick={onBackToStore}
            className="w-full py-2.5 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50 min-h-[44px]"
          >
            Return to Storefront
          </button>
        </div>
      </div>
    );
  }

  if (!isAdminVerified) {
    return (
      <div className="min-h-screen bg-[#FAFAF8] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 text-rose-700">
            <ShieldCheck className="w-6 h-6 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900">Unauthorized Account</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Signed in as <strong>{user.email}</strong>, which is not authorized as an administrator
            for {settings.storeName}. Public accounts cannot access store controls or customer PII.
          </p>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 text-white text-sm font-medium min-h-[44px]"
            >
              Sign Out
            </button>
            <button
              type="button"
              onClick={onBackToStore}
              className="flex-1 py-2.5 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium min-h-[44px]"
            >
              Storefront
            </button>
          </div>
        </div>
      </div>
    );
  }

  // First-Run Primary Admin Setup Screen if admin doc or catalog isn't seeded yet
  if (!skipSetup && (!hasAdminDoc || medicines.length === 0)) {
    return (
      <div className="min-h-screen bg-[#FAFAF8] flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-7 shadow-sm space-y-5">
          <div>
            <p className="text-xs font-medium text-[#0F4C3A]">Verified Owner: {user.email}</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              First Administrator Setup
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Complete the one-time Cloud Firestore setup to register your verified administrator
              profile, save default store settings ({settings.contactNumber}), and initialize the 10
              starter medicines.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={initializingStore}
            onClick={handleInitializeAdminAndCatalog}
            className="w-full py-3 px-4 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:opacity-50 min-h-[48px]"
          >
            {initializingStore
              ? 'Initializing Cloud Firestore...'
              : 'Initialize Admin Profile & Starter Catalog'}
          </button>

          {hasAdminDoc && (
            <button
              type="button"
              onClick={() => setSkipSetup(true)}
              className="w-full py-2.5 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium min-h-[44px]"
            >
              Skip Catalog Seed & Open Dashboard
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F6F4] text-slate-900 flex flex-col lg:flex-row pb-20 lg:pb-0">
      {/* Printable Receipt View (Only visible when printing) */}
      {printOrder && (
        <div className="hidden print:block p-8 bg-white text-black w-full">
          <h1 className="text-2xl font-bold">{settings.storeName}</h1>
          <p className="text-sm">Helpline: {settings.contactNumber}</p>
          <hr className="my-4 border-black/20" />
          <p className="text-lg font-mono font-bold">Order ID: {printOrder.orderId}</p>
          <p className="text-sm">Status: {printOrder.status}</p>
          <p className="text-sm">Date: {formatTimestamp(printOrder.createdAt)}</p>
          <div className="mt-4">
            <p className="font-semibold">Customer Details</p>
            <p className="text-sm">{printOrder.customerName}</p>
            <p className="text-sm">{printOrder.customerPhone}</p>
            <p className="text-sm">
              {printOrder.deliveryAddress} {printOrder.city ? `, ${printOrder.city}` : ''}
            </p>
          </div>
          <div className="mt-4">
            <p className="font-semibold">Medicines</p>
            <ul className="mt-1 space-y-1 text-sm">
              {printOrder.items.map((item, idx) => (
                <li key={idx}>
                  {item.name} x {item.quantity} — {formatPkr(item.pricePkr * item.quantity)}
                </li>
              ))}
            </ul>
          </div>
          <hr className="my-4 border-black/20" />
          <p className="text-sm">Subtotal: {formatPkr(printOrder.subtotalPkr)}</p>
          <p className="text-sm">Delivery: {formatPkr(printOrder.deliveryChargesPkr)}</p>
          <p className="text-lg font-bold">Total (COD): {formatPkr(printOrder.totalPkr)}</p>
        </div>
      )}

      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 p-5 shrink-0">
        <div className="pb-5 border-b border-slate-200">
          <p className="text-xs font-medium text-[#0F4C3A]">Admin Control</p>
          <h2 className="text-lg font-bold text-slate-900 truncate">{settings.storeName}</h2>
          <p className="text-xs text-slate-500 truncate mt-0.5">{user.email}</p>
        </div>

        <nav className="mt-5 space-y-1.5 flex-1">
          {[
            { id: 'orders' as const, label: 'Orders', icon: ClipboardList, count: orders.filter((o) => o.status === 'New Order').length },
            { id: 'medicines' as const, label: 'Medicines', icon: Pill, count: medicines.length },
            { id: 'reviews' as const, label: 'Reviews', icon: Star, count: reviews.filter((r) => r.status === 'pending').length },
            { id: 'notifications' as const, label: 'Notifications', icon: Bell, count: unreadCount },
            { id: 'settings' as const, label: 'Settings & Backup', icon: Settings, count: 0 },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors min-h-[44px] ${
                  active
                    ? 'bg-[#0F4C3A] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </span>
                {item.count > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      active ? 'text-white/90' : 'text-slate-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-200 space-y-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onBackToStore}
            className="w-full flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
          >
            <Store className="w-4 h-4" />
            <span>View Storefront</span>
          </button>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium text-rose-700 hover:bg-rose-50 min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="no-print flex-1 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {activeTab === 'orders' && 'Order Management'}
              {activeTab === 'medicines' && 'Medicine Inventory'}
              {activeTab === 'reviews' && 'Customer Reviews Moderation'}
              {activeTab === 'notifications' && 'Real-Time Notifications & Logs'}
              {activeTab === 'settings' && 'Store Settings & Cloud Backup'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                saveStoreSettings({
                  ...settings,
                  soundNotificationsEnabled: !settings.soundNotificationsEnabled,
                })
              }
              title={
                settings.soundNotificationsEnabled
                  ? 'Mute notification sound'
                  : 'Enable notification sound'
              }
              className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              {settings.soundNotificationsEnabled ? (
                <Volume2 className="w-4 h-4 text-[#0F4C3A]" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className="relative px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 flex items-center gap-1.5 min-h-[40px]"
            >
              <Bell className="w-4 h-4 text-[#0F4C3A]" />
              <span className="tabular-nums">{unreadCount}</span>
            </button>

            <button
              type="button"
              onClick={onBackToStore}
              className="lg:hidden px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium min-h-[40px]"
            >
              Store
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {/* ORDERS TAB */}
          {activeTab === 'orders' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Total Orders</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {orders.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">New Orders</p>
                  <p className="mt-1 text-2xl font-bold text-[#0F4C3A] tabular-nums">
                    {orders.filter((o) => o.status === 'New Order').length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Cancellation Alerts</p>
                  <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
                    {cancellations.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Delivered</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {orders.filter((o) => o.status === 'Delivered').length}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search Order ID, customer name, mobile, address..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                </div>
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm min-h-[44px]"
                >
                  <option value="All">All Statuses</option>
                  {ORDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {orderActionFeedback && (
                <div
                  className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
                    orderActionFeedback.ok
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border border-rose-200 text-rose-800'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{orderActionFeedback.text}</span>
                </div>
              )}

              {filteredOrders.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
                  No orders found matching your filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredOrders.map((order) => (
                    <div
                      key={order.id}
                      className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-bold text-slate-900 text-sm">
                              {order.orderId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatTimestamp(order.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#0F4C3A]">{order.status}</span>
                          </div>
                          <p className="mt-1 text-base font-semibold text-slate-900">
                            {order.customerName} —{' '}
                            <span className="font-mono text-sm text-slate-700">
                              {order.customerPhone}
                            </span>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">
                            Address: {order.deliveryAddress}
                            {order.city ? `, ${order.city}` : ''}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-lg font-bold text-slate-900 tabular-nums">
                            {formatPkr(order.totalPkr)}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {order.totalQuantity} item(s)
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-slate-700 bg-slate-50 rounded-lg p-3">
                        <strong>Medicines:</strong> {order.medicineSummary}
                        {order.cancellationReason && (
                          <p className="mt-1 text-rose-700">
                            <strong>Cancellation Reason:</strong> {order.cancellationReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {order.status !== 'Confirmed' && order.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={orderBusyId === order.orderId}
                            onClick={() => handleOrderStatusChange(order, 'Confirmed')}
                            className="px-3.5 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold min-h-[44px]"
                          >
                            Confirm
                          </button>
                        )}
                        {order.status !== 'Processing' && order.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={orderBusyId === order.orderId}
                            onClick={() => handleOrderStatusChange(order, 'Processing')}
                            className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 min-h-[44px]"
                          >
                            Process
                          </button>
                        )}
                        {order.status !== 'Shipped' && order.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={orderBusyId === order.orderId}
                            onClick={() => handleOrderStatusChange(order, 'Shipped')}
                            className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 min-h-[44px]"
                          >
                            Mark Shipped
                          </button>
                        )}
                        {order.status !== 'Delivered' && order.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={orderBusyId === order.orderId}
                            onClick={() => handleOrderStatusChange(order, 'Delivered')}
                            className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 min-h-[44px]"
                          >
                            Mark Delivered
                          </button>
                        )}
                        {order.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={orderBusyId === order.orderId}
                            onClick={() => handleOrderStatusChange(order, 'Cancelled')}
                            className="px-3.5 py-2 rounded-lg bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 min-h-[44px]"
                          >
                            Cancel Order
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrintOrder(order)}
                          className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50 min-h-[44px]"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Permanent Cancellation Records */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="text-base font-bold text-slate-900 mb-3">
                  Permanent Order Cancellation Records
                </h3>
                {cancellations.length === 0 ? (
                  <p className="text-xs text-slate-500">No order cancellations recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {cancellations.map((c) => (
                      <div key={c.id} className="py-3 flex flex-wrap justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono font-bold text-slate-900">{c.orderId}</span>
                          <span className="text-slate-500"> · {c.customerPhone}</span>
                          <p className="text-slate-700 mt-0.5">{c.medicineSummary}</p>
                          <p className="text-rose-700 mt-0.5">Reason: {c.reason}</p>
                        </div>
                        <div className="text-right text-slate-500">
                          <p className="font-semibold text-rose-700">{c.cancellationStatus}</p>
                          <p>{formatTimestamp(c.createdAt)}</p>
                          <p>By: {c.cancelledBy}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* MEDICINES TAB */}
          {activeTab === 'medicines' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Showing {medicines.length} medicines stored in Cloud Firestore. Add unlimited
                  products beyond the initial 10 slots.
                </p>
                <button
                  type="button"
                  onClick={openNewMedicineModal}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] min-h-[44px]"
                >
                  <PackagePlus className="w-4 h-4" />
                  <span>Add Medicine</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {medicines.map((med) => (
                  <div
                    key={med.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 flex gap-4"
                  >
                    <div className="w-24 h-24 rounded-xl bg-slate-100 overflow-hidden border border-slate-200 shrink-0 flex items-center justify-center">
                      {med.imageUrl ? (
                        <img
                          src={resolveAssetUrl(med.imageUrl)}
                          alt={med.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Pill className="w-7 h-7 text-slate-400" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{med.name}</h3>
                        <span className="text-sm font-bold text-[#0F4C3A] tabular-nums shrink-0">
                          {formatPkr(med.pricePkr)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {med.category} · Stock: <span className="tabular-nums">{med.stock}</span> ·{' '}
                        {med.available ? 'Available' : 'Hidden'}
                        {med.prescriptionRequired ? ' · Rx' : ''}
                      </p>
                      <p className="text-xs text-slate-600 line-clamp-2 mt-1.5">{med.description}</p>

                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditMedicineModal(med)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 min-h-[40px]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteMedicine(med);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 min-h-[40px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* REVIEWS TAB */}
          {activeTab === 'reviews' && (
            <div className="space-y-4">
              {reviews.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
                  No customer reviews submitted yet.
                </div>
              ) : (
                reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {rev.customerName} · {rev.rating}/5 Stars
                        </p>
                        <p className="text-xs text-slate-500">
                          {rev.medicineName} · {formatTimestamp(rev.createdAt)} · Status:{' '}
                          <strong className="text-slate-800">{rev.status}</strong>
                          {rev.flaggedInappropriate ? ' · Flagged Inappropriate' : ''}
                        </p>
                      </div>
                    </div>

                    <p className="text-sm text-slate-700">{rev.comment}</p>

                    {rev.mediaUrl && rev.mediaType === 'image' && (
                      <img
                        src={rev.mediaUrl}
                        alt={rev.customerName}
                        referrerPolicy="no-referrer"
                        className="w-48 h-36 object-cover rounded-xl border border-slate-200"
                      />
                    )}
                    {rev.mediaUrl && rev.mediaType === 'video' && (
                      <video
                        src={rev.mediaUrl}
                        controls
                        className="w-64 max-h-48 rounded-xl border border-slate-200 bg-black"
                      />
                    )}

                    <div className="flex flex-wrap gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => moderateReview(rev.id, 'approved', false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold min-h-[44px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          moderateReview(rev.id, 'rejected', rev.flaggedInappropriate)
                        }
                        className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-800 text-xs font-semibold min-h-[44px]"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          moderateReview(rev.id, 'rejected', !rev.flaggedInappropriate)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 text-amber-800 text-xs font-semibold min-h-[44px]"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>
                          {rev.flaggedInappropriate ? 'Clear Flag' : 'Flag Inappropriate'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteReviewRecord(rev)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-700 text-white text-xs font-semibold min-h-[44px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* NOTIFICATIONS TAB */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Real-Time In-App Notification History
                    </h2>
                    <p className="text-xs text-slate-500">
                      New orders, cancellation requests, cancellations, reviews, and status changes.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => playNotificationChime()}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium min-h-[40px]"
                    >
                      Test Chime
                    </button>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllNotificationsRead(notifications)}
                        className="px-3.5 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold min-h-[40px]"
                      >
                        Mark All Read
                      </button>
                    )}
                  </div>
                </div>

                {notifications.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    No notifications yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`py-3.5 flex items-start justify-between gap-3 ${
                          !n.read ? 'bg-emerald-50/40 px-3 rounded-lg' : ''
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {n.title}{' '}
                            {!n.read && (
                              <span className="text-xs font-medium text-[#0F4C3A]">· Unread</span>
                            )}
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                          <p className="text-[11px] text-slate-400 mt-1">
                            {formatTimestamp(n.createdAt)} · Ref: {n.relatedId}
                          </p>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => markNotificationRead(n.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium shrink-0 min-h-[36px]"
                          >
                            Mark Read
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Delivery Audit Logs (WhatsApp & FCM) */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="text-base font-bold text-slate-900 mb-3">
                  Push & WhatsApp Delivery Audit Logs
                </h3>
                {notificationLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No external push or WhatsApp delivery attempts logged yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {notificationLogs.map((log) => (
                      <div key={log.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-slate-900">
                            [{log.channel}] {log.eventType}
                          </span>
                          <span className="text-slate-500"> · Ref: {log.relatedId}</span>
                          {log.errorMessage && (
                            <p className="text-rose-700 mt-0.5">{log.errorMessage}</p>
                          )}
                        </div>
                        <div className="text-right">
                          <span
                            className={`font-semibold ${
                              log.status === 'sent' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {log.status.toUpperCase()}
                          </span>
                          <p className="text-slate-400">{formatTimestamp(log.createdAt)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SETTINGS & BACKUP TAB */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              {opsFeedback && (
                <div
                  className={`p-4 rounded-xl text-sm flex items-start gap-2.5 ${
                    opsFeedback.ok
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border border-rose-200 text-rose-800'
                  }`}
                >
                  {opsFeedback.ok ? (
                    <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  )}
                  <span>{opsFeedback.text}</span>
                </div>
              )}

              {/* Store Settings Form */}
              <form
                onSubmit={handleSaveSettings}
                className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Store & Delivery Settings</h2>
                    <p className="text-xs text-slate-500">
                      Persisted in Cloud Firestore (`storeSettings/main`).
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.storeAvailable}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, storeAvailable: e.target.checked })
                      }
                    />
                    <span>Store Open</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Store Name
                    </label>
                    <input
                      type="text"
                      required
                      value={settingsForm.storeName}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, storeName: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Customer Contact Number (Shown on Website)
                    </label>
                    <input
                      type="text"
                      required
                      value={settingsForm.contactNumber}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, contactNumber: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Delivery Charges (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={settingsForm.deliveryCharges}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          deliveryCharges: Number(e.target.value),
                        })
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Free Delivery Threshold (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={settingsForm.freeDeliveryThreshold}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          freeDeliveryThreshold: Number(e.target.value),
                        })
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Order Cancellation Policy
                  </label>
                  <textarea
                    rows={2}
                    value={settingsForm.cancellationPolicy}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, cancellationPolicy: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Store Logo (Firebase Storage)
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    {settingsForm.logoUrl && (
                      <img
                        src={resolveAssetUrl(settingsForm.logoUrl)}
                        alt="Store logo"
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover border border-slate-200"
                      />
                    )}
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[44px]">
                      <Upload className="w-4 h-4" />
                      <span>{logoFile ? logoFile.name : 'Upload / Replace Logo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>

                <hr className="border-slate-200" />

                <h3 className="text-base font-bold text-slate-900">
                  Notification Channels & WhatsApp Business API
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.soundNotificationsEnabled}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          soundNotificationsEnabled: e.target.checked,
                        })
                      }
                    />
                    <span>Dashboard Sound</span>
                  </label>
                  <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.pushNotificationsEnabled}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          pushNotificationsEnabled: e.target.checked,
                        })
                      }
                    />
                    <span>Android Push (FCM)</span>
                  </label>
                  <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.whatsappNotificationsEnabled}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          whatsappNotificationsEnabled: e.target.checked,
                        })
                      }
                    />
                    <span>WhatsApp Alerts</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Admin WhatsApp Destination Number
                    </label>
                    <input
                      type="text"
                      value={settingsForm.whatsappDestinationNumber || ''}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          whatsappDestinationNumber: e.target.value,
                        })
                      }
                      placeholder="e.g. 0312 686 5001 or 923126865001"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={waTestBusy}
                    onClick={handleSendWhatsAppTest}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
                  >
                    <MessageSquare className="w-4 h-4 text-[#0F4C3A]" />
                    <span>{waTestBusy ? 'Sending...' : 'Send Live WhatsApp Test'}</span>
                  </button>
                </div>

                <div className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3.5 space-y-1">
                  <p>
                    <strong>WhatsApp Cloud API Server Status:</strong>{' '}
                    {serverHealth?.whatsappConfigured
                      ? 'Configured (WHATSAPP_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID detected)'
                      : 'Not Configured — Add WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Secrets'}
                  </p>
                  <p>
                    <strong>FCM Web Push VAPID Key:</strong>{' '}
                    {serverHealth?.vapidConfigured
                      ? 'Configured'
                      : 'Not Configured — Add FIREBASE_VAPID_KEY in Secrets'}
                  </p>
                  <p>
                    <strong>FCM Server Push Credentials:</strong>{' '}
                    {serverHealth?.fcmServerConfigured
                      ? 'Configured'
                      : 'Not Configured — Add FIREBASE_SERVICE_ACCOUNT_JSON in Secrets for server push dispatch'}
                  </p>
                </div>

                {settingsFeedback && (
                  <div
                    className={`p-3 rounded-lg text-xs ${
                      settingsFeedback.ok
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border border-rose-200 text-rose-800'
                    }`}
                  >
                    {settingsFeedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={settingsSaving}
                  className="px-6 py-3 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:opacity-50 min-h-[48px]"
                >
                  {settingsSaving ? 'Saving Settings...' : 'Save Settings to Firestore'}
                </button>
              </form>

              {/* Android Mobile Push Registration */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Android Mobile Push Notifications (FCM)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Grant notification permission on your Android phone to register this device.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleEnablePushNotifications}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold min-h-[44px]"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>{pushBusy ? 'Registering...' : 'Enable Push on This Device'}</span>
                  </button>
                </div>

                <div className="text-xs text-slate-600">
                  Registered Admin Devices: <strong>{fcmTokens.length}</strong>
                  {fcmTokens.map((t) => (
                    <div key={t.id} className="mt-1 font-mono text-[11px] text-slate-500">
                      · {t.deviceLabel} (Token …{t.token.slice(-10)})
                    </div>
                  ))}
                </div>
              </div>

              {/* Database Status, Backup & Recovery */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Cloud Firestore Connection, Backup & Recovery
                    </h3>
                    <p className="text-xs text-slate-500">
                      Live database status:{' '}
                      <strong
                        className={dbHealth?.connected ? 'text-emerald-700' : 'text-rose-700'}
                      >
                        {dbHealth
                          ? dbHealth.connected
                            ? `Connected (${dbHealth.latencyMs}ms)`
                            : `Disconnected (${dbHealth.error})`
                          : 'Checking...'}
                      </strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => testConnection().then(setDbHealth)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium min-h-[44px]"
                    >
                      <Database className="w-4 h-4" />
                      <span>Verify Connection</span>
                    </button>
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={handleExportBackup}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold min-h-[44px]"
                    >
                      <Download className="w-4 h-4" />
                      <span>{backupBusy ? 'Exporting...' : 'Download JSON Backup'}</span>
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 rounded-xl p-4 text-xs text-slate-700 space-y-2">
                  <p className="font-semibold text-slate-900">
                    Scheduled Google Cloud Backup & Restoration Procedure
                  </p>
                  <p>
                    1. Schedule daily automated Firestore backups via Google Cloud CLI / Cloud
                    Scheduler to a dedicated GCS bucket:
                  </p>
                  <pre className="bg-white border border-slate-200 rounded-lg p-2.5 font-mono text-[11px] overflow-x-auto">
                    gcloud firestore backups schedules create --database=ai-studio-11eb0661-8f2a-42be-b05b-948bfac5f94d --recurrence=daily --retention=14w
                  </pre>
                  <p>2. To restore from a snapshot or GCS export:</p>
                  <pre className="bg-white border border-slate-200 rounded-lg p-2.5 font-mono text-[11px] overflow-x-auto">
                    gcloud firestore import gs://YOUR_BACKUP_BUCKET/EXPORT_PREFIX --database=ai-studio-11eb0661-8f2a-42be-b05b-948bfac5f94d
                  </pre>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-900 mb-2">Backup Audit Log</h4>
                  {backupLogs.length === 0 ? (
                    <p className="text-xs text-slate-500">No backup exports recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {backupLogs.map((b) => (
                        <div key={b.id} className="py-2 flex justify-between gap-2">
                          <span>{b.details}</span>
                          <span
                            className={`font-semibold shrink-0 ${
                              b.status === 'success' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {b.status.toUpperCase()} · {formatTimestamp(b.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Android Mobile Bottom Tab Bar */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 h-16">
        {[
          { id: 'orders' as const, label: 'Orders', icon: ClipboardList },
          { id: 'medicines' as const, label: 'Catalog', icon: Pill },
          { id: 'reviews' as const, label: 'Reviews', icon: Star },
          { id: 'notifications' as const, label: 'Alerts', icon: Bell, badge: unreadCount },
          { id: 'settings' as const, label: 'Settings', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center relative ${
                active ? 'text-[#0F4C3A] font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] mt-0.5">{tab.label}</span>
              {tab.badge && tab.badge > 0 ? (
                <span className="absolute top-1.5 right-3 text-[10px] font-mono font-bold text-rose-700">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Medicine Add / Edit Modal */}
      {medModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white">
              <h3 className="text-base font-bold text-slate-900">
                {medForm.id ? 'Edit Medicine' : 'Add New Medicine'}
              </h3>
              <button
                type="button"
                onClick={() => setMedModalOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMedicine} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Medicine Name
                  </label>
                  <input
                    type="text"
                    required
                    value={medForm.name}
                    onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Generic / Formula Name
                  </label>
                  <input
                    type="text"
                    value={medForm.genericName || ''}
                    onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    required
                    value={medForm.category}
                    onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Price (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={medForm.pricePkr}
                    onChange={(e) =>
                      setMedForm({ ...medForm, pricePkr: Number(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Stock Qty</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={medForm.stock}
                    onChange={(e) => setMedForm({ ...medForm, stock: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Manufacturer
                  </label>
                  <input
                    type="text"
                    value={medForm.manufacturer || ''}
                    onChange={(e) => setMedForm({ ...medForm, manufacturer: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pack Size</label>
                  <input
                    type="text"
                    value={medForm.packSize || ''}
                    onChange={(e) => setMedForm({ ...medForm, packSize: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  value={medForm.description}
                  onChange={(e) => setMedForm({ ...medForm, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dosage Instructions
                  </label>
                  <input
                    type="text"
                    value={medForm.dosage || ''}
                    onChange={(e) => setMedForm({ ...medForm, dosage: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Warnings</label>
                  <input
                    type="text"
                    value={medForm.warnings || ''}
                    onChange={(e) => setMedForm({ ...medForm, warnings: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Medicine Picture (Firebase Storage)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  {medForm.imageUrl && (
                    <img
                      src={resolveAssetUrl(medForm.imageUrl)}
                      alt="Medicine preview"
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-lg object-cover border border-slate-200"
                    />
                  )}
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer hover:bg-slate-50 min-h-[44px]">
                    <ImageIcon className="w-4 h-4" />
                    <span>{medImageFile ? medImageFile.name : 'Upload / Replace Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => setMedImageFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  {medForm.imageUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveMedicinePicture}
                      className="px-3 py-2 rounded-lg border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 min-h-[44px]"
                    >
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={medForm.available}
                    onChange={(e) => setMedForm({ ...medForm, available: e.target.checked })}
                  />
                  <span>Available in Store</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={medForm.prescriptionRequired}
                    onChange={(e) =>
                      setMedForm({ ...medForm, prescriptionRequired: e.target.checked })
                    }
                  />
                  <span>Prescription Required (Rx)</span>
                </label>
              </div>

              {medFeedback && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {medFeedback.text}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setMedModalOpen(false)}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-medium min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={medSaving}
                  className="px-5 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:opacity-50 min-h-[44px]"
                >
                  {medSaving ? 'Saving...' : 'Save Medicine'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
