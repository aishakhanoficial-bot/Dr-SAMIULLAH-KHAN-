import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from 'jose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

const AUTHORIZED_ADMIN_EMAILS = [
  'murtazakhanhhjnznzj@gmail.com',
  'aishakhan.oficial@gmail.com',
];

function isAuthorizedAdminEmail(email: string | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return AUTHORIZED_ADMIN_EMAILS.some((allowed) => allowed.toLowerCase() === normalized);
}
const GOOGLE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<VerifiedAuthUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, GOOGLE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = payload.email_verified === true;
    if (!uid || !email) return null;
    return { uid, email, emailVerified };
  } catch {
    return null;
  }
}

async function requireVerifiedAdmin(req: Request, res: Response, next: NextFunction) {
  const user = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!user || !user.emailVerified || !isAuthorizedAdminEmail(user.email)) {
    res.status(403).json({
      ok: false,
      error: 'Administrator authentication required.',
    });
    return;
  }
  (req as Request & { adminUser?: VerifiedAuthUser }).adminUser = user;
  next();
}

function normalizePhoneForWhatsApp(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

interface WhatsAppPayload {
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
}

function formatWhatsAppMessage(body: WhatsAppPayload): string {
  if (body.eventType === 'test') {
    return [
      'WHATSAPP ALERT VERIFICATION',
      '',
      'Dr. Samiullah Khan – Medicine Store',
      `Verified at: ${new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}`,
      'Real-time order and cancellation notifications are active.',
    ].join('\n');
  }

  if (body.eventType === 'cancellation_request' || body.eventType === 'order_cancelled') {
    const cancelStatus = body.eventType === 'order_cancelled' ? 'Cancelled' : 'Cancellation Requested';
    return [
      'ORDER CANCELLATION ALERT!',
      '',
      `Order ID: ${sanitizeText(body.orderId, 30)}`,
      `Customer: ${sanitizeText(body.customerName, 100)}`,
      `Medicine: ${sanitizeText(body.medicineSummary, 300)}`,
      `Cancellation Status: ${cancelStatus}`,
      `Cancellation Date: ${sanitizeText(body.cancellationDate, 80) || new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}`,
      body.reason ? `Reason: ${sanitizeText(body.reason, 300)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const totalFormatted = typeof body.totalPkr === 'number' ? body.totalPkr.toLocaleString('en-PK') : '0';
  return [
    'NEW ORDER RECEIVED!',
    '',
    'Dr. Samiullah Khan – Medicine Store',
    '',
    `Order ID: ${sanitizeText(body.orderId, 30)}`,
    `Customer: ${sanitizeText(body.customerName, 100)}`,
    `Mobile: ${sanitizeText(body.customerPhone, 30)}`,
    `Medicine: ${sanitizeText(body.medicineSummary, 300)}`,
    `Quantity: ${Number(body.quantity || 1)}`,
    `Total: Rs. ${totalFormatted}`,
    `Address: ${sanitizeText(body.deliveryAddress, 400)}`,
    `Status: ${sanitizeText(body.status, 40) || 'New Order'}`,
  ].join('\n');
}

async function getGoogleMessagingAccessToken(serviceAccountRaw: string): Promise<string> {
  const sa = JSON.parse(serviceAccountRaw) as {
    client_email?: string;
    private_key?: string;
    token_uri?: string;
  };
  if (!sa.client_email || !sa.private_key) {
    throw new Error('Service account JSON missing client_email or private_key.');
  }
  const privateKey = await importPKCS8(sa.private_key, 'RS256');
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience(sa.token_uri || 'https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(privateKey);

  const tokenResp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const tokenJson = (await tokenResp.json()) as { access_token?: string; error_description?: string };
  if (!tokenResp.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || 'Failed to obtain Google OAuth access token for FCM.');
  }
  return tokenJson.access_token;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const vapidConfigured = Boolean(
      process.env.FIREBASE_VAPID_KEY || process.env.VITE_FIREBASE_VAPID_KEY
    );
    const fcmServerConfigured = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    res.json({
      status: 'ok',
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
      whatsappConfigured,
      vapidConfigured,
      fcmServerConfigured,
    });
  });

  app.get('/api/config/public', (_req: Request, res: Response) => {
    res.json({
      vapidKey: process.env.FIREBASE_VAPID_KEY || process.env.VITE_FIREBASE_VAPID_KEY || '',
    });
  });

  app.post('/api/notifications/whatsapp', async (req: Request, res: Response) => {
    try {
      const body = req.body as WhatsAppPayload;
      if (!body || !['new_order', 'cancellation_request', 'order_cancelled', 'test'].includes(body.eventType)) {
        res.status(400).json({ delivered: false, errorCode: 'INVALID_EVENT', error: 'Invalid WhatsApp notification event type.' });
        return;
      }

      if (body.eventType === 'test') {
        const user = await verifyFirebaseBearerToken(req.headers.authorization);
        if (!user || !user.emailVerified || !isAuthorizedAdminEmail(user.email)) {
          res.status(403).json({ delivered: false, errorCode: 'UNAUTHORIZED', error: 'Admin authentication required for test notifications.' });
          return;
        }
      } else {
        const orderId = sanitizeText(body.orderId, 30);
        if (!/^ORD-[A-Z0-9]{4,16}$/.test(orderId)) {
          res.status(400).json({ delivered: false, errorCode: 'INVALID_ORDER_ID', error: 'Valid Order ID required.' });
          return;
        }
      }

      const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (!accessToken || !phoneNumberId) {
        res.status(422).json({
          delivered: false,
          errorCode: 'WHATSAPP_NOT_CONFIGURED',
          error: 'WhatsApp Business Cloud API credentials (WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID) are not configured on the server.',
        });
        return;
      }

      const normalizedDest = normalizePhoneForWhatsApp(sanitizeText(body.destinationPhone, 32));
      if (!normalizedDest || normalizedDest.length < 10) {
        res.status(400).json({
          delivered: false,
          errorCode: 'INVALID_DESTINATION',
          error: 'Destination WhatsApp number is missing or invalid.',
        });
        return;
      }

      const textBody = formatWhatsAppMessage(body);
      const waResponse = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: normalizedDest,
          type: 'text',
          text: {
            preview_url: false,
            body: textBody,
          },
        }),
      });

      const waData = (await waResponse.json()) as {
        messages?: Array<{ id: string }>;
        error?: { message?: string; code?: number };
      };

      if (!waResponse.ok) {
        res.status(502).json({
          delivered: false,
          errorCode: `META_API_${waData?.error?.code || waResponse.status}`,
          error: waData?.error?.message || `WhatsApp Graph API returned HTTP ${waResponse.status}.`,
        });
        return;
      }

      res.json({
        delivered: true,
        messageId: waData.messages?.[0]?.id || '',
        destination: normalizedDest,
      });
    } catch (err) {
      res.status(500).json({
        delivered: false,
        errorCode: 'WHATSAPP_SERVER_ERROR',
        error: err instanceof Error ? err.message : 'Unexpected server error sending WhatsApp message.',
      });
    }
  });

  app.post('/api/notifications/push', async (req: Request, res: Response) => {
    try {
      const { tokens, title, body, data } = req.body as {
        tokens?: string[];
        title?: string;
        body?: string;
        data?: Record<string, string>;
      };

      if (!Array.isArray(tokens) || tokens.length === 0) {
        res.status(400).json({
          delivered: false,
          errorCode: 'NO_FCM_TOKENS',
          error: 'No registered Android/Web FCM device tokens found.',
        });
        return;
      }

      const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (!serviceAccountJson) {
        res.status(422).json({
          delivered: false,
          errorCode: 'FCM_NOT_CONFIGURED',
          error: 'Server-side FCM HTTP v1 delivery requires FIREBASE_SERVICE_ACCOUNT_JSON in server environment secrets.',
        });
        return;
      }

      const accessToken = await getGoogleMessagingAccessToken(serviceAccountJson);
      const endpoint = `https://fcm.googleapis.com/v1/projects/${firebaseConfig.projectId}/messages:send`;

      const results: Array<{ tokenSuffix: string; ok: boolean; error?: string }> = [];
      for (const token of tokens.slice(0, 20)) {
        if (typeof token !== 'string' || token.length < 10) continue;
        const fcmResp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title: sanitizeText(title, 120) || 'Dr. Samiullah Khan — Store Alert',
                body: sanitizeText(body, 400) || 'New store activity requires attention.',
              },
              data: data || {},
              android: {
                priority: 'high',
              },
            },
          }),
        });
        if (fcmResp.ok) {
          results.push({ tokenSuffix: token.slice(-8), ok: true });
        } else {
          const errJson = (await fcmResp.json().catch(() => ({}))) as { error?: { message?: string } };
          results.push({
            tokenSuffix: token.slice(-8),
            ok: false,
            error: errJson?.error?.message || `HTTP ${fcmResp.status}`,
          });
        }
      }

      const sentCount = results.filter((r) => r.ok).length;
      if (sentCount === 0) {
        res.status(502).json({
          delivered: false,
          errorCode: 'FCM_DELIVERY_FAILED',
          error: results[0]?.error || 'FCM rejected push notification delivery.',
          results,
        });
        return;
      }

      res.json({
        delivered: true,
        sentCount,
        totalTokens: results.length,
        results,
      });
    } catch (err) {
      res.status(500).json({
        delivered: false,
        errorCode: 'FCM_SERVER_ERROR',
        error: err instanceof Error ? err.message : 'Unexpected server error sending FCM push.',
      });
    }
  });

  app.post('/api/admin/verify', requireVerifiedAdmin, (req: Request, res: Response) => {
    const adminUser = (req as Request & { adminUser?: VerifiedAuthUser }).adminUser;
    res.json({ ok: true, admin: adminUser });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found.' });
  });

  const distPath = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start';

  if (!isProd || !fs.existsSync(distIndexPath)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distIndexPath);
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
