import { deleteApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const developerApp =
  getApps().find((firebaseApp) => firebaseApp.name === 'developer-auth') ??
  initializeApp(firebaseConfig, 'developer-auth');
export const developerAuth = getAuth(developerApp);
export const db = getFirestore(developerApp, firebaseConfig.firestoreDatabaseId);

// Separate Firebase app/auth/firestore instance for merchant sessions so merchant and developer
// auth tokens never overwrite or sign out each other.
export const merchantApp =
  getApps().find((firebaseApp) => firebaseApp.name === 'merchant-auth') ??
  initializeApp(firebaseConfig, 'merchant-auth');
export const merchantAuth = getAuth(merchantApp);
export const merchantDb = getFirestore(merchantApp, firebaseConfig.firestoreDatabaseId);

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

export function getCurrentDeveloperUser(): User | null {
  return developerAuth.currentUser;
}

export function getCurrentMerchantFirebaseUser(): User | null {
  return merchantAuth.currentUser;
}

export function subscribeToFirebaseAuth(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(developerAuth, callback);
}

export function subscribeToMerchantFirebaseAuth(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(merchantAuth, callback);
}

/**
 * Normalizes Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII 0-9.
 */
export function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

export function normalizeCloudPhone(raw: string): string {
  const ascii = toAsciiDigits(raw).trim();
  const hasPlus = ascii.startsWith('+');
  const digits = ascii.replace(/[^\d]/g, '');
  return hasPlus && digits ? `+${digits}` : digits;
}

export function getMerchantSyntheticEmail(phone: string): string {
  const digits = toAsciiDigits(phone).replace(/[^\d]/g, '');
  if (!digits || digits.length < 6) {
    throw new Error('رقم الهاتف غير صالح لإنشاء حساب قاعدة البيانات السحابية.');
  }
  return `m.${digits}@merchant.smartdebt.app`;
}

function getFirebaseErrorCode(error: unknown): string {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : '';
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
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/unauthorized-domain') {
      throw new Error('أضف نطاق التطبيق إلى النطاقات المصرّح بها في Firebase Authentication.');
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

export async function sendDeveloperEmailVerification(): Promise<{ alreadyVerified: boolean }> {
  const user = developerAuth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول بحساب المطور أولاً.');
  }
  await user.reload();
  if (user.emailVerified) {
    await user.getIdToken(true);
    return { alreadyVerified: true };
  }
  try {
    await sendEmailVerification(user);
    return { alreadyVerified: false };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/too-many-requests') {
      throw new Error('تم إرسال عدة طلبات مؤخراً. انتظر دقيقة أو تفقد مجلد الرسائل غير المرغوب فيها (Spam).');
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('تعذر الاتصال بالإنترنت لإرسال رابط التوثيق.');
    }
    throw error;
  }
}

export async function refreshDeveloperEmailVerification(): Promise<boolean> {
  const user = developerAuth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول بحساب المطور أولاً.');
  }
  await user.reload();
  if (user.emailVerified) {
    // Refresh the JWT so Firestore security rules immediately observe email_verified: true.
    await user.getIdToken(true);
    return true;
  }
  return false;
}

export async function signOutDeveloperFirebase(): Promise<void> {
  await developerAuth.signOut();
}

/**
 * Provisions a merchant Firebase Auth account (Email/Password) using a disposable secondary app
 * so the currently signed-in developer session is NEVER interrupted or signed out.
 */
export async function provisionMerchantAuthAccount(
  phone: string,
  password: string,
): Promise<{ uid: string; syntheticEmail: string; reusedExisting: boolean }> {
  const syntheticEmail = getMerchantSyntheticEmail(phone);
  if (!password || password.length < 6) {
    throw new Error('لإنشاء حساب التاجر في قاعدة البيانات السحابية يجب أن تكون كلمة المرور 6 أحرف أو أرقام على الأقل.');
  }

  const tempAppName = `merchant-provisioner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tempApp = initializeApp(firebaseConfig, tempAppName);
  const tempAuth = getAuth(tempApp);

  try {
    try {
      const cred = await createUserWithEmailAndPassword(tempAuth, syntheticEmail, password);
      return { uid: cred.user.uid, syntheticEmail, reusedExisting: false };
    } catch (error) {
      const code = getFirebaseErrorCode(error);
      if (code === 'auth/email-already-in-use') {
        try {
          const existingCred = await signInWithEmailAndPassword(tempAuth, syntheticEmail, password);
          return { uid: existingCred.user.uid, syntheticEmail, reusedExisting: true };
        } catch (signInError) {
          const signInCode = getFirebaseErrorCode(signInError);
          if (
            signInCode === 'auth/wrong-password' ||
            signInCode === 'auth/invalid-credential'
          ) {
            throw new Error(
              'هذا الرقم مسجّل مسبقاً في قاعدة البيانات بكلمة مرور مختلفة. أدخل كلمة المرور السابقة لربطه أو غيّرها من وحدة Firebase.',
            );
          }
          throw signInError;
        }
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'يجب تفعيل خيار Email/Password في Firebase Authentication ← Sign-in method لإنشاء حسابات التجار السحابية.',
        );
      }
      if (code === 'auth/weak-password') {
        throw new Error('كلمة المرور ضعيفة جداً — استخدم 6 أحرف أو أرقام على الأقل.');
      }
      if (code === 'auth/network-request-failed') {
        throw new Error('تعذر الاتصال بالإنترنت أثناء إنشاء حساب التاجر السحابي.');
      }
      throw error;
    }
  } finally {
    try {
      await signOut(tempAuth);
    } catch {
      // ignore cleanup sign-out error
    }
    try {
      await deleteApp(tempApp);
    } catch {
      // ignore cleanup delete error
    }
  }
}

export async function signInMerchantWithFirebase(
  phone: string,
  password: string,
): Promise<User> {
  const syntheticEmail = getMerchantSyntheticEmail(phone);
  try {
    const result = await signInWithEmailAndPassword(merchantAuth, syntheticEmail, password);
    return result.user;
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/operation-not-allowed') {
      throw new Error('ميزة تسجيل الدخول بالبريد/كلمة المرور غير مفعّلة في Firebase Authentication.');
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/user-not-found' ||
      code === 'auth/wrong-password'
    ) {
      throw new Error('بيانات الدخول غير صحيحة.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('تم إيقاف محاولات الدخول مؤقتاً. حاول لاحقاً.');
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('لا يوجد اتصال بالإنترنت للتحقق من الحساب.');
    }
    throw error;
  }
}

export async function signOutMerchantFirebase(): Promise<void> {
  await merchantAuth.signOut();
}

export async function testFirestoreConnection(): Promise<'online' | 'offline'> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return 'online';
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('the client is offline')) {
      return 'offline';
    }
    // Permission-denied on the probe doc confirms Firestore backend is reachable.
    return 'online';
  }
}
