export type AppSessionRole = 'merchant' | 'developer';

export interface MerchantAccount {
  id: string;
  name: string;
  phone: string;
  password: string;
  mastercardNumber: string;
  activationCode: string;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export type WhatsAppChannelKind = 'whatsapp' | 'whatsapp_business' | 'whatsapp_web';

export interface WhatsAppChannel {
  id: string;
  label: string;
  kind: WhatsAppChannelKind;
  senderPhone: string;
  packageName: string;
  enabled: boolean;
  isDefault?: boolean;
}

export interface AppAuthState {
  phone: string;
  password: string;
  mastercardNumber: string;
  rememberedPhone: string;
  rememberedPassword: string;
  loggedIn: boolean;
  sessionRole: AppSessionRole;
  activeMerchantId: string | null;
  merchants: MerchantAccount[];
  whatsappChannels: WhatsAppChannel[];
  apkDownloadUrl: string;
  lifetimeActivated: boolean;
  lifetimeCode: string;
  registeredAt: string | null;
  lastLoginAt: string | null;
  activatedAt: string | null;
}

const APP_AUTH_STORAGE_KEY = 'smart_debt_auth_v1';
export const DEVELOPER_BRAND_NAME = 'المطور للبرمجيات';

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

export function sanitizeMastercardNumber(raw: string): string {
  return raw.replace(/[^\d]/g, '').slice(0, 10);
}

function generateMerchantId(): string {
  return `mch_${randomSegment(8)}`;
}

function sanitizeMerchants(raw: unknown): MerchantAccount[] {
  if (!Array.isArray(raw)) return [];
  const list: MerchantAccount[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MerchantAccount>;
    const phone = typeof obj.phone === 'string' ? obj.phone.trim() : '';
    const password = typeof obj.password === 'string' ? obj.password : '';
    if (!phone || !password) continue;
    list.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateMerchantId(),
      name: typeof obj.name === 'string' ? obj.name.trim() : '',
      phone,
      password,
      mastercardNumber:
        typeof obj.mastercardNumber === 'string'
          ? sanitizeMastercardNumber(obj.mastercardNumber)
          : '',
      activationCode:
        typeof obj.activationCode === 'string' && obj.activationCode.trim()
          ? obj.activationCode.trim()
          : generateLifetimeCode(),
      active: typeof obj.active === 'boolean' ? obj.active : true,
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt.trim()
          ? obj.createdAt
          : new Date().toISOString(),
      lastLoginAt: typeof obj.lastLoginAt === 'string' ? obj.lastLoginAt : null,
    });
  }
  return list;
}

function generateChannelId(): string {
  return `wa_${randomSegment(6)}`;
}

export function getDefaultPackageForKind(kind: WhatsAppChannelKind): string {
  if (kind === 'whatsapp_business') return 'com.whatsapp.w4b';
  if (kind === 'whatsapp') return 'com.whatsapp';
  return '';
}

export function createDefaultWhatsAppChannels(): WhatsAppChannel[] {
  return [
    {
      id: 'wa_personal',
      label: 'واتساب',
      kind: 'whatsapp',
      senderPhone: '',
      packageName: 'com.whatsapp',
      enabled: true,
      isDefault: true,
    },
    {
      id: 'wa_business',
      label: 'واتساب الأعمال',
      kind: 'whatsapp_business',
      senderPhone: '',
      packageName: 'com.whatsapp.w4b',
      enabled: true,
      isDefault: true,
    },
  ];
}

function sanitizeWhatsAppChannels(raw: unknown): WhatsAppChannel[] {
  if (!Array.isArray(raw)) return createDefaultWhatsAppChannels();
  const list: WhatsAppChannel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<WhatsAppChannel>;
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!label) continue;
    const kind: WhatsAppChannelKind =
      obj.kind === 'whatsapp_business'
        ? 'whatsapp_business'
        : obj.kind === 'whatsapp_web'
          ? 'whatsapp_web'
          : 'whatsapp';
    const rawPackage = typeof obj.packageName === 'string' ? obj.packageName.trim() : '';
    list.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateChannelId(),
      label,
      kind,
      senderPhone: typeof obj.senderPhone === 'string' ? obj.senderPhone.trim() : '',
      packageName: rawPackage || getDefaultPackageForKind(kind),
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      isDefault: Boolean(obj.isDefault),
    });
  }
  return list.length > 0 ? list : createDefaultWhatsAppChannels();
}

