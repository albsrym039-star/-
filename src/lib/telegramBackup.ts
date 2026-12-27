import { Capacitor } from '@capacitor/core';
import type { LedgerDatabase } from '../types';
import { computeLedgerChecksum } from './embeddedVault';
import { toAsciiDigits } from './firebase';
import { formatDateTimeArabic, todayISO } from './format';
import {
  buildFullJsonBackupBlob,
  generateLedgerBackupPdf,
  parseBackupFile,
  PDF_BACKUP_MIME,
} from './pdfBackup';
import { normalizeStorageScope } from './storage';

const TELEGRAM_API_ORIGIN = 'https://api.telegram.org';
const STORAGE_KEY_PREFIX = 'smart_debt_telegram_backup_v1__';
const CONFIG_EVENT_NAME = 'smart-debt-telegram-config-changed';
const REQUEST_TIMEOUT_MS = 22000;
const TOKEN_REGEX = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;
const CHAT_ID_REGEX = /^-?\d{5,20}$|^@[A-Za-z][A-Za-z0-9_]{4,31}$/;
const CHECKSUM_TAG_REGEX = /\[CHK:([A-F0-9]{8})\]/i;

export type TelegramBackupInterval = 30 | 60 | 360 | 1440;

export interface TelegramBackupConfig {
  botToken: string;
  chatId: string;
  botUsername?: string;
  /** Real-time debounced cloud sync (uploads & pins on Telegram after every change) */
  cloudSyncEnabled: boolean;
  /** Automatically check Telegram pinned cloud snapshot on app startup */
  autoRestoreOnStart: boolean;
  /** Periodic fallback auto-backup */
  autoBackupEnabled: boolean;
  autoBackupIntervalMinutes: TelegramBackupInterval;
  lastBackupAt?: string | null;
  lastBackupFileId?: string | null;
  lastBackupFileName?: string | null;
  lastBackupFormat?: 'json' | 'pdf' | null;
  lastBackupStatus?: 'success' | 'error' | null;
  lastBackupError?: string | null;
  lastSyncedChecksum?: string | null;
  lastPinnedMessageId?: number | null;
  syncCount?: number;
  /** Optional phone verification for Telegram Cloud Sync */
  phoneNumber?: string | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
}

export interface TelegramDiscoveredChat {
  id: string;
  title: string;
  type: 'private' | 'group' | 'supergroup' | 'channel' | 'other';
}

export interface TelegramUploadResult {
  fileId: string | null;
  fileName: string;
  sentAt: string;
  messageId: number | null;
  checksum: string;
  pinned: boolean;
}

export interface TelegramRestoreResult {
  database: LedgerDatabase;
  fileName: string;
  sentAt: string | null;
  checksum: string;
  source: 'pinned' | 'updates' | 'saved_id';
}

function getStorageKey(scopeKey?: string | null): string {
  return `${STORAGE_KEY_PREFIX}${normalizeStorageScope(scopeKey)}`;
}

function emitConfigChanged(scopeKey?: string | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(CONFIG_EVENT_NAME, {
      detail: { scope: normalizeStorageScope(scopeKey) },
    }),
  );
}

export function subscribeToTelegramConfigChanges(
  onChange: () => void,
  scopeKey?: string | null,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const targetScope = normalizeStorageScope(scopeKey);
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{ scope?: string }>;
    if (!custom.detail?.scope || custom.detail.scope === targetScope) {
      onChange();
    }
  };
  window.addEventListener(CONFIG_EVENT_NAME, handler);
  return () => window.removeEventListener(CONFIG_EVENT_NAME, handler);
}

function sanitizeErrorMessage(raw: string, token?: string): string {
  const safe = token ? raw.split(token).join('[***]') : raw;
  return safe.slice(0, 220);
}

export function isValidTelegramBotToken(token: string): boolean {
  return TOKEN_REGEX.test(token.trim());
}

export function isValidTelegramChatId(chatId: string): boolean {
  return CHAT_ID_REGEX.test(chatId.trim());
}

