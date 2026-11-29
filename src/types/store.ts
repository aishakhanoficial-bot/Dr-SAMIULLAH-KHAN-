export type OrderStatus =
  | 'New Order'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancellation Requested'
  | 'Cancelled';

export const VALIDATION_LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 120,
  CATEGORY_MIN: 2,
  CATEGORY_MAX: 60,
  DESCRIPTION_MIN: 2,
  DESCRIPTION_MAX: 1500,
  CUSTOMER_NAME_MIN: 2,
  CUSTOMER_NAME_MAX: 100,
  PHONE_MIN: 7,
  PHONE_MAX: 24,
  ADDRESS_MIN: 5,
  ADDRESS_MAX: 500,
  REASON_MIN: 3,
  REASON_MAX: 500,
  REVIEW_COMMENT_MIN: 3,
  REVIEW_COMMENT_MAX: 1200,
} as const;

export interface StoreSettings {
  storeName: string;
  contactNumber: string;
  logoUrl?: string;
  logoStoragePath?: string;
  currency: 'PKR';
  deliveryCharges: number;
  freeDeliveryThreshold: number;
  cancellationPolicy: string;
  storeAvailable: boolean;
  soundNotificationsEnabled: boolean;
  pushNotificationsEnabled: boolean;
  whatsappNotificationsEnabled: boolean;
  whatsappDestinationNumber?: string;
  updatedAt?: unknown;
}

export interface Medicine {
  id: string;
  name: string;
  genericName?: string;
  category: string;
  description: string;
  dosage?: string;
  manufacturer?: string;
  packSize?: string;
  warnings?: string;
  pricePkr: number;
  stock: number;
  available: boolean;
  prescriptionRequired: boolean;
  imageUrl?: string;
  storagePath?: string;
  slotOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderItem {
  medicineId: string;
  name: string;
  pricePkr: number;
  quantity: number;
  prescriptionRequired: boolean;
}

export interface Order {
  id: string;
  orderId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  city?: string;
  notes?: string;
  items: OrderItem[];
  medicineSummary: string;
  totalQuantity: number;
  subtotalPkr: number;
  deliveryChargesPkr: number;
  totalPkr: number;
  status: OrderStatus;
  prescriptionConfirmed: boolean;
  cancellationReason?: string;
  customerUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderTracker {
  orderId: string;
  medicineSummary: string;
  totalQuantity: number;
  totalPkr: number;
  status: OrderStatus;
  cancellationRequested: boolean;
  cancellationReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderCancellation {
  id: string;
  orderId: string;
  customerName: string;
  customerPhone: string;
  medicineSummary: string;
  previousStatus: string;
  cancellationStatus: 'Cancellation Requested' | 'Cancelled';
  reason: string;
  cancelledBy: 'customer' | 'admin';
  createdAt?: unknown;
}

export interface Review {
  id: string;
  medicineId: string;
  medicineName: string;
  customerName: string;
  rating: number;
  comment: string;
  mediaUrl?: string;
  mediaType: 'none' | 'image' | 'video';
  mediaStoragePath?: string;
  status: 'pending' | 'approved' | 'rejected';
  flaggedInappropriate: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminNotification {
  id: string;
  type: 'new_order' | 'cancellation_request' | 'order_cancelled' | 'new_review' | 'status_change';
  title: string;
  message: string;
  relatedId: string;
  read: boolean;
  createdAt?: unknown;
}

export interface NotificationLog {
  id: string;
  channel: 'in_app' | 'fcm_push' | 'whatsapp';
  eventType: string;
  relatedId: string;
  destination?: string;
  status: 'sent' | 'failed';
  errorMessage?: string;
  createdAt?: unknown;
}

export interface FcmTokenRecord {
  id: string;
  token: string;
  adminUid: string;
  deviceLabel: string;
  updatedAt?: unknown;
}

export interface BackupLog {
  id: string;
  type: 'manual_export' | 'scheduled_config' | 'restore_check' | 'error';
  status: 'success' | 'failed';
  details: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface CartItem {
  medicine: Medicine;
  quantity: number;
}