function createDefaultAuthState(): AppAuthState {
  return {
    phone: '',
    password: '',
    mastercardNumber: '',
    rememberedPhone: '',
    rememberedPassword: '',
    loggedIn: false,
    sessionRole: 'merchant',
    activeMerchantId: null,
    merchants: [],
    whatsappChannels: createDefaultWhatsAppChannels(),
    apkDownloadUrl: '',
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
    const merchants = sanitizeMerchants(parsed.merchants);
    const rawActiveMerchantId =
      typeof parsed.activeMerchantId === 'string' ? parsed.activeMerchantId.trim() : null;
    const validActiveMerchant = rawActiveMerchantId
      ? merchants.find((m) => m.id === rawActiveMerchantId && m.active) ?? null
      : null;
    const phone = typeof parsed.phone === 'string' ? parsed.phone : '';
    const password = typeof parsed.password === 'string' ? parsed.password : '';
    const hasPrimary = Boolean(phone) && Boolean(password);
    const state: AppAuthState = {
      phone,
      password,
      mastercardNumber:
        typeof parsed.mastercardNumber === 'string'
          ? sanitizeMastercardNumber(parsed.mastercardNumber)
          : '',
      rememberedPhone: typeof parsed.rememberedPhone === 'string' ? parsed.rememberedPhone : '',
      rememberedPassword:
        typeof parsed.rememberedPassword === 'string' ? parsed.rememberedPassword : '',
      loggedIn: Boolean(parsed.loggedIn) && (hasPrimary || Boolean(validActiveMerchant)),
      sessionRole: parsed.sessionRole === 'developer' ? 'developer' : 'merchant',
      activeMerchantId: validActiveMerchant ? validActiveMerchant.id : null,
      merchants,
      whatsappChannels: sanitizeWhatsAppChannels(parsed.whatsappChannels),
      apkDownloadUrl:
        typeof parsed.apkDownloadUrl === 'string' ? sanitizeApkUrl(parsed.apkDownloadUrl) : '',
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
  const normalizedInputPhone = normalizePhone(phone);

  // Check activated merchant accounts first
  const matchedMerchant = current.merchants.find(
    (m) => normalizePhone(m.phone) === normalizedInputPhone,
  );
  if (matchedMerchant) {
    if (!matchedMerchant.active) {
      return {
        ok: false,
        state: current,
        error: `هذا الحساب موقوف مؤقتاً. يرجى التواصل مع ${DEVELOPER_BRAND_NAME} لإعادة التفعيل.`,
      };
    }
    if (password !== matchedMerchant.password) {
      return {
        ok: false,
        state: current,
        error: 'كلمة المرور غير صحيحة لهذا الحساب. يرجى المحاولة مرة أخرى.',
      };
    }
    const nextMerchants = current.merchants.map((m) =>
      m.id === matchedMerchant.id ? { ...m, lastLoginAt: now } : m,
    );
    const next: AppAuthState = {
      ...current,
      merchants: nextMerchants,
      rememberedPhone: phone,
      rememberedPassword: password,
      loggedIn: true,
      sessionRole: 'merchant',
      activeMerchantId: matchedMerchant.id,
      lastLoginAt: now,
    };
    saveAppAuthState(next);
    return { ok: true, state: next, isFirstSetup: false };
  }

  // First-time registration: only when neither primary credentials nor merchant accounts exist
  if (!current.phone || !current.password) {
    if (current.merchants.length > 0) {
      return {
        ok: false,
        state: current,
        error: `رقم الهاتف أو كلمة المرور غير صحيحة. تأكد من بيانات الحساب المفعّل من ${DEVELOPER_BRAND_NAME}.`,
      };
    }
    const createdMerchant: MerchantAccount = {
      id: generateMerchantId(),
      name: '',
      phone,
      password,
      mastercardNumber: current.mastercardNumber || '',
      activationCode: current.lifetimeCode || generateLifetimeCode(),
      active: true,
      createdAt: now,
      lastLoginAt: now,
    };
    const next: AppAuthState = {
      ...current,
      phone,
      password,
      rememberedPhone: phone,
      rememberedPassword: password,
      merchants: [createdMerchant],
      loggedIn: true,
      sessionRole: 'merchant',
      activeMerchantId: createdMerchant.id,
      registeredAt: now,
      lastLoginAt: now,
    };
    saveAppAuthState(next);
    return { ok: true, state: next, isFirstSetup: true };
  }

  const matchesPhone = normalizedInputPhone === normalizePhone(current.phone);
  const matchesPassword = password === current.password;

  if (!matchesPhone || !matchesPassword) {
    return {
      ok: false,
      state: current,
      error: `رقم الهاتف أو كلمة المرور غير صحيحة. يمكنك التحقق عبر زر ${DEVELOPER_BRAND_NAME} أسفل الشاشة.`,
    };
  }

  const next: AppAuthState = {
    ...current,
    rememberedPhone: phone,
    rememberedPassword: password,
    loggedIn: true,
    sessionRole: 'merchant',
    activeMerchantId: null,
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
    sessionRole: 'developer',
    activeMerchantId: null,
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
      error: `كود التفعيل غير مطابق. يمكنك نسخ الكود الصحيح من نافذة ${DEVELOPER_BRAND_NAME}.`,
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
    sessionRole: 'merchant',
    activeMerchantId: null,
  };
  saveAppAuthState(next);
  return next;
}

export interface MerchantActionResult {
  ok: boolean;
  state: AppAuthState;
  merchant?: MerchantAccount;
  isUpdate?: boolean;
  error?: string;
}

export function activateMerchantAccount(
  current: AppAuthState,
  rawName: string,
  rawPhone: string,
  rawPassword: string,
  rawMastercard?: string,
): MerchantActionResult {
  const name = rawName.trim();
  const phone = rawPhone.trim();
  const normalized = normalizePhone(phone);
  const password = rawPassword;
  const mastercardNumber = sanitizeMastercardNumber(rawMastercard ?? '');

  if (!normalized || normalized.length < 6) {
    return { ok: false, state: current, error: 'يرجى إدخال رقم هاتف صحيح للتاجر.' };
  }
  if (!password || password.trim().length < 4) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال كلمة مرور لا تقل عن 4 أحرف أو أرقام.',
    };
  }
  if (mastercardNumber.length !== 10) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال رقم الماستر كارد المكون من 10 أرقام بالضبط.',
    };
  }

  const now = new Date().toISOString();
  const existing = current.merchants.find((m) => normalizePhone(m.phone) === normalized);

  if (existing) {
    const updated: MerchantAccount = {
      ...existing,
      name: name || existing.name,
      phone,
      password,
      mastercardNumber,
      active: true,
    };
    const matchesRemembered =
      Boolean(current.rememberedPhone) &&
      normalizePhone(current.rememberedPhone) === normalized;
    const next: AppAuthState = {
      ...current,
      rememberedPhone: matchesRemembered ? phone : current.rememberedPhone,
      rememberedPassword: matchesRemembered ? password : current.rememberedPassword,
      merchants: current.merchants.map((m) => (m.id === existing.id ? updated : m)),
    };
    saveAppAuthState(next);
    return { ok: true, state: next, merchant: updated, isUpdate: true };
  }

  const created: MerchantAccount = {
    id: generateMerchantId(),
    name,
    phone,
    password,
    mastercardNumber,
    activationCode: generateLifetimeCode(),
    active: true,
    createdAt: now,
    lastLoginAt: null,
  };
  const next: AppAuthState = {
    ...current,
    merchants: [created, ...current.merchants],
  };
  saveAppAuthState(next);
  return { ok: true, state: next, merchant: created, isUpdate: false };
}