export function suggestTelegramBotIdentity(
  businessName: string,
  scopeKey?: string | null,
): { displayName: string; username: string } {
  const cleanName = (businessName || 'دفتر الديون الذكي').trim().slice(0, 40);
  const displayName = cleanName.includes('دفتر')
    ? `${cleanName} - سحابة`
    : `دفتر ديون ${cleanName}`;
  const scopeHash = normalizeStorageScope(scopeKey)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(-5);
  const suffix = scopeHash.length >= 3 ? scopeHash : String(Math.floor(1000 + Math.random() * 8999));
  const username = `debtledger_${suffix}_bot`;
  return { displayName, username };
}

export function encodeTelegramPairingCode(config: Pick<TelegramBackupConfig, 'botToken' | 'chatId'>): string {
  return `TGPAIR:${config.botToken.trim()}|${config.chatId.trim()}`;
}

export function parseTelegramPairingCode(
  raw: string,
): { botToken: string; chatId: string } | null {
  const cleaned = raw.trim();
  const payload = cleaned.startsWith('TGPAIR:') ? cleaned.slice(7) : cleaned;
  const sep = payload.indexOf('|');
  if (sep === -1) return null;
  const botToken = payload.slice(0, sep).trim();
  const chatId = payload.slice(sep + 1).trim();
  if (!isValidTelegramBotToken(botToken) || !isValidTelegramChatId(chatId)) return null;
  return { botToken, chatId };
}

export function loadTelegramBackupConfig(scopeKey?: string | null): TelegramBackupConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(scopeKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TelegramBackupConfig>;
    if (!parsed || typeof parsed.botToken !== 'string' || typeof parsed.chatId !== 'string') {
      return null;
    }
    const validIntervals: TelegramBackupInterval[] = [30, 60, 360, 1440];
    const interval = validIntervals.includes(parsed.autoBackupIntervalMinutes as TelegramBackupInterval)
      ? (parsed.autoBackupIntervalMinutes as TelegramBackupInterval)
      : 60;
    return {
      botToken: parsed.botToken.trim(),
      chatId: parsed.chatId.trim(),
      botUsername: typeof parsed.botUsername === 'string' ? parsed.botUsername.trim() : undefined,
      cloudSyncEnabled:
        typeof parsed.cloudSyncEnabled === 'boolean' ? parsed.cloudSyncEnabled : false,
      autoRestoreOnStart:
        typeof parsed.autoRestoreOnStart === 'boolean' ? parsed.autoRestoreOnStart : false,
      autoBackupEnabled: Boolean(parsed.autoBackupEnabled),
      autoBackupIntervalMinutes: interval,
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
      lastBackupFileId:
        typeof parsed.lastBackupFileId === 'string' ? parsed.lastBackupFileId : null,
      lastBackupFileName:
        typeof parsed.lastBackupFileName === 'string' ? parsed.lastBackupFileName : null,
      lastBackupFormat:
        parsed.lastBackupFormat === 'pdf' || parsed.lastBackupFormat === 'json'
          ? parsed.lastBackupFormat
          : null,
      lastBackupStatus:
        parsed.lastBackupStatus === 'success' || parsed.lastBackupStatus === 'error'
          ? parsed.lastBackupStatus
          : null,
      lastBackupError:
        typeof parsed.lastBackupError === 'string' ? parsed.lastBackupError : null,
      lastSyncedChecksum:
        typeof parsed.lastSyncedChecksum === 'string' ? parsed.lastSyncedChecksum : null,
      lastPinnedMessageId:
        typeof parsed.lastPinnedMessageId === 'number' ? parsed.lastPinnedMessageId : null,
      syncCount: typeof parsed.syncCount === 'number' && parsed.syncCount >= 0 ? parsed.syncCount : 0,
      phoneNumber: typeof parsed.phoneNumber === 'string' ? parsed.phoneNumber : null,
      phoneVerified: Boolean(parsed.phoneVerified),
      phoneVerifiedAt: typeof parsed.phoneVerifiedAt === 'string' ? parsed.phoneVerifiedAt : null,
    };
  } catch {
    return null;
  }
}

export function saveTelegramBackupConfig(
  config: TelegramBackupConfig,
  scopeKey?: string | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(scopeKey), JSON.stringify(config));
    emitConfigChanged(scopeKey);
  } catch {
    // ignore storage quota errors
  }
}

export function clearTelegramBackupConfig(scopeKey?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getStorageKey(scopeKey));
    emitConfigChanged(scopeKey);
  } catch {
    // ignore
  }
}

