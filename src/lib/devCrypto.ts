/**
 * Client-side encryption & salted password hashing for developer credentials.
 * Uses Web Crypto API:
 * - PBKDF2-HMAC-SHA256 (120,000 iterations, random 16-byte salt) for phone & password verification
 * - AES-256-GCM (random 12-byte IV) with a PBKDF2-derived key for encrypting developer metadata at rest
 * Plaintext developer passwords are NEVER persisted to localStorage.
 */

const PBKDF2_ITERATIONS = 120_000;
const ENCRYPTED_FORMAT_VERSION = 1;

export interface EncryptedDeveloperAuth {
  version: number;
  algorithm: 'AES-GCM-256/PBKDF2-SHA256' | 'LOCAL-FALLBACK';
  iterations: number;
  phoneSalt: string;
  phoneHash: string;
  passwordSalt: string;
  passwordHash: string;
  encSalt: string;
  iv: string;
  ciphertext: string;
  phoneMasked: string;
  mastercardMasked: string;
  hasMastercard: boolean;
  updatedAt: string;
}

export interface DeveloperSecretPayload {
  phone: string;
  mastercardNumber: string;
  lifetimeCode: string;
}

function hasSubtleCrypto(): boolean {
  return (
    typeof crypto !== 'undefined' &&
    Boolean(crypto.subtle) &&
    typeof crypto.getRandomValues === 'function' &&
    typeof TextEncoder !== 'undefined' &&
    typeof TextDecoder !== 'undefined'
  );
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function normalizeDevPhoneForAuth(phone: string): string {
  return phone.replace(/[\s\-()]/g, '').trim();
}

export function maskPhoneHint(phone: string): string {
  const digits = phone.replace(/\s+/g, '').trim();
  if (!digits) return '';
  if (digits.length <= 4) return '•'.repeat(digits.length);
  const prefix = digits.slice(0, 2);
  const suffix = digits.slice(-2);
  return `${prefix}${'•'.repeat(Math.max(4, digits.length - 4))}${suffix}`;
}

export function maskMastercardHint(card: string): string {
  const digits = card.replace(/[^\d]/g, '').trim();
  if (!digits) return '';
  if (digits.length <= 4) return '•'.repeat(digits.length);
  return `${'•'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

// Deterministic fallback only for non-secure HTTP environments lacking crypto.subtle
function fallbackDigest(input: string, salt: string): string {
  let state = `${salt}|${input}`;
  for (let round = 0; round < 64; round += 1) {
    let h1 = 0x811c9dc5 ^ round;
    let h2 = 0x01000193 ^ state.length;
    for (let i = 0; i < state.length; i += 1) {
      const ch = state.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    state = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0') + ':' + salt;
  }
  return state.split(':')[0];
}

function fallbackXorCipher(data: Uint8Array, secret: string, salt: string): Uint8Array<ArrayBuffer> {
  const keyText = fallbackDigest(secret, salt);
  const buffer = new ArrayBuffer(data.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < data.length; i += 1) {
    out[i] = data[i] ^ keyText.charCodeAt(i % keyText.length) ^ ((i * 31) & 0xff);
  }
  return out;
}

async function derivePbkdf2Bits(
  secret: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  lengthBits = 256,
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    lengthBits,
  );
  return new Uint8Array(bits);
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptDeveloperAuth(
  payload: DeveloperSecretPayload,
  password: string,
): Promise<EncryptedDeveloperAuth> {
  const normalizedPhone = normalizeDevPhoneForAuth(payload.phone);
  const phoneSaltBytes = randomBytes(16);
  const passwordSaltBytes = randomBytes(16);
  const encSaltBytes = randomBytes(16);
  const ivBytes = randomBytes(12);
  const serialized = JSON.stringify({
    phone: payload.phone.trim(),
    mastercardNumber: payload.mastercardNumber.trim(),
    lifetimeCode: payload.lifetimeCode.trim(),
  });
  const now = new Date().toISOString();

  if (hasSubtleCrypto()) {
    const [phoneHashBytes, passwordHashBytes, aesKey] = await Promise.all([
      derivePbkdf2Bits(normalizedPhone, phoneSaltBytes, PBKDF2_ITERATIONS),
      derivePbkdf2Bits(password, passwordSaltBytes, PBKDF2_ITERATIONS),
      deriveAesKey(password, encSaltBytes, PBKDF2_ITERATIONS),
    ]);
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBytes },
      aesKey,
      new TextEncoder().encode(serialized),
    );
    return {
      version: ENCRYPTED_FORMAT_VERSION,
      algorithm: 'AES-GCM-256/PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      phoneSalt: bytesToBase64(phoneSaltBytes),
      phoneHash: bytesToHex(phoneHashBytes),
      passwordSalt: bytesToBase64(passwordSaltBytes),
      passwordHash: bytesToHex(passwordHashBytes),
      encSalt: bytesToBase64(encSaltBytes),
      iv: bytesToBase64(ivBytes),
      ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
      phoneMasked: maskPhoneHint(payload.phone),
      mastercardMasked: maskMastercardHint(payload.mastercardNumber),
      hasMastercard: Boolean(payload.mastercardNumber.trim()),
      updatedAt: now,
    };
  }

  // Fallback for non-secure HTTP WebViews lacking SubtleCrypto
  const phoneSaltB64 = bytesToBase64(phoneSaltBytes);
  const passwordSaltB64 = bytesToBase64(passwordSaltBytes);
  const encSaltB64 = bytesToBase64(encSaltBytes);
  const plainBytes = new TextEncoder().encode(serialized);
  const cipherBytes = fallbackXorCipher(plainBytes, password, encSaltB64);
  return {
    version: ENCRYPTED_FORMAT_VERSION,
    algorithm: 'LOCAL-FALLBACK',
    iterations: 64,
    phoneSalt: phoneSaltB64,
    phoneHash: fallbackDigest(normalizedPhone, phoneSaltB64),
    passwordSalt: passwordSaltB64,
    passwordHash: fallbackDigest(password, passwordSaltB64),
    encSalt: encSaltB64,
    iv: bytesToBase64(ivBytes),
    ciphertext: bytesToBase64(cipherBytes),
    phoneMasked: maskPhoneHint(payload.phone),
    mastercardMasked: maskMastercardHint(payload.mastercardNumber),
    hasMastercard: Boolean(payload.mastercardNumber.trim()),
    updatedAt: now,
  };
}

export async function verifyAndDecryptDeveloperAuth(
  encrypted: EncryptedDeveloperAuth,
  rawPhone: string,
  rawPassword: string,
): Promise<{ ok: boolean; payload?: DeveloperSecretPayload }> {
  const normalizedPhone = normalizeDevPhoneForAuth(rawPhone);
  if (!normalizedPhone || !rawPassword) {
    return { ok: false };
  }

  try {
    if (encrypted.algorithm === 'AES-GCM-256/PBKDF2-SHA256') {
      if (!hasSubtleCrypto()) return { ok: false };
      const phoneSaltBytes = base64ToBytes(encrypted.phoneSalt);
      const passwordSaltBytes = base64ToBytes(encrypted.passwordSalt);
      const [phoneHashBytes, passwordHashBytes] = await Promise.all([
        derivePbkdf2Bits(normalizedPhone, phoneSaltBytes, encrypted.iterations),
        derivePbkdf2Bits(rawPassword, passwordSaltBytes, encrypted.iterations),
      ]);
      const phoneOk = safeEqual(bytesToHex(phoneHashBytes), encrypted.phoneHash);
      const passwordOk = safeEqual(bytesToHex(passwordHashBytes), encrypted.passwordHash);
      if (!phoneOk || !passwordOk) {
        return { ok: false };
      }
      const aesKey = await deriveAesKey(
        rawPassword,
        base64ToBytes(encrypted.encSalt),
        encrypted.iterations,
      );
      const decryptedBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(encrypted.iv) },
        aesKey,
        base64ToBytes(encrypted.ciphertext),
      );
      const parsed = JSON.parse(new TextDecoder().decode(decryptedBuffer)) as Partial<DeveloperSecretPayload>;
      if (typeof parsed.phone !== 'string' || typeof parsed.lifetimeCode !== 'string') {
        return { ok: false };
      }
      return {
        ok: true,
        payload: {
          phone: parsed.phone,
          mastercardNumber: typeof parsed.mastercardNumber === 'string' ? parsed.mastercardNumber : '',
          lifetimeCode: parsed.lifetimeCode,
        },
      };
    }

    const phoneOk = safeEqual(
      fallbackDigest(normalizedPhone, encrypted.phoneSalt),
      encrypted.phoneHash,
    );
    const passwordOk = safeEqual(
      fallbackDigest(rawPassword, encrypted.passwordSalt),
      encrypted.passwordHash,
    );
    if (!phoneOk || !passwordOk) {
      return { ok: false };
    }
    const plainBytes = fallbackXorCipher(
      base64ToBytes(encrypted.ciphertext),
      rawPassword,
      encrypted.encSalt,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBytes)) as Partial<DeveloperSecretPayload>;
    if (typeof parsed.phone !== 'string' || typeof parsed.lifetimeCode !== 'string') {
      return { ok: false };
    }
    return {
      ok: true,
      payload: {
        phone: parsed.phone,
        mastercardNumber: typeof parsed.mastercardNumber === 'string' ? parsed.mastercardNumber : '',
        lifetimeCode: parsed.lifetimeCode,
      },
    };
  } catch {
    return { ok: false };
  }
}

export async function verifyDeveloperPasswordOnly(
  encrypted: EncryptedDeveloperAuth,
  rawPassword: string,
): Promise<{ ok: boolean; payload?: DeveloperSecretPayload }> {
  if (!rawPassword) return { ok: false };
  try {
    if (encrypted.algorithm === 'AES-GCM-256/PBKDF2-SHA256') {
      if (!hasSubtleCrypto()) return { ok: false };
      const passwordHashBytes = await derivePbkdf2Bits(
        rawPassword,
        base64ToBytes(encrypted.passwordSalt),
        encrypted.iterations,
      );
      if (!safeEqual(bytesToHex(passwordHashBytes), encrypted.passwordHash)) {
        return { ok: false };
      }
      const aesKey = await deriveAesKey(
        rawPassword,
        base64ToBytes(encrypted.encSalt),
        encrypted.iterations,
      );
      const decryptedBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(encrypted.iv) },
        aesKey,
        base64ToBytes(encrypted.ciphertext),
      );
      const parsed = JSON.parse(new TextDecoder().decode(decryptedBuffer)) as Partial<DeveloperSecretPayload>;
      if (typeof parsed.phone !== 'string' || typeof parsed.lifetimeCode !== 'string') {
        return { ok: false };
      }
      return {
        ok: true,
        payload: {
          phone: parsed.phone,
          mastercardNumber: typeof parsed.mastercardNumber === 'string' ? parsed.mastercardNumber : '',
          lifetimeCode: parsed.lifetimeCode,
        },
      };
    }

    if (
      !safeEqual(
        fallbackDigest(rawPassword, encrypted.passwordSalt),
        encrypted.passwordHash,
      )
    ) {
      return { ok: false };
    }
    const plainBytes = fallbackXorCipher(
      base64ToBytes(encrypted.ciphertext),
      rawPassword,
      encrypted.encSalt,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBytes)) as Partial<DeveloperSecretPayload>;
    if (typeof parsed.phone !== 'string' || typeof parsed.lifetimeCode !== 'string') {
      return { ok: false };
    }
    return {
      ok: true,
      payload: {
        phone: parsed.phone,
        mastercardNumber: typeof parsed.mastercardNumber === 'string' ? parsed.mastercardNumber : '',
        lifetimeCode: parsed.lifetimeCode,
      },
    };
  } catch {
    return { ok: false };
  }
}

export function sanitizeEncryptedDeveloperAuth(raw: unknown): EncryptedDeveloperAuth | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Partial<EncryptedDeveloperAuth>;
  if (
    typeof obj.phoneSalt !== 'string' ||
    !obj.phoneSalt ||
    typeof obj.phoneHash !== 'string' ||
    !obj.phoneHash ||
    typeof obj.passwordSalt !== 'string' ||
    !obj.passwordSalt ||
    typeof obj.passwordHash !== 'string' ||
    !obj.passwordHash ||
    typeof obj.encSalt !== 'string' ||
    !obj.encSalt ||
    typeof obj.iv !== 'string' ||
    !obj.iv ||
    typeof obj.ciphertext !== 'string' ||
    !obj.ciphertext
  ) {
    return null;
  }
  return {
    version: typeof obj.version === 'number' ? obj.version : ENCRYPTED_FORMAT_VERSION,
    algorithm:
      obj.algorithm === 'LOCAL-FALLBACK' ? 'LOCAL-FALLBACK' : 'AES-GCM-256/PBKDF2-SHA256',
    iterations:
      typeof obj.iterations === 'number' && obj.iterations > 0
        ? obj.iterations
        : PBKDF2_ITERATIONS,
    phoneSalt: obj.phoneSalt,
    phoneHash: obj.phoneHash,
    passwordSalt: obj.passwordSalt,
    passwordHash: obj.passwordHash,
    encSalt: obj.encSalt,
    iv: obj.iv,
    ciphertext: obj.ciphertext,
    phoneMasked: typeof obj.phoneMasked === 'string' ? obj.phoneMasked : '',
    mastercardMasked: typeof obj.mastercardMasked === 'string' ? obj.mastercardMasked : '',
    hasMastercard: Boolean(obj.hasMastercard),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}
