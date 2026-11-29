/**
 * Phase 0 Payload-First Security Verification Spec
 * Verifies that all "Dirty Dozen" payloads violate the security invariants
 * enforced in firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list';
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin',
    collection: 'admins/attacker-uid',
    operation: 'create',
    payload: {
      uid: 'attacker-uid',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      role: 'admin',
      createdAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'admins create requires isBootstrappedAdmin() or existing isAdmin()',
  },
  {
    id: 2,
    name: 'Unverified Admin Email Spoof',
    collection: 'storeSettings/main',
    operation: 'update',
    payload: { storeName: 'Hijacked Store' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Public Order List Scrape',
    collection: 'orders',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'orders allow list requires isAdmin() or customerUid == request.auth.uid',
  },
  {
    id: 4,
    name: 'Cross-Customer Order Read',
    collection: 'orders/ORD-100001',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'orders allow get requires isAdmin() or matching customerUid',
  },
  {
    id: 5,
    name: 'Public OrderTracker List Scrape',
    collection: 'orderTrackers',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'orderTrackers allow list restricted strictly to isAdmin()',
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Order',
    collection: 'orders/ORD-999999',
    operation: 'create',
    payload: {
      orderId: 'ORD-999999',
      customerName: 'Test Buyer',
      customerPhone: '03001234567',
      deliveryAddress: '123 Main Road Lahore',
      isPaidOverride: true,
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidOrder() enforces data.keys().hasOnly([...])',
  },
  {
    id: 7,
    name: 'Fake Pre-Approved Review',
    collection: 'reviews/rev-fake-1',
    operation: 'create',
    payload: {
      medicineId: 'med-1',
      medicineName: 'Paracetamol 500mg',
      customerName: 'Spam Bot',
      rating: 5,
      comment: 'Auto-approved spam',
      mediaType: 'none',
      status: 'approved',
      flaggedInappropriate: false,
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "reviews create enforces incoming().status == 'pending'",
  },
  {
    id: 8,
    name: 'Unauthorized Medicine Price Tampering',
    collection: 'medicines/med-1',
    operation: 'update',
    payload: { pricePkr: 1 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'medicines update requires isAdmin()',
  },
  {
    id: 9,
    name: 'Unauthorized Cancellation With Mismatched Phone',
    collection: 'orderCancellations/ORD-100001',
    operation: 'create',
    payload: {
      orderId: 'ORD-100001',
      customerName: 'Attacker',
      customerPhone: '03000000000',
      medicineSummary: 'Paracetamol x1',
      previousStatus: 'New Order',
      cancellationStatus: 'Cancelled',
      reason: 'Malicious cancel',
      cancelledBy: 'customer',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'orderCancellations checks get(orders/$(orderId)).data.customerPhone == incoming().customerPhone',
  },
  {
    id: 10,
    name: 'Forged Timestamp Backdating',
    collection: 'orders/ORD-888888',
    operation: 'create',
    payload: {
      orderId: 'ORD-888888',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'updatedAt == request.time and createdAt == request.time',
  },
  {
    id: 11,
    name: 'Oversized Document ID / Resource Poisoning',
    collection: `medicines/${'a'.repeat(300)}`,
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(id) enforces id.size() <= 128',
  },
  {
    id: 12,
    name: 'Terminal State Bypass on Delivered Order',
    collection: 'orders/ORD-100002',
    operation: 'update',
    payload: { status: 'Cancelled', cancellationReason: 'After delivery' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "Customer cancel update requires existing().status in ['New Order', 'Confirmed', 'Processing']",
  },
];