function translateTelegramError(status: number, description?: string, token?: string): string {
  const lower = (description ?? '').toLowerCase();
  if (status === 401 || lower.includes('unauthorized')) {
    return 'رمز البوت (Bot Token) غير صحيح. تأكد من نسخه كاملاً من @BotFather.';
  }
  if (lower.includes('chat not found')) {
    return 'لم يتم العثور على المحادثة (Chat ID). افتح البوت في تليجرام واضغط «ابدأ / Start» أولاً.';
  }
  if (lower.includes('bot was blocked')) {
    return 'تم حظر البوت من حسابك في تليجرام. ألغِ الحظر ثم أعد المحاولة.';
  }
  if (lower.includes('not enough rights') || lower.includes('have no rights')) {
    return 'البوت لا يملك صلاحية إرسال الملفات في هذه القناة أو المجموعة.';
  }
  if (lower.includes('file is too big')) {
    return 'حجم ملف النسخة الاحتياطية يتجاوز الحد المسموح عبر بوت تليجرام (50 ميجابايت).';
  }
  if (status === 429 || lower.includes('too many requests')) {
    return 'تم إرسال طلبات كثيرة إلى تليجرام، يرجى الانتظار دقيقة ثم المحاولة.';
  }
  if (description) {
    return `خطأ من تليجرام: ${sanitizeErrorMessage(description, token)}`;
  }
  return 'تعذر الاتصال بخدمة تليجرام حالياً. تحقق من اتصال الإنترنت.';
}

async function fetchTelegramApi<T>(
  botToken: string,
  method: string,
  init?: RequestInit,
): Promise<T> {
  const cleanToken = botToken.trim();
  if (!isValidTelegramBotToken(cleanToken)) {
    throw new Error('صيغة رمز البوت (Bot Token) غير صحيحة.');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = `${TELEGRAM_API_ORIGIN}/bot${cleanToken}/${method}`;
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const json = (await response.json().catch(() => null)) as
      | { ok?: boolean; result?: T; description?: string }
      | null;
    if (!response.ok || !json || !json.ok) {
      throw new Error(translateTelegramError(response.status, json?.description, cleanToken));
    }
    return json.result as T;
  } catch (err) {
    if (err instanceof Error) {
      if (err.name === 'AbortError') {
        throw new Error('انتهت مهلة الاتصال بتليجرام. تحقق من اتصال الإنترنت وأعد المحاولة.');
      }
      if (
        err.message.startsWith('صيغة') ||
        err.message.startsWith('رمز') ||
        err.message.startsWith('لم يتم') ||
        err.message.startsWith('تم ') ||
        err.message.startsWith('البوت') ||
        err.message.startsWith('حجم') ||
        err.message.startsWith('خطأ') ||
        err.message.startsWith('تعذر')
      ) {
        throw err;
      }
      throw new Error('تعذر الاتصال بتليجرام حالياً. تأكد من الإنترنت أو صلاحيات الشبكة.');
    }
    throw new Error('تعذر الاتصال بتليجرام حالياً.');
  } finally {
    window.clearTimeout(timer);
  }
}

export async function verifyTelegramBot(
  botToken: string,
): Promise<{ username: string; firstName: string }> {
  const result = await fetchTelegramApi<{ username?: string; first_name?: string }>(
    botToken,
    'getMe',
  );
  return {
    username: result.username ?? '',
    firstName: result.first_name ?? 'Telegram Bot',
  };
}

interface TelegramDocument {
  file_id: string;
  file_name?: string;
  mime_type?: string;
}

interface TelegramMessage {
  message_id?: number;
  date?: number;
  caption?: string;
  chat?: {
    id: number;
    type?: string;
    title?: string;
    username?: string;
    first_name?: string;
    last_name?: string;
  };
  document?: TelegramDocument;
  contact?: {
    phone_number?: string;
    first_name?: string;
    user_id?: number;
  };
}

