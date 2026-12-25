import type { LedgerDatabase } from '../types';
import {
  extractDatabaseFromPdf,
  generateLedgerBackupPdf,
  PDF_BACKUP_MIME,
} from './pdfBackup';
import { normalizeStorageScope, validateAndNormalizeDatabase } from './storage';

export const DRIVE_BACKUP_FILE_NAME = 'smart-debt-ledger-backup.pdf';
export const DRIVE_CLIENTS_ZIP_FILE_NAME = 'smart-debt-clients-statements.zip';
export const ZIP_BACKUP_MIME = 'application/zip';

export function getDriveBackupFileName(scopeKey?: string | null): string {
  const safe = normalizeStorageScope(scopeKey);
  if (safe === 'developer' || safe === 'primary') {
    return DRIVE_BACKUP_FILE_NAME;
  }
  return `smart-debt-ledger-backup-${safe}.pdf`;
}

export function getDriveClientsZipFileName(scopeKey?: string | null): string {
  const safe = normalizeStorageScope(scopeKey);
  if (safe === 'developer' || safe === 'primary') {
    return DRIVE_CLIENTS_ZIP_FILE_NAME;
  }
  return `smart-debt-clients-statements-${safe}.zip`;
}
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const SEARCH_TIMEOUT_MS = 15000;
const TRANSFER_TIMEOUT_MS = 30000;
const MAX_RETRY_ATTEMPTS = 2;

export const AUTO_SYNC_INTERVAL_SECONDS = 40;

export interface DriveBackupMeta {
  id: string;
  name: string;
  modifiedTime: string;
  sizeBytes: number;
}

export type CloudSyncStatus =
  | 'disconnected'
  | 'checking'
  | 'ready'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'needs_reauth'
  | 'error';

export class DriveAuthError extends Error {
  readonly needsConsent: boolean;

  constructor(
    message = 'انتهت جلسة الاتصال بـ Google Drive. يرجى إعادة تسجيل الدخول.',
    needsConsent = false,
  ) {
    super(message);
    this.name = 'DriveAuthError';
    this.needsConsent = needsConsent;
  }
}

function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function computeDatabaseFingerprint(db: LedgerDatabase): string {
  const settingsHash = hashString(JSON.stringify(db.settings));
  const contactsSig = db.contacts
    .map((c) => `${c.id}:${c.updatedAt}:${c.name}:${c.phone}`)
    .join('|');
  const txSig = db.transactions
    .map((t) => `${t.id}:${t.updatedAt}:${t.amount}:${t.type}:${t.contactId}`)
    .join('|');
  return `${db.contacts.length}:${db.transactions.length}:${settingsHash}:${hashString(contactsSig)}:${hashString(txSig)}`;
}

interface DriveErrorPayload {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    errors?: { reason?: string; message?: string }[];
  };
}

function buildMultipartRelatedBody(
  metadata: Record<string, unknown>,
  fileBlob: Blob,
  fileMimeType: string,
): { body: Blob; contentType: string } {
  const boundary = `smart_debt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const headerPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${fileMimeType}\r\n\r\n`;
  const footerPart = `\r\n--${boundary}--`;

  return {
    body: new Blob([headerPart, fileBlob, footerPart], {
      type: `multipart/related; boundary=${boundary}`,
    }),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

async function fetchDriveWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  attempts = MAX_RETRY_ATTEMPTS,
): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      window.clearTimeout(timer);
      if (attempt < attempts && isRetryableStatus(response.status)) {
        await waitMs(700 * (attempt + 1));
        continue;
      }
      return response;
    } catch (err) {
      window.clearTimeout(timer);
      lastError = err;
      if (attempt < attempts) {
        await waitMs(700 * (attempt + 1));
        continue;
      }
    }
  }

  if (lastError instanceof DOMException && lastError.name === 'AbortError') {
    throw new Error('انتهت مهلة الاتصال بـ Google Drive. تحقق من سرعة الإنترنت وحاول مرة أخرى.');
  }
  throw new Error('تعذر الاتصال بخوادم Google Drive حالياً. تحقق من اتصال الإنترنت ثم أعد المحاولة.');
}