export function toggleMerchantAccountActive(current: AppAuthState, id: string): AppAuthState {
  const nextMerchants = current.merchants.map((m) =>
    m.id === id ? { ...m, active: !m.active } : m,
  );
  const toggled = nextMerchants.find((m) => m.id === id);
  const shouldClearActive = current.activeMerchantId === id && toggled && !toggled.active;
  const next: AppAuthState = {
    ...current,
    merchants: nextMerchants,
    activeMerchantId: shouldClearActive ? null : current.activeMerchantId,
  };
  saveAppAuthState(next);
  return next;
}

export function deleteMerchantAccount(current: AppAuthState, id: string): AppAuthState {
  const target = current.merchants.find((m) => m.id === id);
  const clearRemembered =
    Boolean(target) &&
    Boolean(current.rememberedPhone) &&
    normalizePhone(current.rememberedPhone) === normalizePhone(target!.phone);
  const next: AppAuthState = {
    ...current,
    rememberedPhone: clearRemembered ? '' : current.rememberedPhone,
    rememberedPassword: clearRemembered ? '' : current.rememberedPassword,
    merchants: current.merchants.filter((m) => m.id !== id),
    activeMerchantId: current.activeMerchantId === id ? null : current.activeMerchantId,
  };
  saveAppAuthState(next);
  return next;
}

