import React from 'react';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/gmail.modify',
];

export const GOOGLE_WORKSPACE_SCOPES = GOOGLE_DRIVE_SCOPES;

function getFirebaseApp() {
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}

const googleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// Strictly in-memory token cache (never stored in localStorage or sessionStorage)
let isSigningIn = false;
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleUser: User | null = null;

export function getGoogleDriveAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function getGoogleDriveUser(): User | null {
  return cachedGoogleUser;
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, accessToken: string) => void,
  onAuthClear?: () => void,
): () => void {
  const auth = getAuth(getFirebaseApp());
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedGoogleAccessToken) {
        cachedGoogleUser = user;
        onAuthSuccess?.(user, cachedGoogleAccessToken);
      } else if (!isSigningIn) {
        cachedGoogleAccessToken = null;
        cachedGoogleUser = null;
        onAuthClear?.();
      }
    } else {
      cachedGoogleAccessToken = null;
      cachedGoogleUser = null;
      onAuthClear?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = getAuth(getFirebaseApp());
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not return a Drive access token. Please try signing in again.');
    }
    cachedGoogleAccessToken = credential.accessToken;
    cachedGoogleUser = result.user;
    return { user: result.user, accessToken: credential.accessToken };
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === 'auth/popup-blocked') {
      throw new Error('Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in window was closed before finishing. Please try again.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('This app domain is not yet authorized for Google sign-in. Refresh or try again from the main app URL.');
    }
    if (code === 'auth/internal-error') {
      throw new Error('Google sign-in encountered an internal error. Please refresh the page and click Sign in with Google again.');
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGoogleDrive(): Promise<void> {
  const auth = getAuth(getFirebaseApp());
  cachedGoogleAccessToken = null;
  cachedGoogleUser = null;
  await auth.signOut().catch(() => null);
}

interface GoogleSignInButtonProps {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  onClick,
  disabled = false,
  label = 'Sign in with Google',
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="inline-flex items-center gap-3 px-4 py-2.5 rounded-lg border border-[#747775] bg-white text-[#1f1f1f] text-sm font-medium shadow-xs hover:bg-[#f8f9fa] active:bg-[#f1f3f4] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
  >
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-4 h-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
    <span>{label}</span>
  </button>
);
