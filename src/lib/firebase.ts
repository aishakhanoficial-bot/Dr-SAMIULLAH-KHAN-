import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const storage = getStorage(app);

export const AUTHORIZED_ADMIN_EMAILS = [
  'murtazakhanhhjnznzj@gmail.com',
  'aishakhan.oficial@gmail.com',
];
export const PRIMARY_ADMIN_EMAIL = AUTHORIZED_ADMIN_EMAILS[0];

export function isAuthorizedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return AUTHORIZED_ADMIN_EMAILS.some((allowed) => allowed.toLowerCase() === normalized);
}

export { firebaseConfig };

export function formatFirebaseAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host || 'current host'}" is not authorized in Firebase project "${firebaseConfig.projectId}". Make sure you select project "${firebaseConfig.projectId}" (not another project) in Firebase Console -> Authentication -> Settings -> Authorized domains and add "${host || 'aishakhanoficial-bot.github.io'}".`;
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In window was closed before completing login. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup was already open. Please tap Sign in with Google once and complete the prompt.';
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment':
      return 'Your browser blocked the sign-in popup. Switching to redirect sign-in...';
    case 'auth/operation-not-allowed':
      return `Google Sign-In is not enabled in Firebase project "${firebaseConfig.projectId}". Enable Google under Authentication -> Sign-in method.`;
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Please check your internet connection and retry.';
    default:
      return error instanceof Error ? error.message : 'Google Sign-In failed.';
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<{
  connected: boolean;
  latencyMs: number;
  error?: string;
}> {
  const started = performance.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      connected: true,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return {
      connected: false,
      latencyMs: Math.round(performance.now() - started),
      error: message,
    };
  }
}

export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(784, now);
    osc1.frequency.setValueAtTime(1046.5, now + 0.12);
    osc2.frequency.setValueAtTime(392, now);
    osc2.frequency.setValueAtTime(523.25, now + 0.12);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.45);
    osc2.stop(now + 0.45);
  } catch {
    // Ignore autoplay blocks when user hasn't interacted yet
  }
}

export function isStaticHosting(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('.github.io');
}

export function resolveAssetUrl(path?: string): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const clean = path.replace(/^\/+/, '');
  return `${base}${clean}`;
}

export async function registerAdminPushDevice(
  adminUid: string,
  deviceLabel: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  try {
    if (isStaticHosting()) {
      return {
        ok: false,
        error:
          'FCM Web Push configuration requires the Express server backend (/api/config/public). Static GitHub Pages hosting supports in-app real-time alerts and full Firestore management.',
      };
    }

    const supported = await isSupported();
    if (!supported) {
      return { ok: false, error: 'Firebase Cloud Messaging is not supported in this browser.' };
    }
    if (!('Notification' in window)) {
      return { ok: false, error: 'Browser Notifications API is unavailable on this device.' };
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        ok: false,
        error: `Notification permission was ${permission}. Please allow notifications in your Android Chrome site settings.`,
      };
    }

    const configResp = await fetch('/api/config/public');
    const contentType = configResp.headers.get('content-type') || '';
    if (!configResp.ok || !contentType.includes('application/json')) {
      return {
        ok: false,
        error:
          'Push config endpoint is unavailable on static hosting. Deploy with Cloud Run (server.ts) for server push dispatch.',
      };
    }
    const configJson = (await configResp.json()) as { vapidKey?: string };
    const vapidKey = configJson.vapidKey?.trim();
    if (!vapidKey) {
      return {
        ok: false,
        error:
          'Permission granted, but FIREBASE_VAPID_KEY is not configured in server Secrets. Add your Web Push VAPID key from Firebase Console -> Project Settings -> Cloud Messaging.',
      };
    }

    const swParams = new URLSearchParams({
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      projectId: firebaseConfig.projectId,
      storageBucket: firebaseConfig.storageBucket,
      messagingSenderId: firebaseConfig.messagingSenderId,
      appId: firebaseConfig.appId,
    });
    const registration = await navigator.serviceWorker.register(
      `${resolveAssetUrl('firebase-messaging-sw.js')}?${swParams.toString()}`
    );

    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return { ok: false, error: 'Could not retrieve an FCM registration token for this device.' };
    }

    const tokenId = `dev_${adminUid.slice(0, 12)}_${token.slice(-16).replace(/[^a-zA-Z0-9_-]/g, '')}`;
    await setDoc(doc(db, 'fcmTokens', tokenId), {
      token,
      adminUid,
      deviceLabel: deviceLabel.slice(0, 120) || 'Admin Device',
      updatedAt: serverTimestamp(),
    });

    onMessage(messaging, (payload) => {
      if (Notification.permission === 'granted' && payload.notification) {
        new Notification(payload.notification.title || 'Dr. Samiullah Khan — Store Alert', {
          body: payload.notification.body,
          icon: resolveAssetUrl('pwa-192x192.png'),
        });
      }
    });

    return { ok: true, token };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to enable push notifications.',
    };
  }
}