export function regenerateMerchantCode(current: AppAuthState, id: string): AppAuthState {
  const next: AppAuthState = {
    ...current,
    merchants: current.merchants.map((m) =>
      m.id === id ? { ...m, activationCode: generateLifetimeCode() } : m,
    ),
  };
  saveAppAuthState(next);
  return next;
}

export function buildMerchantWhatsAppMessage(
  merchant: MerchantAccount,
  businessName?: string,
): string {
  const appTitle = businessName?.trim() || 'دفتر الديون الذكي';
  const statusLine = merchant.active ? 'مفعّل مدى الحياة ✅' : 'موقوف مؤقتاً ⏸';
  const lines = [
    `🔐 *بيانات تفعيل حساب التاجر — ${appTitle}*`,
    '━━━━━━━━━━━━━━━━━━━',
  ];
  if (merchant.name) {
    lines.push(`👤 اسم التاجر: ${merchant.name}`);
  }
  lines.push(
    `📱 رقم الهاتف: ${merchant.phone}`,
    `🔑 كلمة المرور: ${merchant.password}`,
  );
  if (merchant.mastercardNumber) {
    lines.push(`💳 رقم الماستر كارد: ${merchant.mastercardNumber}`);
  }
  lines.push(
    `👑 كود التفعيل: ${merchant.activationCode}`,
    `📌 الحالة: ${statusLine}`,
    '━━━━━━━━━━━━━━━━━━━',
    'يمكنك الآن تسجيل الدخول مباشرة عبر رقم الهاتف وكلمة المرور أعلاه.',
    `— ${DEVELOPER_BRAND_NAME}`,
  );
  return lines.join('\n');
}

export function activateLifetimeWithCredentials(
  current: AppAuthState,
  rawPhone: string,
  rawPassword: string,
  rawMastercard?: string,
): AuthActionResult {
  const phone = rawPhone.trim();
  const password = rawPassword;
  const mastercardInput = rawMastercard !== undefined ? sanitizeMastercardNumber(rawMastercard) : null;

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
  if (mastercardInput !== null && mastercardInput.length > 0 && mastercardInput.length !== 10) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال رقم الماستر كارد المكون من 10 أرقام بالضبط.',
    };
  }

  const now = new Date().toISOString();
  const next: AppAuthState = {
    ...current,
    phone,
    password,
    mastercardNumber: mastercardInput !== null ? mastercardInput : current.mastercardNumber,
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
  rawMastercard?: string,
): AuthActionResult {
  const phone = rawPhone.trim();
  const password = rawPassword;
  const mastercardInput = rawMastercard !== undefined ? sanitizeMastercardNumber(rawMastercard) : null;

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
  if (mastercardInput !== null && mastercardInput.length > 0 && mastercardInput.length !== 10) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال رقم الماستر كارد المكون من 10 أرقام بالضبط.',
    };
  }

  const now = new Date().toISOString();
  const isFirstSetup = !current.phone || !current.password;
  const next: AppAuthState = {
    ...current,
    phone,
    password,
    mastercardNumber: mastercardInput !== null ? mastercardInput : current.mastercardNumber,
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
  const lines = [
    `🔐 *معلومات تفعيل ${appTitle}*`,
    '━━━━━━━━━━━━━━━━━━━',
    `📱 رقم الهاتف: ${state.phone || '-'}`,
    `🔑 كلمة المرور: ${state.password || '-'}`,
  ];
  if (state.mastercardNumber) {
    lines.push(`💳 رقم الماستر كارد: ${state.mastercardNumber}`);
  }
  lines.push(
    `👑 كود التفعيل (مدى الحياة): ${state.lifetimeCode}`,
    `📌 الحالة: ${statusLine}`,
    '━━━━━━━━━━━━━━━━━━━',
    'يرجى الاحتفاظ بهذه المعلومات في مكان آمن لتسجيل الدخول في أي وقت.',
    `— ${DEVELOPER_BRAND_NAME}`,
  );
  return lines.join('\n');
}

