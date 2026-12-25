import { Capacitor } from '@capacitor/core';
import {
  BiometryType,
  NativeBiometric,
} from '@capgo/capacitor-native-biometric';

export type SecurityMethod = 'password' | 'fingerprint' | 'both';
export type SecurityAction = 'app_open' | 'edit_contact' | 'delete_contact' | 'manage_security';

export interface SecurityConfig {
  enabled: boolean;
  method: SecurityMethod;
  protectAppOpen: boolean;
  protectEditContact: boolean;
  protectDeleteContact: boolean;
  passwordHash: string | null;
  passwordSalt: string | null;
  biometricCredentialId: string | null;
  biometricLabel: string | null;
  updatedAt: string | null;
}

type SecurityStoreMap = Record<string, SecurityConfig>;

const SECURITY_STORAGE_KEY = 'smart_debt_security_v1';
const NATIVE_BIOMETRIC_CREDENTIAL_ID = 'native-android-biometric-v1';

export function createDefaultSecurityConfig(): SecurityConfig {
  return {
    enabled: false,
    method: 'password',
    protectAppOpen: true,
    protectEditContact: true,
    protectDeleteContact: true,
    passwordHash: null,
    passwordSalt: null,
    biometricCredentialId: null,
    biometricLabel: null,
    updatedAt: null,
  };
}

function normalizeScopeKey(scopeKey?: string | null): string {
  const clean = (scopeKey ?? '').trim();
  return clean || 'primary';
}