interface TelegramUpdateItem {
  message?: TelegramMessage;
  channel_post?: TelegramMessage;
  my_chat_member?: {
    chat?: {
      id: number;
      type?: string;
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
  };
}

export async function discoverTelegramChats(botToken: string): Promise<TelegramDiscoveredChat[]> {
  const updates = await fetchTelegramApi<TelegramUpdateItem[]>(
    botToken,
    'getUpdates?limit=50',
  );
  const byId = new Map<string, TelegramDiscoveredChat>();

  for (const item of updates) {
    const chat = item.message?.chat ?? item.channel_post?.chat ?? item.my_chat_member?.chat;
    if (!chat || typeof chat.id !== 'number') continue;
    const id = String(chat.id);
    if (byId.has(id)) continue;
    const nameParts = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
    const title =
      chat.title || nameParts || (chat.username ? `@${chat.username}` : `محادثة ${id}`);
    const type: TelegramDiscoveredChat['type'] =
      chat.type === 'private' ||
      chat.type === 'group' ||
      chat.type === 'supergroup' ||
      chat.type === 'channel'
        ? chat.type
        : 'other';
    byId.set(id, { id, title, type });
  }

  return Array.from(byId.values());
}

export async function sendTelegramTestMessage(
  botToken: string,
  chatId: string,
  businessName: string,
): Promise<void> {
  const cleanChatId = chatId.trim();
  if (!isValidTelegramChatId(cleanChatId)) {
    throw new Error('صيغة معرّف المحادثة (Chat ID) غير صحيحة.');
  }
  const text = [
    '✅ تم تفعيل المزامنة السحابية على تليجرام بنجاح',
    `النشاط: ${businessName || 'دفتر الديون الذكي'}`,
    `الوقت: ${formatDateTimeArabic(new Date().toISOString())}`,
    'سيتم تثبيت أحدث نسخة احتياطية هنا تلقائياً لتتمكن من استعادتها على أي جهاز وفي أي وقت.',
  ].join('\n');

  await fetchTelegramApi(botToken, 'sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: cleanChatId,
      text,
    }),
  });
}

export function normalizeTelegramPhone(phone: string): string {
  const digits = toAsciiDigits(phone).replace(/[^\d]/g, '');
  return digits;
}

export function isValidTelegramPhone(phone: string): boolean {
  const digits = normalizeTelegramPhone(phone);
  return digits.length >= 8 && digits.length <= 15;
}

function phonesMatch(a: string, b: string): boolean {
  const da = normalizeTelegramPhone(a);
  const db = normalizeTelegramPhone(b);
  if (!da || !db) return false;
  if (da === db) return true;
  const tailLen = Math.min(9, da.length, db.length);
  return tailLen >= 8 && da.slice(-tailLen) === db.slice(-tailLen);
}

/**
 * Generates a cryptographically random 6-digit activation code.
 */
export function generateTelegramOtpCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const code = 100000 + (arr[0] % 900000);
  return String(code);
}

/**
 * Computes SHA-256 hex digest of `${salt}:${code}` so plaintext OTPs are never stored.
 */
export async function hashTelegramOtpCode(code: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${toAsciiDigits(code).trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function discoverTelegramChatByPhone(
  botToken: string,
  phoneNumber: string,
): Promise<string | null> {
  const updates = await fetchTelegramApi<TelegramUpdateItem[]>(
    botToken,
    'getUpdates?limit=50',
  );

  // 1) Prefer exact shared-contact match from Telegram
  for (let i = updates.length - 1; i >= 0; i -= 1) {
    const msg = updates[i].message;
    if (msg?.contact?.phone_number && msg.chat?.id !== undefined) {
      if (phonesMatch(msg.contact.phone_number, phoneNumber)) {
        return String(msg.chat.id);
      }
    }
  }

  // 2) Fallback: most recent private chat with the bot
  const privateIds = new Set<string>();
  let latestPrivate: string | null = null;
  for (let i = updates.length - 1; i >= 0; i -= 1) {
    const chat = updates[i].message?.chat;
    if (chat?.type === 'private' && typeof chat.id === 'number') {
      const id = String(chat.id);
      privateIds.add(id);
      if (!latestPrivate) latestPrivate = id;
    }
  }
  return privateIds.size === 1 ? latestPrivate : null;
}

/**
 * Sends a 6-digit activation code notification inside Telegram from Smart Debt Ledger.
 */
export async function sendTelegramActivationCode(
  botToken: string,
  chatId: string,
  code: string,
  phoneNumber: string,
  businessName: string,
): Promise<void> {
  const cleanChatId = chatId.trim();
  if (!isValidTelegramChatId(cleanChatId)) {
    throw new Error('صيغة معرّف المحادثة (Chat ID) غير صحيحة.');
  }
  const cleanCode = toAsciiDigits(code).replace(/[^\d]/g, '').slice(0, 6);
  const cleanPhone = toAsciiDigits(phoneNumber).trim();
  const text = [
    '🔔 تطبيق دفتر الديون الذكي',
    'إشعار تفعيل المزامنة السحابية عبر التليجرام',
    '',
    'كود التفعيل الخاص بك:',
    `🔐 ${cleanCode}`,
    '',
    `رقم الهاتف: ${cleanPhone}`,
    `النشاط: ${businessName || 'دفتر الديون الذكي'}`,
    `الوقت: ${formatDateTimeArabic(new Date().toISOString())}`,
    '',
    '⚠️ هذا الكود صالح لمدة 5 دقائق فقط — لا تشاركه مع أحد.',
  ].join('\n');

  await fetchTelegramApi(botToken, 'sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: cleanChatId,
      text,
    }),
  });
}

