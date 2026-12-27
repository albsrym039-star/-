import type { LedgerDatabase } from '../types';

export const EMBEDDED_VAULT_CACHE_NAME = 'smart-debt-embedded-vault-v1';
const VAULT_ENVELOPE_SCHEMA = 'smart-debt-embedded-vault';

interface VaultEnvelope {
  schema: typeof VAULT_ENVELOPE_SCHEMA;
  checksum: string;
  savedAt: string;
  data: LedgerDatabase;
}

export interface EmbeddedVaultWriteResult {
  opfsSaved: boolean;
  cacheSaved: boolean;
  savedAt: string;
  bytes: number;
  checksum: string;
}

export interface EmbeddedVaultLayerInfo {
  exists: boolean;
  bytes: number;
  savedAt: string | null;
  checksum: string | null;
  valid: boolean;
}

export interface EmbeddedVaultStatus {
  opfsSupported: boolean;
  cacheSupported: boolean;
  opfs: EmbeddedVaultLayerInfo;
  cache: EmbeddedVaultLayerInfo;
}

function getCacheVaultUrl(scope: string): string {
  return `/__embedded_vault__/${encodeURIComponent(scope)}.json`;
}

export function isCacheVaultSupported(): boolean {
  return typeof window !== 'undefined' && 'caches' in window && typeof window.caches.open === 'function';
}

export function isOpfsVaultSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

/**
 * Deterministic fast FNV-1a 32-bit checksum encoded as 8-char uppercase hex.
 * Detects silent truncation or corruption across embedded storage layers.
 */
export function computeTextChecksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

export function computeLedgerChecksum(data: LedgerDatabase): string {
  const canonical = JSON.stringify({
    contacts: data.contacts,
    transactions: data.transactions,
    settings: data.settings,
  });
  return computeTextChecksum(canonical);
}

function serializeEnvelope(data: LedgerDatabase): {
  raw: string;
  bytes: number;
  checksum: string;
  savedAt: string;
} {
  const savedAt = data.lastSavedAt || new Date().toISOString();
  const checksum = computeLedgerChecksum(data);
  const envelope: VaultEnvelope = {
    schema: VAULT_ENVELOPE_SCHEMA,
    checksum,
    savedAt,
    data: { ...data, lastSavedAt: savedAt },
  };
  const raw = JSON.stringify(envelope);
  const bytes = new Blob([raw]).size;
  return { raw, bytes, checksum, savedAt };
}

function parseEnvelopeOrRaw(
  rawText: string,
  normalize: (input: unknown) => LedgerDatabase | null,
): { data: LedgerDatabase | null; savedAt: string | null; checksum: string | null; valid: boolean } {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.schema === VAULT_ENVELOPE_SCHEMA &&
      typeof parsed.checksum === 'string' &&
      parsed.data
    ) {
      const normalized = normalize(parsed.data);
      if (!normalized) {
        return { data: null, savedAt: null, checksum: null, valid: false };
      }
      const actualChecksum = computeLedgerChecksum(normalized);
      const valid = actualChecksum === parsed.checksum;
      const savedAt =
        typeof parsed.savedAt === 'string' ? parsed.savedAt : normalized.lastSavedAt || null;
      return {
        data: valid ? normalized : null,
        savedAt,
        checksum: parsed.checksum,
        valid,
      };
    }

    // Backwards compatibility with legacy raw JSON OPFS backups
    const legacy = normalize(parsed);
    if (!legacy) {
      return { data: null, savedAt: null, checksum: null, valid: false };
    }
    return {
      data: legacy,
      savedAt: legacy.lastSavedAt || null,
      checksum: computeLedgerChecksum(legacy),
      valid: true,
    };
  } catch {
    return { data: null, savedAt: null, checksum: null, valid: false };
  }
}

// Per-scope serialized write queue to prevent concurrent OPFS file truncation
const opfsQueues = new Map<string, Promise<unknown>>();

function runSerialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = opfsQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  opfsQueues.set(key, next);
  void next.finally(() => {
    if (opfsQueues.get(key) === next) {
      opfsQueues.delete(key);
    }
  });
  return next;
}

async function writeOpfsRaw(filename: string, raw: string): Promise<boolean> {
  if (!isOpfsVaultSupported()) return false;
  return runSerialized(`opfs:${filename}`, async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const fileHandle = await root.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(raw);
      await writable.close();
      return true;
    } catch {
      return false;
    }
  });
}

async function readOpfsRaw(filename: string): Promise<{ text: string; bytes: number } | null> {
  if (!isOpfsVaultSupported()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(filename, { create: false });
    const file = await fileHandle.getFile();
    const text = await file.text();
    return { text, bytes: file.size };
  } catch {
    return null;
  }
}

async function writeCacheVaultRaw(scope: string, raw: string): Promise<boolean> {
  if (!isCacheVaultSupported()) return false;
  return runSerialized(`cache:${scope}`, async () => {
    try {
      const cache = await window.caches.open(EMBEDDED_VAULT_CACHE_NAME);
      const url = getCacheVaultUrl(scope);
      const response = new Response(raw, {
        headers: {
          'Content-Type': 'application/json;charset=utf-8',
          'X-Vault-Schema': VAULT_ENVELOPE_SCHEMA,
          'Cache-Control': 'no-store',
        },
      });
      await cache.put(url, response);
      return true;
    } catch {
      return false;
    }
  });
}