function readStoreMap(): SecurityStoreMap {
  try {
    const raw = window.localStorage.getItem(SECURITY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as SecurityStoreMap;
  } catch {
    return {};
  }
}

function writeStoreMap(map: SecurityStoreMap): void {
  try {
    window.localStorage.setItem(SECURITY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

function sanitizeConfig(raw: unknown): SecurityConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultSecurityConfig();
  }
  const obj = raw as Partial<SecurityConfig>;
  const method: SecurityMethod =
    obj.method === 'fingerprint' || obj.method === 'both' ? obj.method : 'password';
  return {
    enabled: Boolean(obj.enabled),
    method,
    protectAppOpen: typeof obj.protectAppOpen === 'boolean' ? obj.protectAppOpen : true,
    protectEditContact:
      typeof obj.protectEditContact === 'boolean' ? obj.protectEditContact : true,
    protectDeleteContact:
      typeof obj.protectDeleteContact === 'boolean' ? obj.protectDeleteContact : true,
    passwordHash: typeof obj.passwordHash === 'string' && obj.passwordHash ? obj.passwordHash : null,
    passwordSalt: typeof obj.passwordSalt === 'string' && obj.passwordSalt ? obj.passwordSalt : null,
    biometricCredentialId:
      typeof obj.biometricCredentialId === 'string' && obj.biometricCredentialId
        ? obj.biometricCredentialId
        : null,
    biometricLabel:
      typeof obj.biometricLabel === 'string' && obj.biometricLabel.trim()
        ? obj.biometricLabel.trim()
        : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
  };
}

export function loadSecurityConfig(scopeKey?: string | null): SecurityConfig {
  const key = normalizeScopeKey(scopeKey);
  const map = readStoreMap();
  return sanitizeConfig(map[key]);
}

export function saveSecurityConfig(scopeKey: string | null | undefined, config: SecurityConfig): SecurityConfig {
  const key = normalizeScopeKey(scopeKey);
  const next: SecurityConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  const map = readStoreMap();
  map[key] = next;
  writeStoreMap(map);
  return next;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

function fallbackHash(input: string): string {
  // Deterministic non-crypto fallback only for environments lacking SubtleCrypto (e.g., plain HTTP WebView)
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export async function hashSecret(secret: string, salt: string): Promise<string> {
  const payload = `${salt}:${secret}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return `sha256:${bytesToHex(new Uint8Array(digest))}`;
  }
  return `fb:${fallbackHash(payload)}`;
}

export async function setProtectionPassword(
  config: SecurityConfig,
  newPassword: string,
): Promise<{ ok: boolean; config: SecurityConfig; error?: string }> {
  const cleaned = newPassword;
  if (!cleaned || cleaned.trim().length < 4) {
    return {
      ok: false,
      config,
      error: 'يجب أن تتكون كلمة مرور الحماية من 4 أحرف أو أرقام على الأقل.',
    };
  }
  const salt = generateSalt();
  const hash = await hashSecret(cleaned, salt);
  return {
    ok: true,
    config: {
      ...config,
      passwordSalt: salt,
      passwordHash: hash,
      updatedAt: new Date().toISOString(),
    },
  };
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyProtectionPassword(
  config: SecurityConfig,
  attempt: string,
): Promise<boolean> {
  if (!config.passwordHash || !config.passwordSalt) return false;
  const computed = await hashSecret(attempt, config.passwordSalt);
  return safeEqual(computed, config.passwordHash);
}

export function canUsePassword(config: SecurityConfig): boolean {
  return Boolean(config.passwordHash && config.passwordSalt);
}

export function canUseBiometric(config: SecurityConfig): boolean {
  return Boolean(config.biometricCredentialId);
}

export function getActiveAuthFactors(config: SecurityConfig): {
  password: boolean;
  fingerprint: boolean;
} {
  const hasPwd = canUsePassword(config);
  const hasBio = canUseBiometric(config);
  if (config.method === 'password') {
    return { password: hasPwd, fingerprint: false };
  }
  if (config.method === 'fingerprint') {
    return { password: false, fingerprint: hasBio };
  }
  return { password: hasPwd, fingerprint: hasBio };
}

export function hasAnyReadyFactor(config: SecurityConfig): boolean {
  const factors = getActiveAuthFactors(config);
  return factors.password || factors.fingerprint;
}

export function isActionProtected(config: SecurityConfig, action: SecurityAction): boolean {
  if (!config.enabled) return false;
  if (!hasAnyReadyFactor(config)) return false;
  if (action === 'manage_security') return true;
  if (action === 'app_open') return config.protectAppOpen;
  if (action === 'edit_contact') return config.protectEditContact;
  if (action === 'delete_contact') return config.protectDeleteContact;
  return false;
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomChallenge(): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(32);
  const bytes = new Uint8Array(buffer);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

export async function isBiometricSupported(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const result = await NativeBiometric.isAvailable({ useFallback: false });
      return result.strongBiometryIsAvailable;
    }

    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      typeof window.PublicKeyCredential === 'undefined' ||
      !navigator.credentials?.create
    ) {
      return false;
    }
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
      return false;
    }
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerBiometricCredential(
  userLabel: string,
): Promise<{ ok: boolean; credentialId?: string; label?: string; error?: string }> {
  const supported = await isBiometricSupported();
  if (!supported) {
    return {
      ok: false,
      error:
        'بصمة الإصبع غير مدعومة على هذا الجهاز أو المتصفح حالياً. يمكنك استخدام كلمة مرور الحماية بدلاً منها.',
    };
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await NativeBiometric.verifyIdentity({
        title: 'تفعيل بصمة الإصبع',
        reason: `تأكيد ربط البصمة بحساب ${userLabel.trim() || 'التاجر'}`,
        negativeButtonText: 'إلغاء',
        useFallback: false,
        allowedBiometryTypes: [BiometryType.FINGERPRINT],
      });
      return {
        ok: true,
        credentialId: NATIVE_BIOMETRIC_CREDENTIAL_ID,
        label: `بصمة الجهاز (${new Date().toLocaleDateString('ar-IQ')})`,
      };
    } catch {
      return { ok: false, error: 'تعذّر تفعيل البصمة أو تم إلغاء التحقق.' };
    }
  }

  try {
    const userIdBuf = new ArrayBuffer(16);
    const userIdBytes = new Uint8Array(userIdBuf);
    crypto.getRandomValues(userIdBytes);
    const safeName = userLabel.trim() || 'حساب التاجر';

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: randomChallenge(),
        rp: {
          name: 'دفتر الديون الذكي',
        },
        user: {
          id: userIdBytes,
          name: safeName,
          displayName: safeName,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!credential || !credential.rawId) {
      return { ok: false, error: 'لم تكتمل عملية تسجيل بصمة الإصبع.' };
    }

    return {
      ok: true,
      credentialId: bufferToBase64Url(credential.rawId),
      label: `بصمة الجهاز (${new Date().toLocaleDateString('ar-IQ')})`,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return { ok: false, error: 'تم إلغاء عملية التحقق ببصمة الإصبع.' };
    }
    return {
      ok: false,
      error: 'تعذّر ربط بصمة الإصبع على هذا المتصفح. جرّب استخدام كلمة مرور الحماية.',
    };
  }
}

export async function verifyBiometricCredential(
  credentialId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeBiometric.verifyIdentity({
        title: 'التحقق ببصمة الإصبع',
        reason: 'تحقق من هويتك للمتابعة',
        negativeButtonText: 'إلغاء',
        useFallback: false,
        allowedBiometryTypes: [BiometryType.FINGERPRINT],
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذّر التحقق ببصمة الإصبع أو تم إلغاء العملية.' };
    }
  }

  const supported = await isBiometricSupported();
  if (!supported) {
    return {
      ok: false,
      error: 'بصمة الإصبع غير متاحة على هذا الجهاز حالياً.',
    };
  }

  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: randomChallenge(),
        allowCredentials: [
          {
            id: base64UrlToUint8Array(credentialId),
            type: 'public-key',
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    });
    if (!assertion) {
      return { ok: false, error: 'لم يتم التحقق من بصمة الإصبع.' };
    }
    return { ok: true };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return { ok: false, error: 'تم إلغاء أو رفض التحقق ببصمة الإصبع.' };
    }
    return { ok: false, error: 'تعذّر قراءة بصمة الإصبع. يرجى المحاولة مرة أخرى.' };
  }
}
