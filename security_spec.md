# Security Specification — Dr. Samiullah Khan Medicine Store

## 1. Data Invariants
1. **No Public Admin Registration**: Only the bootstrapped verified owner (`murtazakhanhhjnznzj@gmail.com` with `email_verified == true`) or an existing verified admin can create or modify documents in `/admins/{adminId}`.
2. **PII Isolation on Orders**: `/orders/{orderId}` contains customer names, phone numbers, and delivery addresses. Non-admin users can NEVER list `/orders` and can ONLY read an order if authenticated with matching `customerUid`. Public tracking reads only `/orderTrackers/{orderId}` by exact `orderId` (`get` only, no `list`, zero PII).
3. **Phone-Verified Customer Cancellation**: A customer cancelling or requesting cancellation on `/orders/{orderId}` must provide the exact matching `customerPhone` checked rule-side via `get(/databases/$(database)/documents/orders/$(orderId)).data.customerPhone == incoming().customerPhone` while atomically writing `/orderCancellations/{orderId}`.
4. **Atomic Order & Notification Consistency**: Every public order creation must atomically create `/orderTrackers/{orderId}` and `/adminNotifications/*` in the same batch (`existsAfter`).
5. **Review Moderation Integrity**: Public users can only create reviews with `status == 'pending'` and `flaggedInappropriate == false`. Only admins can approve, reject, or delete reviews, and public list queries are rule-enforced to `resource.data.status == 'approved'`.
6. **Catalog & Store Integrity**: Only verified admins can create, update, or delete `/medicines/*`, `/storeSettings/*`, `/notificationLogs/*`, `/fcmTokens/*`, and `/backupLogs/*`.
7. **Temporal & Structural Integrity**: All `createdAt` / `updatedAt` timestamps must match `request.time`, all IDs must match `^[a-zA-Z0-9_\-]+$`, and all strings/arrays enforce strict upper bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Assigned Admin**: Unprivileged signed-in user attempts `setDoc(doc(db, 'admins', uid), { role: 'admin', ... })` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: User with matching email but `email_verified: false` attempts admin write -> `PERMISSION_DENIED`.
3. **Public Order List Scrape**: Unauthenticated or non-admin user runs `getDocs(collection(db, 'orders'))` -> `PERMISSION_DENIED`.
4. **Cross-Customer Order Read**: Signed-in non-admin user reads another customer's `/orders/ORD-123456` -> `PERMISSION_DENIED`.
5. **Public OrderTracker List Scrape**: Attacker runs `getDocs(collection(db, 'orderTrackers'))` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on Order**: Payload includes extra ghost key `isPaidOverride: true` -> `PERMISSION_DENIED` via `hasOnly()`.
7. **Fake Pre-Approved Review**: Customer submits review with `status: 'approved'` -> `PERMISSION_DENIED`.
8. **Unauthorized Price Tampering**: Non-admin attempts `updateDoc(doc(db, 'medicines', id), { pricePkr: 1 })` -> `PERMISSION_DENIED`.
9. **Unauthorized Cancellation With Wrong Phone**: Attacker submits `/orderCancellations/ORD-123456` with mismatched `customerPhone` -> `PERMISSION_DENIED`.
10. **Forged Timestamp Backdating**: Payload submits client `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
11. **Oversized Denial-of-Wallet String / ID**: 1.5KB document ID or 50KB description -> `PERMISSION_DENIED`.
12. **Terminal State Bypass**: Non-admin attempts to update an already `'Delivered'` or `'Cancelled'` order -> `PERMISSION_DENIED`.
