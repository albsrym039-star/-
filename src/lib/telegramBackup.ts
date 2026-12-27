import type { LedgerDatabase } from '../types';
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
const REQUEST_TIMEOUT_MS = 20000;
const TOKEN_REGEX = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;
const CHAT_ID_REGEX = /^-?\d{5,20}$|^@[A-Za-z][A-Za-z0-9_]{4,31}$/;

export type TelegramBackupInterval = 30 | 60 | 360 | 1440;

export interface TelegramBackupConfig {
  botToken: string;
  chatId: string;
  botUsername?: string;
  autoBackupEnabled: boolean;
  autoBackupIntervalMinutes: TelegramBackupInterval;
  lastBackupAt?: string | null;
  lastBackupFileId?: string | null;
  lastBackupFileName?: string | null;
  lastBackupFormat?: 'json' | 'pdf' | null;
  lastBackupStatus?: 'success' | 'error' | null;
  lastBackupError?: string | null;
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
}

export interface TelegramRestoreResult {
  database: LedgerDatabase;
  fileName: string;
  sentAt: string | null;
}

function getStorageKey(scopeKey?: string | null): string {
  return `${STORAGE_KEY_PREFIX}${normalizeStorageScope(scopeKey)}`;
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
  } catch {
    // ignore storage quota errors
  }
}

export function clearTelegramBackupConfig(scopeKey?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getStorageKey(scopeKey));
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
      if (err.message.startsWith('صيغة') || err.message.startsWith('رمز') || err.message.startsWith('لم يتم') || err.message.startsWith('تم ') || err.message.startsWith('البوت') || err.message.startsWith('حجم') || err.message.startsWith('خطأ') || err.message.startsWith('تعذر')) {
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

interface TelegramUpdateItem {
  message?: {
    date?: number;
    chat?: {
      id: number;
      type?: string;
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
    document?: {
      file_id: string;
      file_name?: string;
      mime_type?: string;
    };
  };
  channel_post?: {
    date?: number;
    chat?: {
      id: number;
      type?: string;
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
    document?: {
      file_id: string;
      file_name?: string;
      mime_type?: string;
    };
  };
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
    '✅ تم ربط النسخ الاحتياطي بنجاح',
    `النشاط: ${businessName || 'دفتر الديون الذكي'}`,
    `الوقت: ${formatDateTimeArabic(new Date().toISOString())}`,
    'ستصلك النسخ الاحتياطية لبياناتك مباشرة هنا.',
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
  const slug = (database.settings.businessName || 'ledger')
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

  const sentAt = new Date().toISOString();
  const caption = [
    `💾 نسخة احتياطية ${format === 'pdf' ? '(PDF)' : 'كاملة (JSON)'}`,
    `النشاط: ${database.settings.businessName || 'دفتر الديون الذكي'}`,
    `الحسابات: ${database.contacts.length} | العمليات: ${database.transactions.length}`,
    `التاريخ: ${formatDateTimeArabic(sentAt)}`,
    reason ? `ملاحظة: ${reason}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1000);

  const formData = new FormData();
  formData.append('chat_id', cleanChatId);
  formData.append('caption', caption);
  formData.append('document', blob, fileName);

  const result = await fetchTelegramApi<{
    message_id?: number;
    document?: { file_id?: string; file_name?: string };
  }>(config.botToken, 'sendDocument', {
    method: 'POST',
    body: formData,
  });

  return {
    fileId: result.document?.file_id ?? null,
    fileName: result.document?.file_name ?? fileName,
    sentAt,
    messageId: result.message_id ?? null,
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

export async function fetchLatestBackupFromTelegram(
  config: TelegramBackupConfig,
): Promise<TelegramRestoreResult> {
  const candidates: Array<{ fileId: string; fileName: string; sentAt: string | null }> = [];

  if (config.lastBackupFileId) {
    candidates.push({
      fileId: config.lastBackupFileId,
      fileName:
        config.lastBackupFileName ||
        `telegram-backup.${config.lastBackupFormat === 'pdf' ? 'pdf' : 'json'}`,
      sentAt: config.lastBackupAt ?? null,
    });
  }

  // Also check recent updates for any newer backup document sent in the same chat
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
        (msg.chat?.username ? `@${msg.chat.username}`.toLowerCase() === config.chatId.trim().toLowerCase() : false);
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
        candidates.unshift({ fileId: d.fileId, fileName: d.fileName, sentAt: d.sentAt });
      }
    }
  } catch {
    // Fall through to saved lastBackupFileId if getUpdates fails or has no updates
  }

  if (candidates.length === 0) {
    throw new Error(
      'لم يتم العثور على أي نسخة احتياطية مرسلة عبر هذا البوت بعد. أرسل نسخة احتياطية أولاً ثم جرّب الاستعادة.',
    );
  }

  for (const candidate of candidates.slice(0, 5)) {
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
      };
    }
  }

  throw new Error('لم يتم العثور على ملف نسخة احتياطية صالح من دفتر الديون الذكي في تليجرام.');
}

/**
 * One-tap quick share to Telegram (Saved Messages / any chat) without creating a bot.
 * Uses Web Share API with files on mobile/APK; gracefully downloads the file as fallback.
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
      // fallback to download below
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
