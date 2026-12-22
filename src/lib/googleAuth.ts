import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

const provider = new GoogleAuthProvider();
for (const scope of DRIVE_SCOPES) {
  provider.addScope(scope);
}
// Prompt account selection so users can pick the exact Google Drive account
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// Access token is kept strictly in memory (never localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

export function initGoogleDriveAuth(
  onAuthenticated: (user: User, accessToken: string) => void,
  onSignedOut: (userWithoutToken: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthenticated(user, cachedAccessToken);
      } else if (!isSigningIn) {
        // Session exists in Firebase Auth, but OAuth access token is not in memory after reload.
        onSignedOut(user);
      }
    } else {
      cachedAccessToken = null;
      onSignedOut(null);
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('لم يتم الحصول على إذن الوصول إلى Google Drive. حاول مرة أخرى.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedAccessToken = null;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}
