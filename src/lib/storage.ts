import type {
  Contact,
  LedgerDatabase,
  LedgerSettings,
  LedgerTransaction,
  RecoverySnapshot,
  StorageDiagnostics,
} from '../types';
import { generateId, roundMoney } from './format';
import {
  createSampleDatabase,
  DEFAULT_SETTINGS,
  LEGACY_DEFAULT_BUSINESS_NAME,
} from './sampleData';
import {
  cancelScheduledEmbeddedVaultSync,
  computeLedgerChecksum,
  getEmbeddedVaultStatus,
  isOpfsVaultSupported,
  loadEmbeddedVaultLayers,
  loadOpfsVaultLayer,
  saveEmbeddedVaultLayers,
  scheduleEmbeddedVaultSync,
  type EmbeddedVaultWriteResult,
} from './embeddedVault';

const LEGACY_DB_NAME = 'smart_debt_ledger_db';
const DB_VERSION = 2; // Upgraded to normalized multi-store schema for large-scale capacity

const STORE_LEGACY_MAIN = 'ledger';
const STORE_CONTACTS = 'contacts';
const STORE_TRANSACTIONS = 'transactions';
const STORE_META = 'meta';
const STORE_SNAPSHOTS = 'snapshots';

const MAIN_KEY = 'current';
const META_KEY_STATE = 'state';

const LEGACY_LS_MIRROR_KEY = 'smart_debt_ledger_mirror_v2';
const LEGACY_LS_SNAPSHOTS_KEY = 'smart_debt_ledger_snapshots_v2';
const LEGACY_OPFS_BACKUP_FILENAME = 'smart_debt_ledger_backup.json';
const LEGACY_MIGRATION_FLAG_KEY = 'smart_debt_legacy_migrated_to_scope_v1';

const LS_SAFE_LIMIT_BYTES = 3.5 * 1024 * 1024; // Avoid crashing localStorage (~5MB cap)
const MAX_SNAPSHOTS = 6;
const CHANNEL_NAME = 'smart_debt_ledger_sync';

// 100 GB logical ceiling requested by the user (actual writable capacity depends on device & browser quota)
export const TARGET_CAPACITY_BYTES = 100 * 1024 * 1024 * 1024;