async function readCacheVaultRaw(scope: string): Promise<{ text: string; bytes: number } | null> {
  if (!isCacheVaultSupported()) return null;
  try {
    const cache = await window.caches.open(EMBEDDED_VAULT_CACHE_NAME);
    const response = await cache.match(getCacheVaultUrl(scope));
    if (!response) return null;
    const text = await response.text();
    const bytes = new Blob([text]).size;
    return { text, bytes };
  } catch {
    return null;
  }
}

export async function saveEmbeddedVaultLayers(
  data: LedgerDatabase,
  scope: string,
  opfsFilename: string,
): Promise<EmbeddedVaultWriteResult> {
  const { raw, bytes, checksum, savedAt } = serializeEnvelope(data);
  const [opfsSaved, cacheSaved] = await Promise.all([
    writeOpfsRaw(opfsFilename, raw),
    writeCacheVaultRaw(scope, raw),
  ]);
  return { opfsSaved, cacheSaved, savedAt, bytes, checksum };
}

export async function loadOpfsVaultLayer(
  opfsFilename: string,
  normalize: (input: unknown) => LedgerDatabase | null,
): Promise<LedgerDatabase | null> {
  const raw = await readOpfsRaw(opfsFilename);
  if (!raw) return null;
  const parsed = parseEnvelopeOrRaw(raw.text, normalize);
  return parsed.valid ? parsed.data : null;
}

export async function loadEmbeddedVaultLayers(
  scope: string,
  opfsFilename: string,
  normalize: (input: unknown) => LedgerDatabase | null,
): Promise<{ data: LedgerDatabase | null; source: 'opfs' | 'cache' | null }> {
  const [opfsRaw, cacheRaw] = await Promise.all([
    readOpfsRaw(opfsFilename),
    readCacheVaultRaw(scope),
  ]);

  const candidates: Array<{ data: LedgerDatabase; source: 'opfs' | 'cache' }> = [];

  if (opfsRaw) {
    const parsed = parseEnvelopeOrRaw(opfsRaw.text, normalize);
    if (parsed.valid && parsed.data) {
      candidates.push({ data: parsed.data, source: 'opfs' });
    }
  }
  if (cacheRaw) {
    const parsed = parseEnvelopeOrRaw(cacheRaw.text, normalize);
    if (parsed.valid && parsed.data) {
      candidates.push({ data: parsed.data, source: 'cache' });
    }
  }

  if (candidates.length === 0) {
    return { data: null, source: null };
  }
  candidates.sort((a, b) => (b.data.lastSavedAt || '').localeCompare(a.data.lastSavedAt || ''));
  return candidates[0];
}

export async function getEmbeddedVaultStatus(
  scope: string,
  opfsFilename: string,
  normalize: (input: unknown) => LedgerDatabase | null,
): Promise<EmbeddedVaultStatus> {
  const opfsSupported = isOpfsVaultSupported();
  const cacheSupported = isCacheVaultSupported();

  const [opfsRaw, cacheRaw] = await Promise.all([
    opfsSupported ? readOpfsRaw(opfsFilename) : Promise.resolve(null),
    cacheSupported ? readCacheVaultRaw(scope) : Promise.resolve(null),
  ]);

  const empty: EmbeddedVaultLayerInfo = {
    exists: false,
    bytes: 0,
    savedAt: null,
    checksum: null,
    valid: false,
  };

  const opfs: EmbeddedVaultLayerInfo = opfsRaw
    ? (() => {
        const parsed = parseEnvelopeOrRaw(opfsRaw.text, normalize);
        return {
          exists: true,
          bytes: opfsRaw.bytes,
          savedAt: parsed.savedAt,
          checksum: parsed.checksum,
          valid: parsed.valid,
        };
      })()
    : empty;

  const cache: EmbeddedVaultLayerInfo = cacheRaw
    ? (() => {
        const parsed = parseEnvelopeOrRaw(cacheRaw.text, normalize);
        return {
          exists: true,
          bytes: cacheRaw.bytes,
          savedAt: parsed.savedAt,
          checksum: parsed.checksum,
          valid: parsed.valid,
        };
      })()
    : empty;

  return { opfsSupported, cacheSupported, opfs, cache };
}

// Per-scope debounced background vault mirror timer
const vaultTimers = new Map<string, number>();

export function scheduleEmbeddedVaultSync(
  data: LedgerDatabase,
  scope: string,
  opfsFilename: string,
  delayMs = 450,
): void {
  if (typeof window === 'undefined') return;
  const existing = vaultTimers.get(scope);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  const timerId = window.setTimeout(() => {
    vaultTimers.delete(scope);
    void saveEmbeddedVaultLayers(data, scope, opfsFilename).catch(() => undefined);
  }, delayMs);
  vaultTimers.set(scope, timerId);
}

export function cancelScheduledEmbeddedVaultSync(scope: string): void {
  if (typeof window === 'undefined') return;
  const existing = vaultTimers.get(scope);
  if (existing !== undefined) {
    window.clearTimeout(existing);
    vaultTimers.delete(scope);
  }
}
