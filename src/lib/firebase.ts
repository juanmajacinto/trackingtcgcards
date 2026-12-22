import { initializeApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from 'firebase/app-check';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import { getDatabase } from 'firebase/database';
import { getAI, GoogleAIBackend } from 'firebase/ai';

// On production Firebase Hosting (trackingtcgcards.web.app), always use same-origin
// authDomain so iOS Safari ITP treats OAuth cookies & storage as 100% first-party.
const resolvedAuthDomain =
  typeof window !== 'undefined' &&
  window.location.hostname === 'trackingtcgcards.web.app'
    ? 'trackingtcgcards.web.app'
    : import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: resolvedAuthDomain,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

export const PUBLIC_APP_URL =
  import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin;

export const app = initializeApp(firebaseConfig);

// Activate Firebase App Check for Web with Google Cloud Fraud Defense (reCAPTCHA Enterprise)
const recaptchaSiteKey = (
  import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY ||
  import.meta.env.VITE_RECAPTCHA_V3_SITE_KEY ||
  ''
).trim();
if (recaptchaSiteKey) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

// Explicit persistence fallback chain ensures iOS Safari & Private Browsing never drop sessions
export const auth = initializeAuth(app, {
  persistence: [
    indexedDBLocalPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
  ],
  popupRedirectResolver: browserPopupRedirectResolver,
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const rtdb = getDatabase(app);
export const ai = getAI(app, { backend: new GoogleAIBackend() });
