import type { LedgerDatabase } from '../types';
import {
  extractDatabaseFromPdf,
  generateLedgerBackupPdf,
  PDF_BACKUP_MIME,
} from './pdfBackup';
import { validateAndNormalizeDatabase } from './storage';

export const DRIVE_BACKUP_FILE_NAME = 'smart-debt-ledger-backup.pdf';
export const DRIVE_CLIENTS_ZIP_FILE_NAME = 'smart-debt-clients-statements.zip';
export const ZIP_BACKUP_MIME = 'application/zip';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export const AUTO_SYNC_INTERVAL_SECONDS = 30;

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
  constructor(message = 'انتهت جلسة الاتصال بـ Google Drive. يرجى إعادة تسجيل الدخول.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export function computeDatabaseFingerprint(db: LedgerDatabase): string {
  const settingsSig = JSON.stringify(db.settings);
  return `${db.lastSavedAt}|${db.contacts.length}|${db.transactions.length}|${settingsSig.length}`;
}

async function handleDriveResponseError(res: Response, fallback: string): Promise<never> {
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  let detail = '';
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    detail = json.error?.message ?? '';
  } catch {
    // ignore JSON parse error
  }
  throw new Error(detail ? `${fallback}: ${detail}` : fallback);
}

export async function findLatestDriveBackup(
  accessToken: string,
): Promise<DriveBackupMeta | null> {
  const query = encodeURIComponent(
    `name = '${DRIVE_BACKUP_FILE_NAME}' and trashed = false`,
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,size)');
  const url = `${DRIVE_FILES_API}?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=5&spaces=drive`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    await handleDriveResponseError(res, 'تعذر البحث عن النسخة الاحتياطية في Google Drive');
  }

  const data = (await res.json()) as {
    files?: { id?: string; name?: string; modifiedTime?: string; size?: string }[];
  };
  const file = data.files?.[0];
  if (!file?.id) return null;

  return {
    id: file.id,
    name: file.name ?? DRIVE_BACKUP_FILE_NAME,
    modifiedTime: file.modifiedTime ?? new Date().toISOString(),
    sizeBytes: Number(file.size ?? 0) || 0,
  };
}

export async function uploadBackupToDrive(
  accessToken: string,
  database: LedgerDatabase,
  existingFileId?: string | null,
): Promise<DriveBackupMeta> {
  const pdfBlob = await generateLedgerBackupPdf(database);

  // Update existing PDF backup file directly when fileId is known
  if (existingFileId) {
    const patchUrl = `${DRIVE_UPLOAD_API}/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,name,modifiedTime,size`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': PDF_BACKUP_MIME,
      },
      body: pdfBlob,
    });

    if (patchRes.ok) {
      const updated = (await patchRes.json()) as {
        id: string;
        name?: string;
        modifiedTime?: string;
        size?: string;
      };
      return {
        id: updated.id,
        name: updated.name ?? DRIVE_BACKUP_FILE_NAME,
        modifiedTime: updated.modifiedTime ?? new Date().toISOString(),
        sizeBytes: Number(updated.size ?? pdfBlob.size) || pdfBlob.size,
      };
    }

    if (patchRes.status === 401) {
      throw new DriveAuthError();
    }
    // If file was removed externally (404), fall through to create a fresh PDF backup file.
    if (patchRes.status !== 404) {
      await handleDriveResponseError(patchRes, 'تعذر تحديث النسخة الاحتياطية على Google Drive');
    }
  }

  // Create a brand new multipart binary PDF backup file
  const metadata = {
    name: DRIVE_BACKUP_FILE_NAME,
    mimeType: PDF_BACKUP_MIME,
    description: 'نسخة احتياطية تلقائية بصيغة PDF لتطبيق دفتر الديون الذكي',
  };

  const formData = new FormData();
  formData.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' }),
  );
  formData.append('file', pdfBlob, DRIVE_BACKUP_FILE_NAME);

  const createRes = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: formData,
    },
  );

  if (!createRes.ok) {
    await handleDriveResponseError(createRes, 'تعذر إنشاء النسخة الاحتياطية على Google Drive');
  }

  const created = (await createRes.json()) as {
    id: string;
    name?: string;
    modifiedTime?: string;
    size?: string;
  };
  return {
    id: created.id,
    name: created.name ?? DRIVE_BACKUP_FILE_NAME,
    modifiedTime: created.modifiedTime ?? new Date().toISOString(),
    sizeBytes: Number(created.size ?? pdfBlob.size) || pdfBlob.size,
  };
}

export async function downloadBackupFromDrive(
  accessToken: string,
  fileId: string,
): Promise<LedgerDatabase> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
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
): Promise<DriveBackupMeta | null> {
  const query = encodeURIComponent(
    `name = '${DRIVE_CLIENTS_ZIP_FILE_NAME}' and trashed = false`,
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,size)');
  const url = `${DRIVE_FILES_API}?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=5&spaces=drive`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    await handleDriveResponseError(res, 'تعذر البحث عن ملف ZIP للعملاء في Google Drive');
  }

  const data = (await res.json()) as {
    files?: { id?: string; name?: string; modifiedTime?: string; size?: string }[];
  };
  const file = data.files?.[0];
  if (!file?.id) return null;

  return {
    id: file.id,
    name: file.name ?? DRIVE_CLIENTS_ZIP_FILE_NAME,
    modifiedTime: file.modifiedTime ?? new Date().toISOString(),
    sizeBytes: Number(file.size ?? 0) || 0,
  };
}

export async function uploadClientsZipToDrive(
  accessToken: string,
  zipBlob: Blob,
  existingFileId?: string | null,
): Promise<DriveBackupMeta> {
  if (existingFileId) {
    const patchUrl = `${DRIVE_UPLOAD_API}/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,name,modifiedTime,size`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': ZIP_BACKUP_MIME,
      },
      body: zipBlob,
    });

    if (patchRes.ok) {
      const updated = (await patchRes.json()) as {
        id: string;
        name?: string;
        modifiedTime?: string;
        size?: string;
      };
      return {
        id: updated.id,
        name: updated.name ?? DRIVE_CLIENTS_ZIP_FILE_NAME,
        modifiedTime: updated.modifiedTime ?? new Date().toISOString(),
        sizeBytes: Number(updated.size ?? zipBlob.size) || zipBlob.size,
      };
    }

    if (patchRes.status === 401) {
      throw new DriveAuthError();
    }
    if (patchRes.status !== 404) {
      await handleDriveResponseError(patchRes, 'تعذر تحديث ملف ZIP للعملاء على Google Drive');
    }
  }

  const metadata = {
    name: DRIVE_CLIENTS_ZIP_FILE_NAME,
    mimeType: ZIP_BACKUP_MIME,
    description: 'أرشيف مضغوط (ZIP) يحتوي على كشوفات PDF منفصلة لكل عميل - دفتر الديون الذكي',
  };

  const formData = new FormData();
  formData.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' }),
  );
  formData.append('file', zipBlob, DRIVE_CLIENTS_ZIP_FILE_NAME);

  const createRes = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: formData,
    },
  );

  if (!createRes.ok) {
    await handleDriveResponseError(createRes, 'تعذر رفع ملف ZIP للعملاء إلى Google Drive');
  }

  const created = (await createRes.json()) as {
    id: string;
    name?: string;
    modifiedTime?: string;
    size?: string;
  };
  return {
    id: created.id,
    name: created.name ?? DRIVE_CLIENTS_ZIP_FILE_NAME,
    modifiedTime: created.modifiedTime ?? new Date().toISOString(),
    sizeBytes: Number(created.size ?? zipBlob.size) || zipBlob.size,
  };
}