export function normalizeStorageScope(scopeKey?: string | null): string {
  const cleaned = (scopeKey ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  return cleaned || 'primary';
}

export function getScopedDbName(scopeKey?: string | null): string {
  return `${LEGACY_DB_NAME}__${normalizeStorageScope(scopeKey)}`;
}

export function getScopedMirrorKey(scopeKey?: string | null): string {
  return `${LEGACY_LS_MIRROR_KEY}__${normalizeStorageScope(scopeKey)}`;
}

export function getScopedSnapshotsKey(scopeKey?: string | null): string {
  return `${LEGACY_LS_SNAPSHOTS_KEY}__${normalizeStorageScope(scopeKey)}`;
}

export function getScopedOpfsFilename(scopeKey?: string | null): string {
  return `smart_debt_ledger_backup__${normalizeStorageScope(scopeKey)}.json`;
}

export interface LoadDatabaseOptions {
  /** Copy unscoped legacy database once into this scope if this scope has no data yet. */
  migrateLegacy?: boolean;
  /** Seed Arabic demo contacts when creating a brand-new database (false = clean empty ledger). */
  seedSample?: boolean;
  /** Optional default settings applied when initializing a brand-new empty ledger. */
  initialSettings?: Partial<LedgerSettings>;
}

export function createEmptyDatabase(customSettings?: Partial<LedgerSettings>): LedgerDatabase {
  const now = new Date().toISOString();
  return {
    schemaVersion: DB_VERSION,
    contacts: [],
    transactions: [],
    settings: sanitizeSettings({
      ...DEFAULT_SETTINGS,
      ...(customSettings ?? {}),
    }),
    lastSavedAt: now,
    initialized: true,
  };
}

interface StoredMetaState {
  schemaVersion: number;
  settings: LedgerSettings;
  lastSavedAt: string;
  initialized: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeSettings(raw: unknown): LedgerSettings {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  return {
    businessName: (() => {
      const trimmed = typeof raw.businessName === 'string' ? raw.businessName.trim().slice(0, 100) : '';
      if (!trimmed || trimmed === LEGACY_DEFAULT_BUSINESS_NAME) {
        return DEFAULT_SETTINGS.businessName;
      }
      return trimmed;
    })(),
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName.slice(0, 80) : '',
    businessPhone:
      typeof raw.businessPhone === 'string' ? raw.businessPhone.slice(0, 30) : '',
    businessAddress:
      typeof raw.businessAddress === 'string' ? raw.businessAddress.slice(0, 160) : '',
    currencyCode:
      typeof raw.currencyCode === 'string' && raw.currencyCode.trim()
        ? raw.currencyCode.trim().slice(0, 10)
        : DEFAULT_SETTINGS.currencyCode,
    currencySymbol:
      typeof raw.currencySymbol === 'string' && raw.currencySymbol.trim()
        ? raw.currencySymbol.trim().slice(0, 10)
        : DEFAULT_SETTINGS.currencySymbol,
    theme: raw.theme === 'dark' ? 'dark' : 'light',
    reminderTemplate:
      typeof raw.reminderTemplate === 'string' && raw.reminderTemplate.trim()
        ? raw.reminderTemplate.slice(0, 2000)
        : DEFAULT_SETTINGS.reminderTemplate,
    smsReminderTemplate:
      typeof raw.smsReminderTemplate === 'string' && raw.smsReminderTemplate.trim()
        ? raw.smsReminderTemplate.slice(0, 1000)
        : DEFAULT_SETTINGS.smsReminderTemplate,
    dueReminderTemplate:
      typeof raw.dueReminderTemplate === 'string' && raw.dueReminderTemplate.trim()
        ? raw.dueReminderTemplate.slice(0, 2000)
        : DEFAULT_SETTINGS.dueReminderTemplate,
    smsDueReminderTemplate:
      typeof raw.smsDueReminderTemplate === 'string' && raw.smsDueReminderTemplate.trim()
        ? raw.smsDueReminderTemplate.slice(0, 1000)
        : DEFAULT_SETTINGS.smsDueReminderTemplate,
    paymentReceivedTemplate:
      typeof raw.paymentReceivedTemplate === 'string' && raw.paymentReceivedTemplate.trim()
        ? raw.paymentReceivedTemplate.slice(0, 2000)
        : DEFAULT_SETTINGS.paymentReceivedTemplate,
    smsPaymentReceivedTemplate:
      typeof raw.smsPaymentReceivedTemplate === 'string' && raw.smsPaymentReceivedTemplate.trim()
        ? raw.smsPaymentReceivedTemplate.slice(0, 1000)
        : DEFAULT_SETTINGS.smsPaymentReceivedTemplate,
    paymentSentTemplate:
      typeof raw.paymentSentTemplate === 'string' && raw.paymentSentTemplate.trim()
        ? raw.paymentSentTemplate.slice(0, 2000)
        : DEFAULT_SETTINGS.paymentSentTemplate,
    smsPaymentSentTemplate:
      typeof raw.smsPaymentSentTemplate === 'string' && raw.smsPaymentSentTemplate.trim()
        ? raw.smsPaymentSentTemplate.slice(0, 1000)
        : DEFAULT_SETTINGS.smsPaymentSentTemplate,
    newDebtOnYouTemplate:
      typeof raw.newDebtOnYouTemplate === 'string' && raw.newDebtOnYouTemplate.trim()
        ? raw.newDebtOnYouTemplate.slice(0, 2000)
        : DEFAULT_SETTINGS.newDebtOnYouTemplate,
    smsNewDebtOnYouTemplate:
      typeof raw.smsNewDebtOnYouTemplate === 'string' && raw.smsNewDebtOnYouTemplate.trim()
        ? raw.smsNewDebtOnYouTemplate.slice(0, 1000)
        : DEFAULT_SETTINGS.smsNewDebtOnYouTemplate,
    defaultDueDays:
      typeof raw.defaultDueDays === 'number' &&
      Number.isFinite(raw.defaultDueDays) &&
      raw.defaultDueDays >= 0 &&
      raw.defaultDueDays <= 365
        ? Math.floor(raw.defaultDueDays)
        : DEFAULT_SETTINGS.defaultDueDays,
    mastercardNumber:
      typeof raw.mastercardNumber === 'string' ? raw.mastercardNumber.trim().slice(0, 40) : '',
  };
}

function sanitizeContact(raw: unknown): Contact | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null;
  if (!id || !name) return null;

  const validCats = ['customer', 'supplier', 'personal', 'other'] as const;
  const category = validCats.includes(raw.category as Contact['category'])
    ? (raw.category as Contact['category'])
    : 'customer';

  const now = new Date().toISOString();
  const creditLimit =
    typeof raw.creditLimit === 'number' && Number.isFinite(raw.creditLimit) && raw.creditLimit >= 0
      ? roundMoney(raw.creditLimit)
      : undefined;

  return {
    id,
    name: name.slice(0, 120),
    phone: typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 32) : '',
    category,
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 500) : '',
    creditLimit,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
  };
}