async function handleDriveResponseError(res: Response, fallback: string): Promise<never> {
  if (res.status === 401) {
    throw new DriveAuthError('انتهت جلسة الاتصال بـ Google Drive. يرجى إعادة الربط بحساب Google.');
  }

  let detail = '';
  let reasons: string[] = [];
  let apiStatus = '';
  try {
    const json = (await res.json()) as DriveErrorPayload;
    detail = json.error?.message ?? '';
    apiStatus = json.error?.status ?? '';
    reasons = (json.error?.errors ?? [])
      .map((e) => e.reason ?? '')
      .filter(Boolean);
  } catch {
    // ignore JSON parse error
  }

  const lowerDetail = detail.toLowerCase();
  const hasReason = (name: string) =>
    reasons.some((r) => r.toLowerCase() === name.toLowerCase());

  if (
    res.status === 403 &&
    (hasReason('insufficientPermissions') ||
      hasReason('insufficientFilePermissions') ||
      apiStatus === 'PERMISSION_DENIED' && lowerDetail.includes('scope') ||
      lowerDetail.includes('insufficient authentication scopes'))
  ) {
    throw new DriveAuthError(
      'لم يتم منح التطبيق صلاحية الوصول إلى Google Drive. اضغط "إعادة الربط بحساب Google" ووافق على صلاحية Google Drive.',
      true,
    );
  }

  if (
    res.status === 403 &&
    (hasReason('accessNotConfigured') ||
      lowerDetail.includes('google drive api has not been used') ||
      lowerDetail.includes('has not been enabled'))
  ) {
    throw new Error(
      'خدمة Google Drive API غير مفعّلة في مشروع Google Cloud المرتبط بالتطبيق. يرجى تفعيلها من وحدة تحكم Google Cloud ثم إعادة المحاولة.',
    );
  }

  if (
    res.status === 403 &&
    (hasReason('storageQuotaExceeded') || lowerDetail.includes('quota exceeded'))
  ) {
    throw new Error(
      'مساحة التخزين في حساب Google Drive ممتلئة. حرّر بعض المساحة ثم أعد المحاولة.',
    );
  }

  if (
    res.status === 403 &&
    (hasReason('rateLimitExceeded') || hasReason('userRateLimitExceeded'))
  ) {
    throw new Error('تم تجاوز حد الطلبات المؤقت لـ Google Drive. سيعيد التطبيق المحاولة تلقائياً.');
  }

  if (res.status === 404) {
    throw new Error('ملف النسخة الاحتياطية غير موجود أو تم حذفه من Google Drive.');
  }

  throw new Error(detail ? `${fallback}: ${detail}` : fallback);
}

async function findLatestFileByName(
  accessToken: string,
  fileName: string,
  errorFallback: string,
): Promise<DriveBackupMeta | null> {
  const safeName = fileName.replace(/'/g, "\\'");
  const query = encodeURIComponent(`name = '${safeName}' and trashed = false`);
  const fields = encodeURIComponent('files(id,name,modifiedTime,size,mimeType)');
  const url = `${DRIVE_FILES_API}?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=10&spaces=drive`;

  const res = await fetchDriveWithRetry(
    url,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    SEARCH_TIMEOUT_MS,
  );

  if (!res.ok) {
    await handleDriveResponseError(res, errorFallback);
  }

  const data = (await res.json()) as {
    files?: { id?: string; name?: string; modifiedTime?: string; size?: string }[];
  };
  const file = data.files?.find((f) => Boolean(f?.id));
  if (!file?.id) return null;

  return {
    id: file.id,
    name: file.name ?? fileName,
    modifiedTime: file.modifiedTime ?? new Date().toISOString(),
    sizeBytes: Number(file.size ?? 0) || 0,
  };
}

export async function findLatestDriveBackup(
  accessToken: string,
  scopeKey?: string | null,
): Promise<DriveBackupMeta | null> {
  return findLatestFileByName(
    accessToken,
    getDriveBackupFileName(scopeKey),
    'تعذر البحث عن النسخة الاحتياطية في Google Drive',
  );
}

async function patchDriveFile(
  accessToken: string,
  fileId: string,
  blob: Blob,
  mimeType: string,
  fileName: string,
  errorFallback: string,
): Promise<DriveBackupMeta | null> {
  const patchUrl = `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,modifiedTime,size`;
  const patchRes = await fetchDriveWithRetry(
    patchUrl,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': mimeType,
      },
      body: blob,
    },
    TRANSFER_TIMEOUT_MS,
  );

  if (patchRes.ok) {
    const updated = (await patchRes.json()) as {
      id: string;
      name?: string;
      modifiedTime?: string;
      size?: string;
    };
    return {
      id: updated.id,
      name: updated.name ?? fileName,
      modifiedTime: updated.modifiedTime ?? new Date().toISOString(),
      sizeBytes: Number(updated.size ?? blob.size) || blob.size,
    };
  }

  if (patchRes.status === 404) {
    // File was deleted externally; caller should create a fresh file.
    return null;
  }

  await handleDriveResponseError(patchRes, errorFallback);
  return null;
}

