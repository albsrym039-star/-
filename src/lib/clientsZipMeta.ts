import { normalizeStorageScope } from './storage';

const META_STORAGE_KEY = 'smart_debt_clients_zip_meta_v1';

export interface ClientsZipMeta {
  updatedAt: string;
  contactsCount: number;
  transactionsCount: number;
  sizeBytes: number;
}

export function getScopedZipMetaKey(scopeKey?: string | null): string {
  return `${META_STORAGE_KEY}__${normalizeStorageScope(scopeKey)}`;
}

export function loadClientsZipMeta(scopeKey?: string | null): ClientsZipMeta | null {
  try {
    const raw = window.localStorage.getItem(getScopedZipMetaKey(scopeKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientsZipMeta>;
    if (!parsed || typeof parsed.updatedAt !== 'string') return null;
    return {
      updatedAt: parsed.updatedAt,
      contactsCount: Number(parsed.contactsCount) || 0,
      transactionsCount: Number(parsed.transactionsCount) || 0,
      sizeBytes: Number(parsed.sizeBytes) || 0,
    };
  } catch {
    return null;
  }
}

export function saveClientsZipMeta(meta: ClientsZipMeta, scopeKey?: string | null): void {
  try {
    window.localStorage.setItem(getScopedZipMetaKey(scopeKey), JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function triggerZipDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