function sanitizeTransaction(raw: unknown): LedgerTransaction | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  const contactId =
    typeof raw.contactId === 'string' && raw.contactId.trim() ? raw.contactId.trim() : null;
  const amount =
    typeof raw.amount === 'number' ? roundMoney(raw.amount) : roundMoney(Number(raw.amount));
  if (!id || !contactId || !Number.isFinite(amount) || amount <= 0) return null;

  const type = raw.type === 'credit' ? 'credit' : raw.type === 'debit' ? 'debit' : null;
  if (!type) return null;

  const rawMethod = typeof raw.paymentMethod === 'string' ? raw.paymentMethod : '';
  const paymentMethod: LedgerTransaction['paymentMethod'] =
    rawMethod === 'mastercard' ||
    rawMethod === 'bank' ||
    rawMethod === 'wallet' ||
    rawMethod === 'check'
      ? 'mastercard'
      : 'cash';

  const now = new Date().toISOString();
  const dateStr =
    typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
      ? raw.date
      : now.slice(0, 10);
  const dueDate =
    typeof raw.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate)
      ? raw.dueDate
      : undefined;

  const validKinds = [
    'for_you_debt',
    'for_you_payment',
    'on_you_debt',
    'on_you_payment',
    'for_you_installment',
    'on_you_installment',
  ] as const;
  const operationKind = validKinds.includes(
    raw.operationKind as NonNullable<LedgerTransaction['operationKind']>,
  )
    ? (raw.operationKind as NonNullable<LedgerTransaction['operationKind']>)
    : undefined;

  let installment: LedgerTransaction['installment'] = undefined;
  if (isRecord(raw.installment)) {
    const planId = typeof raw.installment.planId === 'string' ? raw.installment.planId.trim() : '';
    const idx = Math.floor(Number(raw.installment.index));
    const total = Math.floor(Number(raw.installment.total));
    if (planId && idx >= 1 && total >= 2 && idx <= total) {
      installment = { planId, index: idx, total };
    }
  }

  return {
    id,
    contactId,
    type,
    amount,
    description:
      typeof raw.description === 'string' ? raw.description.trim().slice(0, 240) : 'عملية مالية',
    date: dateStr,
    dueDate,
    paymentMethod,
    operationKind,
    installment,
    reference:
      typeof raw.reference === 'string' && raw.reference.trim()
        ? raw.reference.trim().slice(0, 60)
        : undefined,
    notes:
      typeof raw.notes === 'string' && raw.notes.trim()
        ? raw.notes.trim().slice(0, 500)
        : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
  };
}

export function validateAndNormalizeDatabase(raw: unknown): LedgerDatabase | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.contacts) || !Array.isArray(raw.transactions)) return null;

  const contacts: Contact[] = [];
  const contactIds = new Set<string>();
  for (const item of raw.contacts) {
    const clean = sanitizeContact(item);
    if (clean && !contactIds.has(clean.id)) {
      contactIds.add(clean.id);
      contacts.push(clean);
    }
  }

  const transactions: LedgerTransaction[] = [];
  const txIds = new Set<string>();
  for (const item of raw.transactions) {
    const clean = sanitizeTransaction(item);
    if (clean && !txIds.has(clean.id)) {
      txIds.add(clean.id);
      transactions.push(clean);
    }
  }

  return {
    schemaVersion: DB_VERSION,
    contacts,
    transactions,
    settings: sanitizeSettings(raw.settings),
    lastSavedAt:
      typeof raw.lastSavedAt === 'string' ? raw.lastSavedAt : new Date().toISOString(),
    initialized: true,
  };
}

function openIndexedDB(dbName: string): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;

        // Keep legacy store if upgrading from v1 so we can migrate safely
        if (!db.objectStoreNames.contains(STORE_LEGACY_MAIN)) {
          db.createObjectStore(STORE_LEGACY_MAIN);
        }

        // Normalized high-capacity stores with indexes for fast queries at scale
        if (!db.objectStoreNames.contains(STORE_CONTACTS)) {
          const cs = db.createObjectStore(STORE_CONTACTS, { keyPath: 'id' });
          cs.createIndex('byCategory', 'category', { unique: false });
          cs.createIndex('byUpdatedAt', 'updatedAt', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_TRANSACTIONS)) {
          const ts = db.createObjectStore(STORE_TRANSACTIONS, { keyPath: 'id' });
          ts.createIndex('byContactId', 'contactId', { unique: false });
          ts.createIndex('byDate', 'date', { unique: false });
          ts.createIndex('byType', 'type', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }

        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbReadAllFromStore<T>(store: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
    req.onerror = () => resolve([]);
  });
}