async function createDriveFile(
  accessToken: string,
  blob: Blob,
  mimeType: string,
  fileName: string,
  description: string,
  errorFallback: string,
): Promise<DriveBackupMeta> {
  const metadata = {
    name: fileName,
    mimeType,
    description,
  };

  const { body, contentType } = buildMultipartRelatedBody(metadata, blob, mimeType);
  const createRes = await fetchDriveWithRetry(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': contentType,
      },
      body,
    },
    TRANSFER_TIMEOUT_MS,
  );

  if (!createRes.ok) {
    await handleDriveResponseError(createRes, errorFallback);
  }

  const created = (await createRes.json()) as {
    id: string;
    name?: string;
    modifiedTime?: string;
    size?: string;
  };
  return {
    id: created.id,
    name: created.name ?? fileName,
    modifiedTime: created.modifiedTime ?? new Date().toISOString(),
    sizeBytes: Number(created.size ?? blob.size) || blob.size,
  };
}

export async function uploadBackupToDrive(
  accessToken: string,
  database: LedgerDatabase,
  existingFileId?: string | null,
  scopeKey?: string | null,
): Promise<DriveBackupMeta> {
  const fileName = getDriveBackupFileName(scopeKey);
  const pdfBlob = await generateLedgerBackupPdf(database);

  let targetFileId = existingFileId ?? null;
  if (!targetFileId) {
    // Avoid creating duplicate backups if an existing file already exists on Drive.
    try {
      const existing = await findLatestDriveBackup(accessToken, scopeKey);
      targetFileId = existing?.id ?? null;
    } catch (err) {
      if (err instanceof DriveAuthError) throw err;
    }
  }

  if (targetFileId) {
    const updated = await patchDriveFile(
      accessToken,
      targetFileId,
      pdfBlob,
      PDF_BACKUP_MIME,
      fileName,
      'تعذر تحديث النسخة الاحتياطية على Google Drive',
    );
    if (updated) return updated;
  }

  return createDriveFile(
    accessToken,
    pdfBlob,
    PDF_BACKUP_MIME,
    fileName,
    'نسخة احتياطية تلقائية بصيغة PDF لتطبيق دفتر الديون الذكي',
    'تعذر إنشاء النسخة الاحتياطية على Google Drive',
  );
}

export async function downloadBackupFromDrive(
  accessToken: string,
  fileId: string,
): Promise<LedgerDatabase> {
  const res = await fetchDriveWithRetry(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    TRANSFER_TIMEOUT_MS,
  );

  if (!res.ok) {
    await handleDriveResponseError(res, 'تعذر تنزيل النسخة الاحتياطية من Google Drive');
  }

  const buffer = await res.arrayBuffer();
  const header = new TextDecoder('latin1').decode(buffer.slice(0, 5));

  if (header === '%PDF-') {
    const restored = await extractDatabaseFromPdf(buffer);
    if (!restored) {
      throw new Error('ملف PDF على Google Drive لا يحتوي على بيانات استعادة صالحة للتطبيق.');
    }
    return restored;
  }

  // Fallback for older legacy backups if encountered
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8').decode(buffer));
    const normalized = validateAndNormalizeDatabase(parsed);
    if (normalized) return normalized;
  } catch {
    // fall through
  }

  throw new Error('بنية النسخة الاحتياطية في Google Drive غير متوافقة مع التطبيق.');
}

export async function findLatestClientsZipOnDrive(
  accessToken: string,
  scopeKey?: string | null,
): Promise<DriveBackupMeta | null> {
  return findLatestFileByName(
    accessToken,
    getDriveClientsZipFileName(scopeKey),
    'تعذر البحث عن ملف ZIP للعملاء في Google Drive',
  );
}

export async function uploadClientsZipToDrive(
  accessToken: string,
  zipBlob: Blob,
  existingFileId?: string | null,
  scopeKey?: string | null,
): Promise<DriveBackupMeta> {
  const fileName = getDriveClientsZipFileName(scopeKey);
  let targetFileId = existingFileId ?? null;
  if (!targetFileId) {
    try {
      const existing = await findLatestClientsZipOnDrive(accessToken, scopeKey);
      targetFileId = existing?.id ?? null;
    } catch (err) {
      if (err instanceof DriveAuthError) throw err;
    }
  }

  if (targetFileId) {
    const updated = await patchDriveFile(
      accessToken,
      targetFileId,
      zipBlob,
      ZIP_BACKUP_MIME,
      fileName,
      'تعذر تحديث ملف ZIP للعملاء على Google Drive',
    );
    if (updated) return updated;
  }

  return createDriveFile(
    accessToken,
    zipBlob,
    ZIP_BACKUP_MIME,
    fileName,
    'أرشيف مضغوط (ZIP) يحتوي على كشوفات PDF منفصلة لكل عميل - دفتر الديون الذكي',
    'تعذر رفع ملف ZIP للعملاء إلى Google Drive',
  );
}