function buildBackupFilename(database: LedgerDatabase, format: 'json' | 'pdf'): string {
  const slug =
    (database.settings.businessName || 'ledger')
      .replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'ledger';
  const datePart = todayISO();
  return `debt-ledger-backup-${slug}-${datePart}.${format}`;
}

export async function uploadBackupToTelegram(
  config: Pick<TelegramBackupConfig, 'botToken' | 'chatId'>,
  database: LedgerDatabase,
  format: 'json' | 'pdf' = 'json',
  reason?: string,
  options?: { pinAsLatest?: boolean; silent?: boolean },
): Promise<TelegramUploadResult> {
  const cleanChatId = config.chatId.trim();
  if (!isValidTelegramChatId(cleanChatId)) {
    throw new Error('صيغة معرّف المحادثة (Chat ID) غير صحيحة.');
  }

  const fileName = buildBackupFilename(database, format);
  const blob =
    format === 'pdf'
      ? await generateLedgerBackupPdf(database)
      : buildFullJsonBackupBlob(database, fileName).blob;

  const checksum = computeLedgerChecksum(database);
  const sentAt = new Date().toISOString();
  const caption = [
    `☁️ مزامنة سحابية ${format === 'pdf' ? '(PDF)' : 'كاملة (JSON)'}`,
    `النشاط: ${database.settings.businessName || 'دفتر الديون الذكي'}`,
    `الحسابات: ${database.contacts.length} | العمليات: ${database.transactions.length}`,
    `التاريخ: ${formatDateTimeArabic(sentAt)}`,
    reason ? `النوع: ${reason}` : '',
    `[CHK:${checksum}]`,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1000);

  const formData = new FormData();
  formData.append('chat_id', cleanChatId);
  formData.append('caption', caption);
  formData.append('document', blob, fileName);
  if (options?.silent) {
    formData.append('disable_notification', 'true');
  }

  const result = await fetchTelegramApi<{
    message_id?: number;
    document?: { file_id?: string; file_name?: string };
  }>(config.botToken, 'sendDocument', {
    method: 'POST',
    body: formData,
  });

  const messageId = result.message_id ?? null;
  let pinned = false;

  // Pin the newest JSON cloud snapshot so any device can restore it permanently
  // even after Telegram's 24h getUpdates window expires.
  if (options?.pinAsLatest !== false && format === 'json' && messageId !== null) {
    try {
      await fetchTelegramApi(config.botToken, 'pinChatMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cleanChatId,
          message_id: messageId,
          disable_notification: true,
        }),
      });
      pinned = true;
    } catch {
      // Non-fatal: private bots always allow pinning; restricted channels might not.
    }
  }

  return {
    fileId: result.document?.file_id ?? null,
    fileName: result.document?.file_name ?? fileName,
    sentAt,
    messageId,
    checksum,
    pinned,
  };
}