function idbGetKey<T>(store: IDBObjectStore, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve) => {
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => resolve(undefined);
  });
}

async function idbGetNormalizedByName(
  dbName: string,
  persistLegacyUpgrade = true,
): Promise<{ data: LedgerDatabase | null; migratedFromV1: boolean }> {
  const db = await openIndexedDB(dbName);
  if (!db) return { data: null, migratedFromV1: false };

  try {
    const stores = [STORE_META, STORE_CONTACTS, STORE_TRANSACTIONS, STORE_LEGACY_MAIN];
    const tx = db.transaction(stores, 'readonly');
    const metaStore = tx.objectStore(STORE_META);
    const contactsStore = tx.objectStore(STORE_CONTACTS);
    const txStore = tx.objectStore(STORE_TRANSACTIONS);
    const legacyStore = tx.objectStore(STORE_LEGACY_MAIN);

    const [meta, contacts, transactions, legacyRaw] = await Promise.all([
      idbGetKey<StoredMetaState>(metaStore, META_KEY_STATE),
      idbReadAllFromStore<Contact>(contactsStore),
      idbReadAllFromStore<LedgerTransaction>(txStore),
      idbGetKey<unknown>(legacyStore, MAIN_KEY),
    ]);

    db.close();

    if (meta && meta.initialized) {
      const normalized = validateAndNormalizeDatabase({
        schemaVersion: DB_VERSION,
        contacts,
        transactions,
        settings: meta.settings,
        lastSavedAt: meta.lastSavedAt,
        initialized: true,
      });
      return { data: normalized, migratedFromV1: false };
    }

    if (legacyRaw) {
      const migrated = validateAndNormalizeDatabase(legacyRaw);
      if (migrated) {
        if (persistLegacyUpgrade) {
          await idbPutNormalizedByName(dbName, migrated);
        }
        return { data: migrated, migratedFromV1: true };
      }
    }

    return { data: null, migratedFromV1: false };
  } catch {
    db.close();
    return { data: null, migratedFromV1: false };
  }
}

