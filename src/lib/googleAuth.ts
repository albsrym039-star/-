import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

function buildDriveProvider(forceConsent = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: forceConsent ? 'select_account consent' : 'select_account',
    include_granted_scopes: 'true',
  });
  return provider;
}

function mapGoogleAuthError(err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = err instanceof Error ? err.message : '';

  switch (code) {
    case 'auth/popup-blocked':
      return new Error(
        'تم حظر نافذة تسجيل الدخول المنبثقة. اسمح بالنوافذ المنبثقة في المتصفح أو افتح التطبيق في تبويب مستقل ثم حاول مرة أخرى.',
      );
    case 'auth/popup-closed-by-user':
      return new Error('تم إغلاق نافذة تسجيل الدخول قبل إكمال الربط. اضغط مرة أخرى للمتابعة.');
    case 'auth/cancelled-popup-request':
      return new Error('يوجد طلب تسجيل دخول قيد التنفيذ بالفعل. يرجى الانتظار لحظة والمحاولة مجدداً.');
    case 'auth/unauthorized-domain':
      return new Error(
        'نطاق التشغيل الحالي غير مُضاف ضمن النطاقات المصرح بها في إعدادات Firebase Auth.',
      );
    case 'auth/network-request-failed':
      return new Error('تعذر الاتصال بخوادم Google. تحقق من اتصال الإنترنت وحاول مرة أخرى.');
    case 'auth/operation-not-supported-in-this-environment':
      return new Error(
        'متصفح التطبيق الداخلي لا يدعم نافذة Google المنبثقة. افتح التطبيق في متصفح Chrome أو Safari لإتمام الربط.',
      );
    case 'auth/account-exists-with-different-credential':
      return new Error('هذا البريد الإلكتروني مرتبط بطريقة تسجيل دخول مختلفة.');
    case 'auth/user-disabled':
      return new Error('تم تعطيل هذا الحساب من Google.');
    default:
      if (rawMessage && !rawMessage.startsWith('Firebase:')) {
        return new Error(rawMessage);
      }
      return new Error('تعذر تسجيل الدخول بحساب Google. تأكد من السماح بالنوافذ المنبثقة واتصال الإنترنت.');
  }
}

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

export async function signInWithGoogleDrive(options?: {
  forceConsent?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
}> {
  if (isSigningIn) {
    throw new Error('عملية تسجيل الدخول قيد التنفيذ بالفعل.');
  }
  isSigningIn = true;
  try {
    const provider = buildDriveProvider(Boolean(options?.forceConsent));
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('لم يتم الحصول على إذن الوصول إلى Google Drive. تأكد من الموافقة على صلاحية Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    throw mapGoogleAuthError(err);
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
