import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

export const ADMIN_EMAIL = 'sukueapc1weei@gmail.com';

export const isAdminUser = (user: User | null): boolean => {
  if (!user || !user.email) return false;
  return (
    user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified !== false
  );
};

// Least-privilege provider for normal app login (no sensitive Sheets scope).
const basicProvider = new GoogleAuthProvider();
basicProvider.setCustomParameters({ prompt: 'select_account' });

// Elevated provider requested ONLY inside admin-only 語彙管理 when connecting Sheets.
const sheetsProvider = new GoogleAuthProvider();
SHEETS_SCOPES.forEach((scope) => sheetsProvider.addScope(scope));
sheetsProvider.setCustomParameters({ prompt: 'select_account' });

// Sheets access token is cached strictly in memory (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

/**
 * Subscribe to Firebase Auth session state.
 * Preserves the logged-in user across reloads without forcing repeated popups.
 */
export const initAuth = (
  onAuthChanged: (user: User | null, sheetsToken: string | null) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      cachedAccessToken = null;
      onAuthChanged(null, null);
      return;
    }
    onAuthChanged(user, isAdminUser(user) ? cachedAccessToken : null);
  });
};

/**
 * Standard Google Sign-In for all learners (no Google Sheets scope requested).
 */
export const googleBasicSignIn = async (): Promise<{ user: User }> => {
  const result = await signInWithPopup(auth, basicProvider);
  if (!isAdminUser(result.user)) {
    cachedAccessToken = null;
  }
  return { user: result.user };
};

/**
 * Admin Google Sign-In requesting Google Sheets scope.
 */
export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  const result = await signInWithPopup(auth, sheetsProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('接続鍵の取得に失敗しました。もう一度お試しください。');
  }
  if (!isAdminUser(result.user)) {
    cachedAccessToken = null;
    throw new Error('このアカウントは管理者として登録されていません。');
  }
  cachedAccessToken = credential.accessToken;
  return { user: result.user, accessToken: cachedAccessToken };
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const googleLogout = async (): Promise<void> => {
  cachedAccessToken = null;
  await auth.signOut();
};