async function idbPutNormalizedByName(dbName: string, data: LedgerDatabase): Promise<boolean> {
  const db = await openIndexedDB(dbName);
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(
        [STORE_CONTACTS, STORE_TRANSACTIONS, STORE_META],
        'readwrite',
      );
      const contactsStore = tx.objectStore(STORE_CONTACTS);
      const txStore = tx.objectStore(STORE_TRANSACTIONS);
      const metaStore = tx.objectStore(STORE_META);

      // Keep normalized stores synchronized in a single atomic IndexedDB transaction
      contactsStore.clear();
      for (const contact of data.contacts) {
        contactsStore.put(contact);
      }

      txStore.clear();
      for (const item of data.transactions) {
        txStore.put(item);
      }

      const metaState: StoredMetaState = {
        schemaVersion: DB_VERSION,
        settings: data.settings,
        lastSavedAt: data.lastSavedAt,
        initialized: true,
      };
      metaStore.put(metaState, META_KEY_STATE);

      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function idbGetSnapshotsByName(dbName: string): Promise<RecoverySnapshot[]> {
  const db = await openIndexedDB(dbName);
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.getAll();
      req.onsuccess = () => {
        db.close();
        const items = Array.isArray(req.result) ? (req.result as RecoverySnapshot[]) : [];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function idbSaveSnapshotsByName(
  dbName: string,
  snapshots: RecoverySnapshot[],
): Promise<boolean> {
  const db = await openIndexedDB(dbName);
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      store.clear();
      for (const snap of snapshots.slice(0, MAX_SNAPSHOTS)) {
        store.put(snap);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

function lsGetMainByKey(mirrorKey: string): LedgerDatabase | null {
  try {
    const raw = window.localStorage.getItem(mirrorKey);
    if (!raw) return null;
    return validateAndNormalizeDatabase(JSON.parse(raw));
  } catch {
    return null;
  }
}

function lsPutMainByKey(
  mirrorKey: string,
  data: LedgerDatabase,
): { saved: boolean; skippedDueToSize: boolean } {
  try {
    const serialized = JSON.stringify(data);
    const bytes = new Blob([serialized]).size;
    if (bytes > LS_SAFE_LIMIT_BYTES) {
      // Protect against localStorage ~5MB limit while IndexedDB continues holding full dataset
      return { saved: false, skippedDueToSize: true };
    }
    window.localStorage.setItem(mirrorKey, serialized);
    return { saved: true, skippedDueToSize: false };
  } catch {
    return { saved: false, skippedDueToSize: true };
  }
}

function lsGetSnapshotsByKey(snapshotsKey: string): RecoverySnapshot[] {
  try {
    const raw = window.localStorage.getItem(snapshotsKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a: RecoverySnapshot, b: RecoverySnapshot) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  } catch {
    return [];
  }
}

function lsPutSnapshotsByKey(snapshotsKey: string, snapshots: RecoverySnapshot[]): void {
  try {
    const compact = snapshots.slice(0, 2);
    const raw = JSON.stringify(compact);
    if (raw.length < LS_SAFE_LIMIT_BYTES / 2) {
      window.localStorage.setItem(snapshotsKey, raw);
    }
  } catch {
    // Ignore localStorage quota error for secondary snapshot mirror
  }
}

export function isOpfsSupported(): boolean {
  return isOpfsVaultSupported();
}

async function loadOpfsBackupByFilename(filename: string): Promise<LedgerDatabase | null> {
  return loadOpfsVaultLayer(filename, validateAndNormalizeDatabase);
}

export async function saveOpfsBackup(
  data: LedgerDatabase,
  scopeKey?: string | null,
): Promise<boolean> {
  const safeScope = normalizeStorageScope(scopeKey);
  cancelScheduledEmbeddedVaultSync(safeScope);
  const res = await saveEmbeddedVaultLayers(data, safeScope, getScopedOpfsFilename(safeScope));
  return res.opfsSaved || res.cacheSaved;
}

export async function saveEmbeddedVault(
  data: LedgerDatabase,
  scopeKey?: string | null,
): Promise<EmbeddedVaultWriteResult> {
  const safeScope = normalizeStorageScope(scopeKey);
  cancelScheduledEmbeddedVaultSync(safeScope);
  return saveEmbeddedVaultLayers(data, safeScope, getScopedOpfsFilename(safeScope));
}

export async function loadOpfsBackup(scopeKey?: string | null): Promise<LedgerDatabase | null> {
  const safeScope = normalizeStorageScope(scopeKey);
  const { data } = await loadEmbeddedVaultLayers(
    safeScope,
    getScopedOpfsFilename(safeScope),
    validateAndNormalizeDatabase,
  );
  return data;
}

export async function loadEmbeddedVault(
  scopeKey?: string | null,
): Promise<{ data: LedgerDatabase | null; source: 'opfs' | 'cache' | null }> {
  const safeScope = normalizeStorageScope(scopeKey);
  return loadEmbeddedVaultLayers(
    safeScope,
    getScopedOpfsFilename(safeScope),
    validateAndNormalizeDatabase,
  );
}

export async function getStoragePersistenceStatus(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      return await navigator.storage.persisted();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return false;
    }
    if (navigator.storage.persisted) {
      const alreadyPersisted = await navigator.storage.persisted();
      if (alreadyPersisted) return true;
    }
    if (navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore restricted browser/iframe contexts
  }
  return false;
}

export async function getBrowserStorageEstimate(): Promise<{
  usage: number | null;
  quota: number | null;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usage: typeof est.usage === 'number' ? est.usage : null,
        quota: typeof est.quota === 'number' ? est.quota : null,
      };
    }
  } catch {
    // ignore
  }
  return { usage: null, quota: null };
}

function broadcastUpdate(lastSavedAt: string, scope: string): void {
  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'updated', lastSavedAt, scope });
      ch.close();
    }
  } catch {
    // Ignore if unavailable
  }
}

export function subscribeToCrossTabUpdates(
  onUpdate: () => void,
  scopeKey?: string | null,
): () => void {
  const safeScope = normalizeStorageScope(scopeKey);
  const mirrorKey = getScopedMirrorKey(safeScope);
  let channel: BroadcastChannel | null = null;
  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event.data?.type === 'updated' && event.data?.scope === safeScope) {
          onUpdate();
        }
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === mirrorKey) onUpdate();
  };
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    try {
      channel?.close();
    } catch {
      // ignore
    }
  };
}

/**
 * Checks whether an unscoped legacy database exists (IndexedDB, localStorage, or OPFS).
 * Copies it non-destructively into the requested scope once, guarded by LEGACY_MIGRATION_FLAG_KEY.
 */