export function addWhatsAppChannel(
  current: AppAuthState,
  input: {
    label: string;
    kind: WhatsAppChannelKind;
    senderPhone?: string;
    packageName?: string;
  },
): { ok: boolean; state: AppAuthState; error?: string } {
  const label = input.label.trim();
  if (!label) {
    return { ok: false, state: current, error: 'يرجى إدخال اسم حساب الواتساب (مثال: واتساب الأعمال 2).' };
  }
  const pkgInput = (input.packageName ?? '').trim();
  if (pkgInput && !/^[a-zA-Z0-9._]+$/.test(pkgInput)) {
    return {
      ok: false,
      state: current,
      error: 'اسم حزمة التطبيق غير صالح. مثال صحيح: com.whatsapp.w4b',
    };
  }
  const created: WhatsAppChannel = {
    id: generateChannelId(),
    label,
    kind: input.kind,
    senderPhone: (input.senderPhone ?? '').trim(),
    packageName: pkgInput || getDefaultPackageForKind(input.kind),
    enabled: true,
    isDefault: false,
  };
  const next: AppAuthState = {
    ...current,
    whatsappChannels: [...current.whatsappChannels, created],
  };
  saveAppAuthState(next);
  return { ok: true, state: next };
}

export function toggleWhatsAppChannel(current: AppAuthState, id: string): AppAuthState {
  const next: AppAuthState = {
    ...current,
    whatsappChannels: current.whatsappChannels.map((c) =>
      c.id === id ? { ...c, enabled: !c.enabled } : c,
    ),
  };
  saveAppAuthState(next);
  return next;
}

export function deleteWhatsAppChannel(current: AppAuthState, id: string): AppAuthState {
  const target = current.whatsappChannels.find((c) => c.id === id);
  if (!target || target.isDefault) return current;
  const next: AppAuthState = {
    ...current,
    whatsappChannels: current.whatsappChannels.filter((c) => c.id !== id),
  };
  saveAppAuthState(next);
  return next;
}

function normalizeWhatsAppDigits(phone: string): string | null {
  let digits = phone.replace(/[^\d]/g, '');
  if (digits.length < 8) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('07')) {
    // Convert local Iraqi mobile format (07xxxxxxxxx) to international (9647xxxxxxxxx)
    digits = `964${digits.slice(1)}`;
  }
  return digits;
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function buildActivationWhatsAppHref(phone: string, message: string): string | null {
  const digits = normalizeWhatsAppDigits(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildActivationWhatsAppLink(
  phone: string,
  message: string,
  channel?: WhatsAppChannel,
): { href: string; externalTab: boolean } | null {
  const digits = normalizeWhatsAppDigits(phone);
  if (!digits) return null;

  const finalMessage = channel?.senderPhone?.trim()
    ? `${message}\n📞 للتواصل / الدعم: ${channel.senderPhone.trim()}`
    : message;
  const encoded = encodeURIComponent(finalMessage);
  const webFallback = `https://wa.me/${digits}?text=${encoded}`;

  if (!channel) {
    return { href: webFallback, externalTab: true };
  }

  if (channel.kind === 'whatsapp_web') {
    return {
      href: `https://web.whatsapp.com/send?phone=${digits}&text=${encoded}`,
      externalTab: true,
    };
  }

  const pkg = channel.packageName.trim() || getDefaultPackageForKind(channel.kind);
  if (isAndroidDevice() && pkg) {
    return {
      href: `intent://send?phone=${digits}&text=${encoded}#Intent;scheme=whatsapp;package=${pkg};S.browser_fallback_url=${encodeURIComponent(webFallback)};end;`,
      externalTab: false,
    };
  }

  if (channel.kind === 'whatsapp_business') {
    return {
      href: `https://api.whatsapp.com/send?phone=${digits}&text=${encoded}`,
      externalTab: true,
    };
  }

  return { href: webFallback, externalTab: true };
}

export function sanitizeApkUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function updateApkDownloadUrl(
  current: AppAuthState,
  rawUrl: string,
): { ok: boolean; state: AppAuthState; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    const next: AppAuthState = { ...current, apkDownloadUrl: '' };
    saveAppAuthState(next);
    return { ok: true, state: next };
  }
  const safe = sanitizeApkUrl(trimmed);
  if (!safe) {
    return {
      ok: false,
      state: current,
      error: 'يرجى إدخال رابط صحيح يبدأ بـ https:// أو http://',
    };
  }
  const next: AppAuthState = { ...current, apkDownloadUrl: safe };
  saveAppAuthState(next);
  return { ok: true, state: next };
}