async function downloadTelegramDocumentByFileId(
  botToken: string,
  fileId: string,
  fallbackFileName: string,
): Promise<File> {
  const info = await fetchTelegramApi<{ file_path?: string }>(
    botToken,
    `getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  if (!info.file_path) {
    throw new Error('تعذر تحديد مسار الملف داخل تليجرام.');
  }
  const cleanToken = botToken.trim();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${TELEGRAM_API_ORIGIN}/file/bot${cleanToken}/${info.file_path}`, {
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error('تعذر تحميل ملف النسخة الاحتياطية من تليجرام.');
    }
    const blob = await res.blob();
    const mime = fallbackFileName.toLowerCase().endsWith('.pdf')
      ? PDF_BACKUP_MIME
      : 'application/json';
    return new File([blob], fallbackFileName, { type: mime });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchPinnedCloudMeta(
  config: Pick<TelegramBackupConfig, 'botToken' | 'chatId'>,
): Promise<{
  fileId: string;
  fileName: string;
  sentAt: string | null;
  checksum: string | null;
  messageId: number | null;
} | null> {
  try {
    const chat = await fetchTelegramApi<{
      pinned_message?: TelegramMessage;
    }>(config.botToken, `getChat?chat_id=${encodeURIComponent(config.chatId.trim())}`);
    const pinned = chat?.pinned_message;
    if (!pinned?.document?.file_id) return null;
    const match = pinned.caption ? CHECKSUM_TAG_REGEX.exec(pinned.caption) : null;
    const sentAt = typeof pinned.date === 'number' ? new Date(pinned.date * 1000).toISOString() : null;
    return {
      fileId: pinned.document.file_id,
      fileName: pinned.document.file_name || 'cloud-backup.json',
      sentAt,
      checksum: match ? match[1].toUpperCase() : null,
      messageId: pinned.message_id ?? null,
    };
  } catch {
    return null;
  }
}

export async function fetchLatestBackupFromTelegram(
  config: TelegramBackupConfig,
): Promise<TelegramRestoreResult> {
  const candidates: Array<{
    fileId: string;
    fileName: string;
    sentAt: string | null;
    source: 'pinned' | 'updates' | 'saved_id';
  }> = [];

  // 1) Permanent live cloud pointer: pinned message in the account's Telegram chat
  const pinnedMeta = await fetchPinnedCloudMeta(config);
  if (pinnedMeta) {
    candidates.push({
      fileId: pinnedMeta.fileId,
      fileName: pinnedMeta.fileName,
      sentAt: pinnedMeta.sentAt,
      source: 'pinned',
    });
  }

  // 2) Recent updates fallback (finds newest document sent within last 24h)
  try {
    const updates = await fetchTelegramApi<TelegramUpdateItem[]>(
      config.botToken,
      'getUpdates?limit=30',
    );
    const docs: Array<{ fileId: string; fileName: string; sentAt: string | null; ts: number }> = [];
    for (const item of updates) {
      const msg = item.message ?? item.channel_post;
      if (!msg?.document?.file_id) continue;
      const matchesChat =
        String(msg.chat?.id ?? '') === config.chatId.trim() ||
        (msg.chat?.username
          ? `@${msg.chat.username}`.toLowerCase() === config.chatId.trim().toLowerCase()
          : false);
      if (!matchesChat) continue;
      const name = msg.document.file_name ?? '';
      const lower = name.toLowerCase();
      if (!lower.endsWith('.json') && !lower.endsWith('.pdf')) continue;
      const ts = typeof msg.date === 'number' ? msg.date * 1000 : 0;
      docs.push({
        fileId: msg.document.file_id,
        fileName: name || 'telegram-backup.json',
        sentAt: ts ? new Date(ts).toISOString() : null,
        ts,
      });
    }
    docs.sort((a, b) => b.ts - a.ts);
    for (const d of docs) {
      if (!candidates.some((c) => c.fileId === d.fileId)) {
        candidates.push({
          fileId: d.fileId,
          fileName: d.fileName,
          sentAt: d.sentAt,
          source: 'updates',
        });
      }
    }
  } catch {
    // Non-fatal fallback
  }

  // 3) Last uploaded file ID saved locally
  if (config.lastBackupFileId && !candidates.some((c) => c.fileId === config.lastBackupFileId)) {
    candidates.push({
      fileId: config.lastBackupFileId,
      fileName:
        config.lastBackupFileName ||
        `telegram-backup.${config.lastBackupFormat === 'pdf' ? 'pdf' : 'json'}`,
      sentAt: config.lastBackupAt ?? null,
      source: 'saved_id',
    });
  }

  if (candidates.length === 0) {
    throw new Error(
      'لم يتم العثور على أي نسخة سحابية محفوظة عبر هذا البوت بعد. اضغط «مزامنة سحابية الآن» أولاً.',
    );
  }

  for (const candidate of candidates.slice(0, 6)) {
    try {
      const file = await downloadTelegramDocumentByFileId(
        config.botToken,
        candidate.fileId,
        candidate.fileName,
      );
      const parsed = await parseBackupFile(file);
      if (parsed) {
        return {
          database: parsed,
          fileName: candidate.fileName,
          sentAt: candidate.sentAt,
          checksum: computeLedgerChecksum(parsed),
          source: candidate.source,
        };
      }
    } catch {
      // try next candidate
    }
  }

  throw new Error('لم يتم العثور على ملف نسخة احتياطية صالح من دفتر الديون الذكي في تليجرام.');
}

/**
 * One-tap quick share to Telegram (Saved Messages / any chat) without creating a bot.
 */
export async function shareBackupToTelegramQuick(
  database: LedgerDatabase,
  format: 'json' | 'pdf' = 'json',
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const fileName = buildBackupFilename(database, format);
  const blob =
    format === 'pdf'
      ? await generateLedgerBackupPdf(database)
      : buildFullJsonBackupBlob(database, fileName).blob;
  const mime = format === 'pdf' ? PDF_BACKUP_MIME : 'application/json';
  const file = new File([blob], fileName, { type: mime });

  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };
  if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
    try {
      await nav.share({
        title: 'نسخة احتياطية - دفتر الديون الذكي',
        text: `نسخة احتياطية (${database.contacts.length} حساب · ${database.transactions.length} عملية) - احفظها في الرسائل المحفوظة على تليجرام.`,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export function shouldRunAutoTelegramBackup(config: TelegramBackupConfig | null): boolean {
  if (!config || !config.autoBackupEnabled) return false;
  if (!isValidTelegramBotToken(config.botToken) || !isValidTelegramChatId(config.chatId)) {
    return false;
  }
  if (!config.lastBackupAt) return true;
  const lastMs = Date.parse(config.lastBackupAt);
  if (!Number.isFinite(lastMs)) return true;
  const elapsedMs = Date.now() - lastMs;
  return elapsedMs >= config.autoBackupIntervalMinutes * 60 * 1000;
}

const USERNAME_SAFE_REGEX = /^[A-Za-z][A-Za-z0-9_]{2,31}$/;
const START_PARAM_SAFE_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Builds a native deep link that opens the installed Telegram app directly
 * without passing through a browser page.
 * - Android: intent:// with scheme=tg (works with official Telegram & Telegram X) + fallback URL.
 * - iOS / Desktop: tg://resolve native scheme.
 */
export function buildTelegramAppLink(username: string, startParam?: string): string | null {
  const cleanDomain = username.trim().replace(/^@+/, '');
  if (!USERNAME_SAFE_REGEX.test(cleanDomain)) return null;

  const cleanStart =
    startParam && START_PARAM_SAFE_REGEX.test(startParam.trim()) ? startParam.trim() : '';
  const query = cleanStart
    ? `domain=${encodeURIComponent(cleanDomain)}&start=${encodeURIComponent(cleanStart)}`
    : `domain=${encodeURIComponent(cleanDomain)}`;
  const webFallback = cleanStart
    ? `https://t.me/${encodeURIComponent(cleanDomain)}?start=${encodeURIComponent(cleanStart)}`
    : `https://t.me/${encodeURIComponent(cleanDomain)}`;

  const isAndroid =
    typeof navigator !== 'undefined' &&
    (Capacitor.getPlatform() === 'android' || /Android/i.test(navigator.userAgent));

  if (isAndroid) {
    return `intent://resolve?${query}#Intent;scheme=tg;S.browser_fallback_url=${encodeURIComponent(webFallback)};end;`;
  }

  return `tg://resolve?${query}`;
}

/**
 * Launches the installed Telegram app directly using a self-targeted anchor click
 * so no blank browser tab is opened.
 */
export function openTelegramAppDirect(username: string, startParam?: string): boolean {
  const href = buildTelegramAppLink(username, startParam);
  if (!href || typeof document === 'undefined') return false;
  const link = document.createElement('a');
  link.href = href;
  link.target = '_self';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}