async function tryMigrateLegacyDatabaseIntoScope(
  safeScope: string,
): Promise<{ data: LedgerDatabase | null; snapshotsMigrated: boolean }> {
  try {
    if (window.localStorage.getItem(LEGACY_MIGRATION_FLAG_KEY)) {
      return { data: null, snapshotsMigrated: false };
    }
  } catch {
    return { data: null, snapshotsMigrated: false };
  }

  const candidates: LedgerDatabase[] = [];

  const legacyLs = lsGetMainByKey(LEGACY_LS_MIRROR_KEY);
  if (legacyLs) candidates.push(legacyLs);

  // Only probe legacy IndexedDB if the browser already created it or legacy LS exists
  let legacyIdbExists = Boolean(legacyLs);
  if (!legacyIdbExists && typeof window !== 'undefined' && 'indexedDB' in window) {
    const idbApi = window.indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof idbApi.databases === 'function') {
      try {
        const dbs = await idbApi.databases();
        legacyIdbExists = dbs.some((d) => d?.name === LEGACY_DB_NAME);
      } catch {
        legacyIdbExists = true;
      }
    } else {
      legacyIdbExists = true;
    }
  }

  if (legacyIdbExists) {
    const { data: legacyIdb } = await idbGetNormalizedByName(LEGACY_DB_NAME, false);
    if (legacyIdb) candidates.push(legacyIdb);
  }

  const legacyOpfs = await loadOpfsBackupByFilename(LEGACY_OPFS_BACKUP_FILENAME);
  if (legacyOpfs) candidates.push(legacyOpfs);

  let snapshotsMigrated = false;
  if (candidates.length > 0) {
    candidates.sort((a, b) => (b.lastSavedAt || '').localeCompare(a.lastSavedAt || ''));
    const newest = candidates[0];
    const targetDbName = getScopedDbName(safeScope);
    const targetMirrorKey = getScopedMirrorKey(safeScope);
    const targetSnapsKey = getScopedSnapshotsKey(safeScope);

    await idbPutNormalizedByName(targetDbName, newest);
    lsPutMainByKey(targetMirrorKey, newest);

    // Copy any legacy recovery snapshots non-destructively as well
    const legacySnaps = legacyIdbExists
      ? await idbGetSnapshotsByName(LEGACY_DB_NAME)
      : [];
    const fallbackLsSnaps = legacySnaps.length > 0 ? legacySnaps : lsGetSnapshotsByKey(LEGACY_LS_SNAPSHOTS_KEY);
    if (fallbackLsSnaps.length > 0) {
      await idbSaveSnapshotsByName(targetDbName, fallbackLsSnaps);
      lsPutSnapshotsByKey(targetSnapsKey, fallbackLsSnaps);
      snapshotsMigrated = true;
    }

    try {
      window.localStorage.setItem(LEGACY_MIGRATION_FLAG_KEY, safeScope);
    } catch {
      // ignore storage quota errors
    }
    return { data: newest, snapshotsMigrated };
  }

  // No legacy data found anywhere — mark migration checked so subsequent merchants skip probing
  try {
    window.localStorage.setItem(LEGACY_MIGRATION_FLAG_KEY, safeScope);
  } catch {
    // ignore storage quota errors
  }
  return { data: null, snapshotsMigrated: false };
}

export async function loadLedgerDatabase(
  scopeKey?: string | null,
  options?: LoadDatabaseOptions,
): Promise<{
  data: LedgerDatabase;
  engine: 'indexeddb' | 'localstorage';
  recoveredFromMirror: boolean;
  migratedFromLegacy: boolean;
}> {
  const safeScope = normalizeStorageScope(scopeKey);
  const dbName = getScopedDbName(safeScope);
  const mirrorKey = getScopedMirrorKey(safeScope);
  const opfsFilename = getScopedOpfsFilename(safeScope);

  const [{ data: idbData }, lsData] = await Promise.all([
    idbGetNormalizedByName(dbName),
    Promise.resolve(lsGetMainByKey(mirrorKey)),
  ]);

  if (idbData && lsData) {
    if (lsData.lastSavedAt > idbData.lastSavedAt) {
      await idbPutNormalizedByName(dbName, lsData);
      return {
        data: lsData,
        engine: 'indexeddb',
        recoveredFromMirror: true,
        migratedFromLegacy: false,
      };
    }
    if (idbData.lastSavedAt > lsData.lastSavedAt) {
      lsPutMainByKey(mirrorKey, idbData);
    }
    return {
      data: idbData,
      engine: 'indexeddb',
      recoveredFromMirror: false,
      migratedFromLegacy: false,
    };
  }

  if (idbData) {
    lsPutMainByKey(mirrorKey, idbData);
    scheduleEmbeddedVaultSync(idbData, safeScope, opfsFilename, 1500);
    return {
      data: idbData,
      engine: 'indexeddb',
      recoveredFromMirror: false,
      migratedFromLegacy: false,
    };
  }

  if (lsData) {
    const idbOk = await idbPutNormalizedByName(dbName, lsData);
    scheduleEmbeddedVaultSync(lsData, safeScope, opfsFilename, 1200);
    return {
      data: lsData,
      engine: idbOk ? 'indexeddb' : 'localstorage',
      recoveredFromMirror: true,
      migratedFromLegacy: false,
    };
  }

  // Fallback recovery from embedded vault (OPFS private file or Cache Storage vault)
  const { data: vaultData } = await loadEmbeddedVaultLayers(
    safeScope,
    opfsFilename,
    validateAndNormalizeDatabase,
  );
  if (vaultData) {
    const idbOk = await idbPutNormalizedByName(dbName, vaultData);
    lsPutMainByKey(mirrorKey, vaultData);
    return {
      data: vaultData,
      engine: idbOk ? 'indexeddb' : 'localstorage',
      recoveredFromMirror: true,
      migratedFromLegacy: false,
    };
  }

  // One-time safe migration from legacy unscoped database for eligible owner/primary scope
  if (options?.migrateLegacy) {
    const { data: migrated } = await tryMigrateLegacyDatabaseIntoScope(safeScope);
    if (migrated) {
      return {
        data: migrated,
        engine: 'indexeddb',
        recoveredFromMirror: false,
        migratedFromLegacy: true,
      };
    }
  }

  // Initialize brand-new isolated database for this scope
  const initial = options?.seedSample
    ? createSampleDatabase(
        options.initialSettings
          ? sanitizeSettings({ ...DEFAULT_SETTINGS, ...options.initialSettings })
          : undefined,
      )
    : createEmptyDatabase(options?.initialSettings);
  const idbOk = await idbPutNormalizedByName(dbName, initial);
  lsPutMainByKey(mirrorKey, initial);
  return {
    data: initial,
    engine: idbOk ? 'indexeddb' : 'localstorage',
    recoveredFromMirror: false,
    migratedFromLegacy: false,
  };
}

