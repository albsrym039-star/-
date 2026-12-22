export interface AppAuthState {
  phone: string;
  password: string;
  loggedIn: boolean;
  lifetimeActivated: boolean;
  lifetimeCode: string;
  registeredAt: string | null;
  lastLoginAt: string | null;
  activatedAt: string | null;
}

const APP_AUTH_STORAGE_KEY = 'smart_debt_auth_v1';

function randomSegment(length: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function generateLifetimeCode(): string {
  return `LIFE-${randomSegment(4)}-${randomSegment(4)}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[\s\-()]/g, '').trim();
}

function createDefaultAuthState(): AppAuthState {
  return {
    phone: '',
    password: '',
    loggedIn: false,
    lifetimeActivated: false,
    lifetimeCode: generateLifetimeCode(),
    registeredAt: null,
    lastLoginAt: null,
    activatedAt: null,
  };
}

export function saveAppAuthState(state: AppAuthState): void {
  try {
    window.localStorage.setItem(APP_AUTH_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

export function loadAppAuthState(): AppAuthState {
  try {
    const raw = window.localStorage.getItem(APP_AUTH_STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultAuthState();
      saveAppAuthState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<AppAuthState>;
    const state: AppAuthState = {
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      password: typeof parsed.password === 'string' ? parsed.password : '',
      loggedIn: Boolean(parsed.loggedIn) && Boolean(parsed.phone) && Boolean(parsed.password),
      lifetimeActivated: Boolean(parsed.lifetimeActivated),
      lifetimeCode:
        typeof parsed.lifetimeCode === 'string' && parsed.lifetimeCode.trim().length > 0
          ? parsed.lifetimeCode.trim()
          : generateLifetimeCode(),
      registeredAt: typeof parsed.registeredAt === 'string' ? parsed.registeredAt : null,
      lastLoginAt: typeof parsed.lastLoginAt === 'string' ? parsed.lastLoginAt : null,
      activatedAt: typeof parsed.activatedAt === 'string' ? parsed.activatedAt : null,
    };
    saveAppAuthState(state);
    return state;
  } catch {
    const fallback = createDefaultAuthState();
    saveAppAuthState(fallback);
    return fallback;
  }
}

export interface AuthActionResult {
  ok: boolean;
  state: AppAuthState;
  error?: string;
  isFirstSetup?: boolean;
}

export function loginWithCredentials(
  current: AppAuthState,
  rawPhone: string,
  rawPassword: string,
): AuthActionResult {
  const phone = rawPhone.trim();
  const password = rawPassword;

  if (!phone) {
    return { ok: false, state: current, error: 'يرجى إدخال رقم الهاتف.' };
  }
  if (!password || password.trim().length < 4) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال كلمة مرور مكونة من 4 أحرف أو أرقام على الأقل.',
    };
  }

  const now = new Date().toISOString();

  // First-time registration: save entered phone & password inside the app
  if (!current.phone || !current.password) {
    const next: AppAuthState = {
      ...current,
      phone,
      password,
      loggedIn: true,
      registeredAt: now,
      lastLoginAt: now,
    };
    saveAppAuthState(next);
    return { ok: true, state: next, isFirstSetup: true };
  }

  const matchesPhone = normalizePhone(phone) === normalizePhone(current.phone);
  const matchesPassword = password === current.password;

  if (!matchesPhone || !matchesPassword) {
    return {
      ok: false,
      state: current,
      error: 'رقم الهاتف أو كلمة المرور غير صحيحة. يمكنك التحقق عبر زر المطور أسفل الشاشة.',
    };
  }

  const next: AppAuthState = {
    ...current,
    loggedIn: true,
    lastLoginAt: now,
  };
  saveAppAuthState(next);
  return { ok: true, state: next, isFirstSetup: false };
}

export function updateStoredCredentials(
  current: AppAuthState,
  rawPhone: string,
  rawPassword: string,
  autoLogin = false,
): AuthActionResult {
  const phone = rawPhone.trim();
  const password = rawPassword;

  if (!phone) {
    return { ok: false, state: current, error: 'يرجى إدخال رقم هاتف صحيح.' };
  }
  if (!password || password.trim().length < 4) {
    return {
      ok: false,
      state: current,
      error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.',
    };
  }

  const now = new Date().toISOString();
  const isFirstSetup = !current.phone || !current.password;
  const next: AppAuthState = {
    ...current,
    phone,
    password,
    loggedIn: autoLogin ? true : current.loggedIn,
    registeredAt: current.registeredAt ?? now,
    lastLoginAt: autoLogin ? now : current.lastLoginAt,
  };
  saveAppAuthState(next);
  return { ok: true, state: next, isFirstSetup };
}

export function enterAppWithStoredCredentials(current: AppAuthState): AuthActionResult {
  if (!current.phone || !current.password) {
    return {
      ok: false,
      state: current,
      error: 'يرجى تسجيل رقم الهاتف وكلمة المرور أولاً.',
    };
  }
  const next: AppAuthState = {
    ...current,
    loggedIn: true,
    lastLoginAt: new Date().toISOString(),
  };
  saveAppAuthState(next);
  return { ok: true, state: next, isFirstSetup: false };
}

export function activateLifetimeLicense(
  current: AppAuthState,
  rawCode: string,
): AuthActionResult {
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    return { ok: false, state: current, error: 'يرجى إدخال كود تفعيل نسخة مدى الحياة.' };
  }
  if (code !== current.lifetimeCode.trim().toUpperCase()) {
    return {
      ok: false,
      state: current,
      error: 'كود التفعيل غير مطابق. يمكنك نسخ الكود الصحيح من نافذة المطور.',
    };
  }

  const next: AppAuthState = {
    ...current,
    lifetimeActivated: true,
    activatedAt: new Date().toISOString(),
  };
  saveAppAuthState(next);
  return { ok: true, state: next };
}

export function regenerateLifetimeCode(current: AppAuthState): AppAuthState {
  const next: AppAuthState = {
    ...current,
    lifetimeCode: generateLifetimeCode(),
  };
  saveAppAuthState(next);
  return next;
}

export function logoutApp(current: AppAuthState): AppAuthState {
  const next: AppAuthState = {
    ...current,
    loggedIn: false,
  };
  saveAppAuthState(next);
  return next;
}

export function activateLifetimeWithCredentials(
  current: AppAuthState,
  rawPhone: string,
  rawPassword: string,
): AuthActionResult {
  const phone = rawPhone.trim();
  const password = rawPassword;

  if (!phone) {
    return { ok: false, state: current, error: 'يرجى إدخال رقم الهاتف للتفعيل.' };
  }
  if (!password || password.trim().length < 4) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال كلمة مرور لا تقل عن 4 أحرف أو أرقام.',
    };
  }

  const now = new Date().toISOString();
  const next: AppAuthState = {
    ...current,
    phone,
    password,
    lifetimeActivated: true,
    registeredAt: current.registeredAt ?? now,
    activatedAt: now,
  };
  saveAppAuthState(next);
  return { ok: true, state: next };
}

export function developerRegisterAndActivate(
  current: AppAuthState,
  rawPhone: string,
  rawPassword: string,
): AuthActionResult {
  const phone = rawPhone.trim();
  const password = rawPassword;

  if (!phone) {
    return { ok: false, state: current, error: 'يرجى إدخال رقم الهاتف للتسجيل والتفعيل.' };
  }
  if (!password || password.trim().length < 4) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال كلمة مرور لا تقل عن 4 أحرف أو أرقام.',
    };
  }

  const now = new Date().toISOString();
  const isFirstSetup = !current.phone || !current.password;
  const next: AppAuthState = {
    ...current,
    phone,
    password,
    lifetimeActivated: true,
    registeredAt: current.registeredAt ?? now,
    activatedAt: now,
  };
  saveAppAuthState(next);
  return { ok: true, state: next, isFirstSetup };
}

export function buildActivationWhatsAppMessage(
  state: AppAuthState,
  businessName?: string,
): string {
  const appTitle = businessName?.trim() || 'دفتر الديون الذكي';
  const statusLine = state.lifetimeActivated ? 'مفعّلة مدى الحياة ✅' : 'بانتظار التفعيل';
  return [
    `🔐 *معلومات تفعيل ${appTitle}*`,
    '━━━━━━━━━━━━━━━━━━━',
    `📱 رقم الهاتف: ${state.phone || '-'}`,
    `🔑 كلمة المرور: ${state.password || '-'}`,
    `👑 كود التفعيل (مدى الحياة): ${state.lifetimeCode}`,
    `📌 الحالة: ${statusLine}`,
    '━━━━━━━━━━━━━━━━━━━',
    'يرجى الاحتفاظ بهذه المعلومات في مكان آمن لتسجيل الدخول في أي وقت.',
  ].join('\n');
}

export function buildActivationWhatsAppHref(phone: string, message: string): string | null {
  let digits = phone.replace(/[^\d]/g, '');
  if (digits.length < 8) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('07')) {
    // Convert local Iraqi mobile format (07xxxxxxxxx) to international (9647xxxxxxxxx)
    digits = `964${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

