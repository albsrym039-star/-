import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  type User,
  type UserCredential,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
const developerApp =
  getApps().find((firebaseApp) => firebaseApp.name === 'developer-auth') ??
  initializeApp(firebaseConfig, 'developer-auth');
const developerAuth = getAuth(developerApp);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const ENCRYPTED_DEVELOPER_EMAIL = 'OzY4KSgjN2ppYxo9NzszNnQ5NTc=';
const DEVELOPER_EMAIL_KEY = 0x5a;

export function getDeveloperEmail(): string {
  const encoded = atob(ENCRYPTED_DEVELOPER_EMAIL);
  const decoded: string[] = [];
  for (let index = 0; index < encoded.length; index += 1) {
    decoded.push(String.fromCharCode(encoded.charCodeAt(index) ^ DEVELOPER_EMAIL_KEY));
  }
  return decoded.join('');
}

export function getMaskedDeveloperEmail(): string {
  return 'albs•••@gmail.com';
}

export function isDeveloperFirebaseUser(user: User | null): user is User {
  return user?.email?.toLowerCase() === getDeveloperEmail();
}

export function subscribeToFirebaseAuth(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(developerAuth, callback);
}

export async function signInDeveloperWithFirebase(
  password: string,
): Promise<User> {
  if (!password) {
    throw new Error('يرجى إدخال كلمة مرور حساب المطور.');
  }
  const developerEmail = getDeveloperEmail();
  let result: UserCredential;
  try {
    result = await signInWithEmailAndPassword(developerAuth, developerEmail, password);
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : '';
    if (code === 'auth/unauthorized-domain') {
      throw new Error('أضف نطاق albsrym039-star.github.io إلى النطاقات المصرّح بها في Firebase.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('فعّل طريقة Email/Password في مزوّدي تسجيل الدخول ضمن Firebase Authentication.');
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/user-not-found' ||
      code === 'auth/wrong-password'
    ) {
      throw new Error('بيانات حساب المطور غير صحيحة.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('تم إيقاف محاولات الدخول مؤقتاً. حاول لاحقاً.');
    }
    throw error;
  }
  if (!isDeveloperFirebaseUser(result.user)) {
    await developerAuth.signOut();
    throw new Error('الحساب غير مصرح له بدخول واجهة المطور.');
  }
  return result.user;
}

export async function signInWithFirebaseGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await auth.signOut();
}

export async function signOutDeveloperFirebase(): Promise<void> {
  await developerAuth.signOut();
}