export async function saveLedgerDatabase(
  data: LedgerDatabase,
  scopeKey?: string | null,
): Promise<{
  savedAt: string;
  primaryEngine: 'indexeddb' | 'localstorage';
  mirrorSynced: boolean;
  mirrorSkippedDueToSize: boolean;
}> {
  const safeScope = normalizeStorageScope(scopeKey);
  const dbName = getScopedDbName(safeScope);
  const mirrorKey = getScopedMirrorKey(safeScope);

  const savedAt = new Date().toISOString();
  const payload: LedgerDatabase = {
    ...data,
    schemaVersion: DB_VERSION,
    lastSavedAt: savedAt,
    initialized: true,
  };

  const [idbOk, lsRes] = await Promise.all([
    idbPutNormalizedByName(dbName, payload),
    Promise.resolve(lsPutMainByKey(mirrorKey, payload)),
  ]);
  scheduleEmbeddedVaultSync(payload, safeScope, getScopedOpfsFilename(safeScope), 400);
  broadcastUpdate(savedAt, safeScope);

  return {
    savedAt,
    primaryEngine: idbOk ? 'indexeddb' : 'localstorage',
    mirrorSynced: idbOk && lsRes.saved,
    mirrorSkippedDueToSize: lsRes.skippedDueToSize,
  };
}

export async function loadSnapshots(scopeKey?: string | null): Promise<RecoverySnapshot[]> {
  const safeScope = normalizeStorageScope(scopeKey);
  const idbList = await idbGetSnapshotsByName(getScopedDbName(safeScope));
  if (idbList.length > 0) return idbList;
  return lsGetSnapshotsByKey(getScopedSnapshotsKey(safeScope));
}

export async function createSnapshot(
  data: LedgerDatabase,
  reason: string,
  scopeKey?: string | null,
): Promise<RecoverySnapshot[]> {
  const safeScope = normalizeStorageScope(scopeKey);
  const existing = await loadSnapshots(safeScope);
  let debit = 0;
  let credit = 0;
  for (const tx of data.transactions) {
    if (tx.type === 'debit') debit += tx.amount;
    else credit += tx.amount;
  }

  const snap: RecoverySnapshot = {
    id: generateId('snap'),
    createdAt: new Date().toISOString(),
    reason,
    contactsCount: data.contacts.length,
    transactionsCount: data.transactions.length,
    netBalance: roundMoney(debit - credit),
    data: JSON.parse(JSON.stringify(data)) as LedgerDatabase,
  };

  const next = [snap, ...existing].slice(0, MAX_SNAPSHOTS);
  await idbSaveSnapshotsByName(getScopedDbName(safeScope), next);
  lsPutSnapshotsByKey(getScopedSnapshotsKey(safeScope), next);
  return next;
}

