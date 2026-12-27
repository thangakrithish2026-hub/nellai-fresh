import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.file',
];

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleAuthProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleAuthProvider.addScope(scope);
}
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory cache ONLY for Google Workspace OAuth access token and Phone session token (never localStorage)
let cachedWorkspaceToken: string | null = null;
let cachedPhoneToken: string | null = null;
let isSigningIn = false;

export const getWorkspaceAccessToken = (): string | null => cachedWorkspaceToken;

export const clearWorkspaceAccessToken = (): void => {
  cachedWorkspaceToken = null;
};

export const setPhoneSessionToken = (token: string | null): void => {
  cachedPhoneToken = token;
};

export const getPhoneSessionToken = (): string | null => cachedPhoneToken;

export const hasActiveSession = (): boolean =>
  Boolean(cachedPhoneToken || auth.currentUser);

export const initAuth = (
  onAuthState: (user: User | null, hasWorkspaceToken: boolean) => void,
) => {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedWorkspaceToken = null;
      if (!cachedPhoneToken) {
        onAuthState(null, false);
      }
    } else if (!isSigningIn) {
      cachedPhoneToken = null;
      onAuthState(user, Boolean(cachedWorkspaceToken));
    }
  });
};

export const signInWithGoogle = async (): Promise<{
  user: User;
  accessToken: string | null;
}> => {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedWorkspaceToken = credential?.accessToken ?? null;
    cachedPhoneToken = null;
    return { user: result.user, accessToken: cachedWorkspaceToken };
  } finally {
    isSigningIn = false;
  }
};

export const logOut = async (): Promise<void> => {
  cachedWorkspaceToken = null;
  cachedPhoneToken = null;
  if (auth.currentUser) {
    await signOut(auth);
  }
};

export async function getActiveAuthToken(): Promise<string> {
  if (cachedPhoneToken) {
    return cachedPhoneToken;
  }
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  return user.getIdToken();
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = await getActiveAuthToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