export async function deleteSnapshot(
  snapshotId: string,
  scopeKey?: string | null,
): Promise<RecoverySnapshot[]> {
  const safeScope = normalizeStorageScope(scopeKey);
  const existing = await loadSnapshots(safeScope);
  const next = existing.filter((s) => s.id !== snapshotId);
  await idbSaveSnapshotsByName(getScopedDbName(safeScope), next);
  lsPutSnapshotsByKey(getScopedSnapshotsKey(safeScope), next);
  return next;
}

export async function runStorageDiagnostics(
  data: LedgerDatabase,
  scopeKey?: string | null,
): Promise<StorageDiagnostics> {
  const safeScope = normalizeStorageScope(scopeKey);
  const dbName = getScopedDbName(safeScope);
  const mirrorKey = getScopedMirrorKey(safeScope);

  const opfsFilename = getScopedOpfsFilename(safeScope);
  const [{ data: idbData }, snapshots, estimate, persisted, vaultStatus] = await Promise.all([
    idbGetNormalizedByName(dbName),
    loadSnapshots(safeScope),
    getBrowserStorageEstimate(),
    getStoragePersistenceStatus(),
    getEmbeddedVaultStatus(safeScope, opfsFilename, validateAndNormalizeDatabase),
  ]);
  const lsData = lsGetMainByKey(mirrorKey);

  const serialized = JSON.stringify(data);
  const bytesUsed = new Blob([serialized]).size;
  const mirrorSkippedDueToSize = bytesUsed > LS_SAFE_LIMIT_BYTES;
  const currentChecksum = computeLedgerChecksum(data);

  const contactIds = new Set(data.contacts.map((c) => c.id));
  let orphanTransactions = 0;
  let invalidAmounts = 0;
  for (const tx of data.transactions) {
    if (!contactIds.has(tx.contactId)) orphanTransactions += 1;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) invalidAmounts += 1;
  }

  const mirrorSynced = mirrorSkippedDueToSize
    ? Boolean(idbData)
    : Boolean(idbData) &&
      Boolean(lsData) &&
      idbData?.lastSavedAt === lsData?.lastSavedAt &&
      idbData?.contacts.length === lsData?.contacts.length &&
      idbData?.transactions.length === lsData?.transactions.length;

  const opfsSynced =
    vaultStatus.opfs.exists &&
    vaultStatus.opfs.valid &&
    vaultStatus.opfs.checksum === currentChecksum;
  const cacheVaultSynced =
    vaultStatus.cache.exists &&
    vaultStatus.cache.valid &&
    vaultStatus.cache.checksum === currentChecksum;

  const memoryLayersActive =
    (idbData ? 1 : 0) +
    (lsData && !mirrorSkippedDueToSize ? 1 : 0) +
    (vaultStatus.opfs.exists && vaultStatus.opfs.valid ? 1 : 0) +
    (vaultStatus.cache.exists && vaultStatus.cache.valid ? 1 : 0);

  return {
    primaryEngine: idbData ? 'indexeddb' : 'localstorage',
    schemaVersion: DB_VERSION,
    normalizedStores: Boolean(idbData),
    mirrorSynced,
    mirrorSkippedDueToSize,
    bytesUsed,
    browserUsageBytes: estimate.usage,
    browserQuotaBytes: estimate.quota,
    targetCapBytes: TARGET_CAPACITY_BYTES,
    persisted,
    opfsSupported: vaultStatus.opfsSupported,
    opfsSynced,
    opfsBytes: vaultStatus.opfs.bytes,
    opfsLastSavedAt: vaultStatus.opfs.savedAt,
    cacheVaultSupported: vaultStatus.cacheSupported,
    cacheVaultSynced,
    integrityChecksum: currentChecksum,
    memoryLayersActive,
    lastSavedAt: data.lastSavedAt || null,
    contactsCount: data.contacts.length,
    transactionsCount: data.transactions.length,
    orphanTransactions,
    invalidAmounts,
    snapshotsCount: snapshots.length,
    cloudProvisionStatus: 'unavailable',
  };
}

export function repairLedgerIntegrity(data: LedgerDatabase): {
  repaired: LedgerDatabase;
  removedOrphans: number;
  removedInvalid: number;
} {
  const contactIds = new Set(data.contacts.map((c) => c.id));
  let removedOrphans = 0;
  let removedInvalid = 0;

  const transactions = data.transactions.filter((tx) => {
    if (!contactIds.has(tx.contactId)) {
      removedOrphans += 1;
      return false;
    }
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) {
      removedInvalid += 1;
      return false;
    }
    return true;
  });

  return {
    repaired: {
      ...data,
      schemaVersion: DB_VERSION,
      transactions,
      lastSavedAt: new Date().toISOString(),
    },
    removedOrphans,
    removedInvalid,
  };
}
