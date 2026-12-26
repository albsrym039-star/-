import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Timestamp,
} from 'firebase/firestore';
import type {
  Contact,
  ContactCategory,
  LedgerDatabase,
  LedgerSettings,
  LedgerTransaction,
  OperationKind,
  PaymentMethod,
  TransactionType,
} from '../types';
import type { MerchantAccount } from './appAuth';
import { DEFAULT_SETTINGS } from './sampleData';
import { db, merchantAuth, developerAuth, normalizeCloudPhone } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  activeFirestore?: Firestore,
): never {
  const isMerchantInstance = activeFirestore && activeFirestore !== db;
  const user = isMerchantInstance
    ? merchantAuth.currentUser
    : developerAuth.currentUser ?? merchantAuth.currentUser;

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isPermissionDeniedError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.toLowerCase().includes('permission-denied') ||
    raw.toLowerCase().includes('insufficient permissions');
}

export function formatCloudErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.toLowerCase().includes('permission-denied') || raw.toLowerCase().includes('insufficient permissions')) {
    return 'تم رفض الصلاحية في قاعدة البيانات. تأكد من تفعيل وتوثيق بريد المطور (albsrym039@gmail.com) في Firebase.';
  }
  if (raw.toLowerCase().includes('offline') || raw.toLowerCase().includes('network')) {
    return 'لا يوجد اتصال بالإنترنت حالياً — تم الحفظ محلياً وسيتم التحديث عند عودة الاتصال.';
  }
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed.error && typeof parsed.error === 'string') {
      return parsed.error;
    }
  } catch {
    // not JSON-encoded
  }
  return raw || fallback;
}

export type MerchantCommandType =
  | 'none'
  | 'force_sync'
  | 'force_logout'
  | 'refresh_app'
  | 'notify';

export type AnnouncementLevel = 'info' | 'warning' | 'success';

export interface AppGlobalConfig {
  id: 'global';
  apkDownloadUrl: string;
  appVersionLabel: string;
  supportWhatsApp: string;
  announcementActive: boolean;
  announcementLevel: AnnouncementLevel;
  announcementText: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  configRevision: number;
  updatedByEmail: string;
  updatedAt: string | null;
}

export interface MerchantCloudRecord {
  id: string;
  authUid?: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  mastercardNumber: string;
  activationCode: string;
  active: boolean;
  createdByEmail: string;
  contactsCount: number;
  transactionsCount: number;
  createdAt: string;
  updatedAt: string;
  lastSyncedAt: string | null;
  lastLoginAt: string | null;
  commandNonce?: number;
  commandType?: MerchantCommandType;
  commandMessage?: string;
  commandAt?: string | null;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_CATEGORIES = new Set<ContactCategory>(['customer', 'supplier', 'personal', 'other']);
const VALID_TX_TYPES = new Set<TransactionType>(['debit', 'credit']);
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['cash', 'mastercard']);
const VALID_OPERATION_KINDS = new Set<OperationKind>([
  'for_you_debt',
  'for_you_payment',
  'on_you_debt',
  'on_you_payment',
  'for_you_installment',
  'on_you_installment',
]);

function safeString(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value : fallback;
  return str.slice(0, maxLen);
}

function safeNumber(value: unknown, min: number, max: number, fallback = 0): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  if (num < min) return min;
  if (num > max) return max;
  return num;
}

function timestampToIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as Timestamp).toDate === 'function') {
    try {
      return (value as Timestamp).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function assertValidDocId(id: string): string {
  const cleaned = sanitizeDocId(id);
  if (!VALID_ID_RE.test(cleaned)) {
    throw new Error(`Invalid Firestore document ID: ${id}`);
  }
  return cleaned;
}

const VALID_COMMAND_TYPES = new Set<MerchantCommandType>([
  'none',
  'force_sync',
  'force_logout',
  'refresh_app',
  'notify',
]);

function mapMerchantDoc(data: DocumentData): MerchantCloudRecord {
  const rawCmd = data.commandType as MerchantCommandType | undefined;
  return {
    id: String(data.id ?? ''),
    authUid: typeof data.authUid === 'string' ? data.authUid : undefined,
    name: typeof data.name === 'string' ? data.name : '',
    phone: typeof data.phone === 'string' ? data.phone : '',
    normalizedPhone: typeof data.normalizedPhone === 'string' ? data.normalizedPhone : '',
    mastercardNumber: typeof data.mastercardNumber === 'string' ? data.mastercardNumber : '',
    activationCode: typeof data.activationCode === 'string' ? data.activationCode : '',
    active: Boolean(data.active),
    createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : '',
    contactsCount: typeof data.contactsCount === 'number' ? data.contactsCount : 0,
    transactionsCount: typeof data.transactionsCount === 'number' ? data.transactionsCount : 0,
    createdAt: timestampToIso(data.createdAt) ?? new Date().toISOString(),
    updatedAt: timestampToIso(data.updatedAt) ?? new Date().toISOString(),
    lastSyncedAt: timestampToIso(data.lastSyncedAt),
    lastLoginAt: timestampToIso(data.lastLoginAt),
    commandNonce: typeof data.commandNonce === 'number' ? data.commandNonce : undefined,
    commandType: rawCmd && VALID_COMMAND_TYPES.has(rawCmd) ? rawCmd : undefined,
    commandMessage: typeof data.commandMessage === 'string' ? data.commandMessage : undefined,
    commandAt: timestampToIso(data.commandAt),
  };
}

function serializeContactForFirestore(
  merchantId: string,
  contact: Contact,
): Record<string, unknown> {
  const id = assertValidDocId(contact.id);
  const name = safeString(contact.name.trim(), 160) || 'عميل';
  const category: ContactCategory = VALID_CATEGORIES.has(contact.category)
    ? contact.category
    : 'customer';
  const payload: Record<string, unknown> = {
    id,
    merchantId,
    name,
    phone: safeString(contact.phone, 40),
    category,
    notes: safeString(contact.notes, 2000),
    clientCreatedAt: safeString(contact.createdAt, 64, new Date().toISOString()),
    clientUpdatedAt: safeString(contact.updatedAt, 64, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };
  if (typeof contact.creditLimit === 'number' && Number.isFinite(contact.creditLimit) && contact.creditLimit >= 0) {
    payload.creditLimit = safeNumber(contact.creditLimit, 0, 1_000_000_000_000);
  }
  return payload;
}

function deserializeContactFromFirestore(data: DocumentData): Contact {
  const now = new Date().toISOString();
  const category: ContactCategory = VALID_CATEGORIES.has(data.category as ContactCategory)
    ? (data.category as ContactCategory)
    : 'customer';
  const contact: Contact = {
    id: String(data.id ?? ''),
    name: typeof data.name === 'string' && data.name.trim() ? data.name : 'عميل',
    phone: typeof data.phone === 'string' ? data.phone : '',
    category,
    notes: typeof data.notes === 'string' ? data.notes : '',
    createdAt: typeof data.clientCreatedAt === 'string' ? data.clientCreatedAt : now,
    updatedAt: typeof data.clientUpdatedAt === 'string' ? data.clientUpdatedAt : now,
  };
  if (typeof data.creditLimit === 'number' && Number.isFinite(data.creditLimit)) {
    contact.creditLimit = data.creditLimit;
  }
  return contact;
}

function serializeTransactionForFirestore(
  merchantId: string,
  tx: LedgerTransaction,
): Record<string, unknown> {
  const id = assertValidDocId(tx.id);
  const contactId = assertValidDocId(tx.contactId);
  const type: TransactionType = VALID_TX_TYPES.has(tx.type) ? tx.type : 'debit';
  const paymentMethod: PaymentMethod = VALID_PAYMENT_METHODS.has(tx.paymentMethod)
    ? tx.paymentMethod
    : 'cash';

  const payload: Record<string, unknown> = {
    id,
    merchantId,
    contactId,
    type,
    amount: safeNumber(tx.amount, 0, 1_000_000_000_000),
    description: safeString(tx.description, 1000),
    date: safeString(tx.date, 32),
    paymentMethod,
    clientCreatedAt: safeString(tx.createdAt, 64, new Date().toISOString()),
    clientUpdatedAt: safeString(tx.updatedAt, 64, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };

  if (tx.dueDate) {
    payload.dueDate = safeString(tx.dueDate, 32);
  }
  if (tx.operationKind && VALID_OPERATION_KINDS.has(tx.operationKind)) {
    payload.operationKind = tx.operationKind;
  }
  if (tx.installment && tx.installment.planId) {
    payload.installment = {
      planId: safeString(tx.installment.planId, 128),
      index: Math.round(safeNumber(tx.installment.index, 1, 1000, 1)),
      total: Math.round(safeNumber(tx.installment.total, 1, 1000, 1)),
    };
  }
  if (tx.reference) {
    payload.reference = safeString(tx.reference, 200);
  }
  if (tx.notes) {
    payload.notes = safeString(tx.notes, 2000);
  }
  return payload;
}

function deserializeTransactionFromFirestore(data: DocumentData): LedgerTransaction {
  const now = new Date().toISOString();
  const type: TransactionType = VALID_TX_TYPES.has(data.type as TransactionType)
    ? (data.type as TransactionType)
    : 'debit';
  const paymentMethod: PaymentMethod = VALID_PAYMENT_METHODS.has(data.paymentMethod as PaymentMethod)
    ? (data.paymentMethod as PaymentMethod)
    : 'cash';

  const tx: LedgerTransaction = {
    id: String(data.id ?? ''),
    contactId: String(data.contactId ?? ''),
    type,
    amount: typeof data.amount === 'number' && Number.isFinite(data.amount) ? data.amount : 0,
    description: typeof data.description === 'string' ? data.description : '',
    date: typeof data.date === 'string' ? data.date : now.slice(0, 10),
    paymentMethod,
    createdAt: typeof data.clientCreatedAt === 'string' ? data.clientCreatedAt : now,
    updatedAt: typeof data.clientUpdatedAt === 'string' ? data.clientUpdatedAt : now,
  };
  if (typeof data.dueDate === 'string' && data.dueDate) {
    tx.dueDate = data.dueDate;
  }
  if (data.operationKind && VALID_OPERATION_KINDS.has(data.operationKind as OperationKind)) {
    tx.operationKind = data.operationKind as OperationKind;
  }
  if (data.installment && typeof data.installment === 'object') {
    const inst = data.installment as { planId?: unknown; index?: unknown; total?: unknown };
    if (typeof inst.planId === 'string' && inst.planId) {
      tx.installment = {
        planId: inst.planId,
        index: typeof inst.index === 'number' ? inst.index : 1,
        total: typeof inst.total === 'number' ? inst.total : 1,
      };
    }
  }
  if (typeof data.reference === 'string' && data.reference) {
    tx.reference = data.reference;
  }
  if (typeof data.notes === 'string' && data.notes) {
    tx.notes = data.notes;
  }
  return tx;
}

function serializeSettingsForFirestore(
  merchantId: string,
  settings: LedgerSettings,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    merchantId,
    businessName: safeString(settings.businessName, 200),
    ownerName: safeString(settings.ownerName, 160),
    businessPhone: safeString(settings.businessPhone, 40),
    businessAddress: safeString(settings.businessAddress, 400),
    currencyCode: safeString(settings.currencyCode, 16, 'IQD'),
    currencySymbol: safeString(settings.currencySymbol, 16, 'د.ع'),
    theme: settings.theme === 'light' ? 'light' : 'dark',
    defaultDueDays: Math.round(safeNumber(settings.defaultDueDays, 0, 3650, 30)),
    mastercardNumber: safeString(settings.mastercardNumber ?? '', 10),
    reminderTemplate: safeString(settings.reminderTemplate, 2000),
    updatedAt: serverTimestamp(),
  };

  const optionalTemplates: { key: keyof LedgerSettings; max: number }[] = [
    { key: 'smsReminderTemplate', max: 1000 },
    { key: 'dueReminderTemplate', max: 2000 },
    { key: 'smsDueReminderTemplate', max: 1000 },
    { key: 'paymentReceivedTemplate', max: 2000 },
    { key: 'smsPaymentReceivedTemplate', max: 1000 },
    { key: 'paymentSentTemplate', max: 2000 },
    { key: 'smsPaymentSentTemplate', max: 1000 },
    { key: 'newDebtOnYouTemplate', max: 2000 },
    { key: 'smsNewDebtOnYouTemplate', max: 1000 },
  ];
  for (const item of optionalTemplates) {
    const val = settings[item.key];
    if (typeof val === 'string') {
      payload[item.key] = safeString(val, item.max);
    }
  }
  return payload;
}

function deserializeSettingsFromFirestore(data: DocumentData): LedgerSettings {
  return {
    ...DEFAULT_SETTINGS,
    businessName: typeof data.businessName === 'string' ? data.businessName : DEFAULT_SETTINGS.businessName,
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : '',
    businessPhone: typeof data.businessPhone === 'string' ? data.businessPhone : '',
    businessAddress: typeof data.businessAddress === 'string' ? data.businessAddress : '',
    currencyCode: typeof data.currencyCode === 'string' ? data.currencyCode : DEFAULT_SETTINGS.currencyCode,
    currencySymbol: typeof data.currencySymbol === 'string' ? data.currencySymbol : DEFAULT_SETTINGS.currencySymbol,
    theme: data.theme === 'light' ? 'light' : 'dark',
    defaultDueDays: typeof data.defaultDueDays === 'number' ? data.defaultDueDays : DEFAULT_SETTINGS.defaultDueDays,
    mastercardNumber: typeof data.mastercardNumber === 'string' ? data.mastercardNumber : '',
    reminderTemplate: typeof data.reminderTemplate === 'string' ? data.reminderTemplate : DEFAULT_SETTINGS.reminderTemplate,
    smsReminderTemplate: typeof data.smsReminderTemplate === 'string' ? data.smsReminderTemplate : undefined,
    dueReminderTemplate: typeof data.dueReminderTemplate === 'string' ? data.dueReminderTemplate : DEFAULT_SETTINGS.dueReminderTemplate,
    smsDueReminderTemplate: typeof data.smsDueReminderTemplate === 'string' ? data.smsDueReminderTemplate : undefined,
    paymentReceivedTemplate: typeof data.paymentReceivedTemplate === 'string' ? data.paymentReceivedTemplate : DEFAULT_SETTINGS.paymentReceivedTemplate,
    smsPaymentReceivedTemplate: typeof data.smsPaymentReceivedTemplate === 'string' ? data.smsPaymentReceivedTemplate : undefined,
    paymentSentTemplate: typeof data.paymentSentTemplate === 'string' ? data.paymentSentTemplate : DEFAULT_SETTINGS.paymentSentTemplate,
    smsPaymentSentTemplate: typeof data.smsPaymentSentTemplate === 'string' ? data.smsPaymentSentTemplate : undefined,
    newDebtOnYouTemplate: typeof data.newDebtOnYouTemplate === 'string' ? data.newDebtOnYouTemplate : DEFAULT_SETTINGS.newDebtOnYouTemplate,
    smsNewDebtOnYouTemplate: typeof data.smsNewDebtOnYouTemplate === 'string' ? data.smsNewDebtOnYouTemplate : undefined,
  };
}

// ---------- Developer Operations (bound to developerApp / db) ----------

export async function provisionMerchantInFirestore(
  merchant: MerchantAccount,
  authUid: string,
  developerEmail: string,
): Promise<void> {
  const merchantId = assertValidDocId(merchant.id);
  const normalizedPhone = normalizeCloudPhone(merchant.phone);
  if (normalizedPhone.length < 6) {
    throw new Error('رقم هاتف التاجر قصير جداً.');
  }

  const ref = doc(db, 'merchants', merchantId);
  const path = `merchants/${merchantId}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        authUid,
        name: safeString(merchant.name, 120),
        phone: safeString(merchant.phone, 32),
        normalizedPhone: safeString(normalizedPhone, 32),
        mastercardNumber: safeString(merchant.mastercardNumber, 10),
        activationCode: safeString(merchant.activationCode, 40),
        active: Boolean(merchant.active),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: merchantId,
        authUid,
        name: safeString(merchant.name, 120),
        phone: safeString(merchant.phone, 32),
        normalizedPhone: safeString(normalizedPhone, 32),
        mastercardNumber: safeString(merchant.mastercardNumber, 10),
        activationCode: safeString(merchant.activationCode, 40),
        active: Boolean(merchant.active),
        createdByEmail: safeString(developerEmail, 200),
        contactsCount: 0,
        transactionsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, snapSafeOp(error), path, db);
  }
}

function snapSafeOp(_error: unknown): OperationType {
  return OperationType.WRITE;
}

export async function listMerchantsFromFirestore(): Promise<MerchantCloudRecord[]> {
  const path = 'merchants';
  try {
    const q = query(collection(db, 'merchants'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapMerchantDoc(d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, db);
  }
}

export async function setMerchantActiveInFirestore(
  merchantId: string,
  active: boolean,
): Promise<void> {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  try {
    await updateDoc(doc(db, 'merchants', id), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, db);
  }
}

export async function updateMerchantCodeInFirestore(
  merchantId: string,
  activationCode: string,
): Promise<void> {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  try {
    await updateDoc(doc(db, 'merchants', id), {
      activationCode: safeString(activationCode, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, db);
  }
}

async function deleteSubcollectionInBatches(
  parentPath: string,
  activeDb: Firestore,
): Promise<void> {
  const PAGE_SIZE = 300;
  // Bounded loop: up to 50 pages (15,000 docs) to avoid runaway client operations.
  for (let page = 0; page < 50; page += 1) {
    const snap = await getDocs(query(collection(activeDb, parentPath), limit(PAGE_SIZE)));
    if (snap.empty) break;
    const batch = writeBatch(activeDb);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
    if (snap.size < PAGE_SIZE) break;
  }
}

export async function deleteMerchantFromFirestore(merchantId: string): Promise<void> {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  try {
    await deleteSubcollectionInBatches(`merchants/${id}/contacts`, db);
    await deleteSubcollectionInBatches(`merchants/${id}/transactions`, db);
    try {
      await deleteDoc(doc(db, 'merchants', id, 'meta', 'settings'));
    } catch {
      // meta/settings may not exist yet
    }
    await deleteDoc(doc(db, 'merchants', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, db);
  }
}

// ---------- Merchant & Shared Operations ----------

export async function findMerchantByAuthUid(
  authUid: string,
  activeDb: Firestore,
): Promise<MerchantCloudRecord | null> {
  const path = 'merchants';
  try {
    const q = query(
      collection(activeDb, 'merchants'),
      where('authUid', '==', authUid),
      limit(1),
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return mapMerchantDoc(snap.docs[0].data());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, activeDb);
  }
}

export async function touchMerchantLogin(
  merchantId: string,
  activeDb: Firestore,
): Promise<void> {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  try {
    await updateDoc(doc(activeDb, 'merchants', id), {
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, activeDb);
  }
}

async function fetchAllPaginated(
  colPath: string,
  activeDb: Firestore,
): Promise<DocumentData[]> {
  const PAGE_SIZE = 500;
  const rows: DocumentData[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  for (let page = 0; page < 200; page += 1) {
    const q: Query<DocumentData> = lastDoc
      ? query(collection(activeDb, colPath), startAfter(lastDoc), limit(PAGE_SIZE))
      : query(collection(activeDb, colPath), limit(PAGE_SIZE));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) break;
    for (const d of snap.docs) {
      rows.push(d.data());
    }
    if (snap.size < PAGE_SIZE) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }
  return rows;
}

export interface LoadedMerchantCloudLedger {
  merchant: MerchantCloudRecord | null;
  contacts: Contact[];
  transactions: LedgerTransaction[];
  settings: LedgerSettings | null;
}

export async function loadMerchantLedgerFromFirestore(
  merchantId: string,
  activeDb: Firestore,
): Promise<LoadedMerchantCloudLedger> {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  try {
    const [merchantSnap, rawContacts, rawTxs, settingsSnap] = await Promise.all([
      getDoc(doc(activeDb, 'merchants', id)),
      fetchAllPaginated(`merchants/${id}/contacts`, activeDb),
      fetchAllPaginated(`merchants/${id}/transactions`, activeDb),
      getDoc(doc(activeDb, 'merchants', id, 'meta', 'settings')),
    ]);

    return {
      merchant: merchantSnap.exists() ? mapMerchantDoc(merchantSnap.data()) : null,
      contacts: rawContacts.map(deserializeContactFromFirestore),
      transactions: rawTxs.map(deserializeTransactionFromFirestore),
      settings: settingsSnap.exists() ? deserializeSettingsFromFirestore(settingsSnap.data()) : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path, activeDb);
  }
}

interface PendingBatchOp {
  kind: 'set' | 'delete';
  path: [string, ...string[]];
  data?: Record<string, unknown>;
}

async function commitOpsInChunks(ops: PendingBatchOp[], activeDb: Firestore): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(activeDb);
    for (const op of chunk) {
      const ref = doc(activeDb, ...op.path);
      if (op.kind === 'delete') {
        batch.delete(ref);
      } else if (op.data) {
        batch.set(ref, op.data);
      }
    }
    await batch.commit();
  }
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * Diffs prevDb vs nextDb and writes only created/modified/deleted contacts, transactions,
 * and changed settings in bounded batches. Skips network writes completely on no-op changes.
 */
export async function syncMerchantLedgerDiffToFirestore(
  merchantId: string,
  prevDb: LedgerDatabase | null,
  nextDb: LedgerDatabase,
  activeDb: Firestore,
): Promise<{ wroteCount: number }> {
  const id = assertValidDocId(merchantId);
  const ops: PendingBatchOp[] = [];

  const prevContacts = new Map<string, Contact>();
  if (prevDb) {
    for (const c of prevDb.contacts) prevContacts.set(c.id, c);
  }
  const nextContactIds = new Set<string>();
  for (const c of nextDb.contacts) {
    const cid = assertValidDocId(c.id);
    nextContactIds.add(c.id);
    const prev = prevContacts.get(c.id);
    if (!prev || prev.updatedAt !== c.updatedAt || stableJson(prev) !== stableJson(c)) {
      ops.push({
        kind: 'set',
        path: ['merchants', id, 'contacts', cid],
        data: serializeContactForFirestore(id, c),
      });
    }
  }
  if (prevDb) {
    for (const c of prevDb.contacts) {
      if (!nextContactIds.has(c.id)) {
        ops.push({
          kind: 'delete',
          path: ['merchants', id, 'contacts', assertValidDocId(c.id)],
        });
      }
    }
  }

  const prevTxs = new Map<string, LedgerTransaction>();
  if (prevDb) {
    for (const tx of prevDb.transactions) prevTxs.set(tx.id, tx);
  }
  const nextTxIds = new Set<string>();
  for (const tx of nextDb.transactions) {
    const tid = assertValidDocId(tx.id);
    nextTxIds.add(tx.id);
    const prev = prevTxs.get(tx.id);
    if (!prev || prev.updatedAt !== tx.updatedAt || stableJson(prev) !== stableJson(tx)) {
      ops.push({
        kind: 'set',
        path: ['merchants', id, 'transactions', tid],
        data: serializeTransactionForFirestore(id, tx),
      });
    }
  }
  if (prevDb) {
    for (const tx of prevDb.transactions) {
      if (!nextTxIds.has(tx.id)) {
        ops.push({
          kind: 'delete',
          path: ['merchants', id, 'transactions', assertValidDocId(tx.id)],
        });
      }
    }
  }

  const settingsChanged = !prevDb || stableJson(prevDb.settings) !== stableJson(nextDb.settings);
  if (settingsChanged) {
    ops.push({
      kind: 'set',
      path: ['merchants', id, 'meta', 'settings'],
      data: serializeSettingsForFirestore(id, nextDb.settings),
    });
  }

  if (ops.length === 0) {
    return { wroteCount: 0 };
  }

  const path = `merchants/${id}`;
  try {
    await commitOpsInChunks(ops, activeDb);
    await updateDoc(doc(activeDb, 'merchants', id), {
      contactsCount: nextDb.contacts.length,
      transactionsCount: nextDb.transactions.length,
      lastSyncedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { wroteCount: ops.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, activeDb);
  }
}

/**
 * Merges cloud contacts/transactions into local ledger preferring newer client updatedAt timestamps.
 */
export function mergeCloudLedgerIntoLocal(
  local: LedgerDatabase,
  cloud: LoadedMerchantCloudLedger,
): { merged: LedgerDatabase; changed: boolean } {
  let changed = false;

  const contactMap = new Map<string, Contact>();
  for (const c of local.contacts) {
    contactMap.set(c.id, c);
  }
  for (const c of cloud.contacts) {
    const existing = contactMap.get(c.id);
    if (!existing) {
      contactMap.set(c.id, c);
      changed = true;
    } else if (c.updatedAt && existing.updatedAt && c.updatedAt > existing.updatedAt) {
      contactMap.set(c.id, c);
      changed = true;
    }
  }

  const txMap = new Map<string, LedgerTransaction>();
  for (const tx of local.transactions) {
    txMap.set(tx.id, tx);
  }
  for (const tx of cloud.transactions) {
    const existing = txMap.get(tx.id);
    if (!existing) {
      txMap.set(tx.id, tx);
      changed = true;
    } else if (tx.updatedAt && existing.updatedAt && tx.updatedAt > existing.updatedAt) {
      txMap.set(tx.id, tx);
      changed = true;
    }
  }

  const localIsEmpty = local.contacts.length === 0 && local.transactions.length === 0;
  let nextSettings = local.settings;
  if (localIsEmpty && cloud.settings) {
    nextSettings = cloud.settings;
    changed = true;
  }

  if (!changed) {
    return { merged: local, changed: false };
  }

  return {
    merged: {
      ...local,
      contacts: Array.from(contactMap.values()),
      transactions: Array.from(txMap.values()),
      settings: nextSettings,
      lastSavedAt: new Date().toISOString(),
    },
    changed: true,
  };
}

// ---------- Global Developer Broadcast Config & Live Merchant Commands ----------

const GLOBAL_APP_CONFIG_CACHE_KEY = 'smart_debt_global_config_v1';
const DEFAULT_SUPPORT_WHATSAPP = '9647806781156';
const DEFAULT_APK_URL =
  'https://github.com/albsrym039-star/-/releases/download/latest/smart-debt-ledger.apk';

export const DEFAULT_GLOBAL_APP_CONFIG: AppGlobalConfig = {
  id: 'global',
  apkDownloadUrl: DEFAULT_APK_URL,
  appVersionLabel: '1.0.0',
  supportWhatsApp: DEFAULT_SUPPORT_WHATSAPP,
  announcementActive: false,
  announcementLevel: 'info',
  announcementText: '',
  maintenanceMode: false,
  maintenanceMessage: 'يتم حالياً إجراء تحديث سريع للنظام من قبل المطور. يرجى المحاولة بعد قليل.',
  configRevision: 0,
  updatedByEmail: '',
  updatedAt: null,
};

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  return /^https?:\/\/.+/.test(trimmed) ? trimmed : '';
}

function mapAppConfigDoc(data: DocumentData): AppGlobalConfig {
  const level: AnnouncementLevel =
    data.announcementLevel === 'warning' || data.announcementLevel === 'success'
      ? data.announcementLevel
      : 'info';
  return {
    id: 'global',
    apkDownloadUrl: sanitizeHttpUrl(data.apkDownloadUrl),
    appVersionLabel: safeString(data.appVersionLabel, 40, DEFAULT_GLOBAL_APP_CONFIG.appVersionLabel),
    supportWhatsApp: safeString(data.supportWhatsApp, 32, DEFAULT_SUPPORT_WHATSAPP),
    announcementActive: Boolean(data.announcementActive),
    announcementLevel: level,
    announcementText: safeString(data.announcementText, 500),
    maintenanceMode: Boolean(data.maintenanceMode),
    maintenanceMessage: safeString(
      data.maintenanceMessage,
      400,
      DEFAULT_GLOBAL_APP_CONFIG.maintenanceMessage,
    ),
    configRevision: Math.round(safeNumber(data.configRevision, 0, 1_000_000_000, 0)),
    updatedByEmail: safeString(data.updatedByEmail, 200),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export function loadCachedGlobalAppConfig(): AppGlobalConfig {
  try {
    const raw = window.localStorage.getItem(GLOBAL_APP_CONFIG_CACHE_KEY);
    if (!raw) return DEFAULT_GLOBAL_APP_CONFIG;
    const parsed = JSON.parse(raw) as DocumentData;
    return mapAppConfigDoc(parsed);
  } catch {
    return DEFAULT_GLOBAL_APP_CONFIG;
  }
}

export function saveCachedGlobalAppConfig(config: AppGlobalConfig): void {
  try {
    window.localStorage.setItem(GLOBAL_APP_CONFIG_CACHE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadGlobalAppConfig(): Promise<AppGlobalConfig | null> {
  const path = 'app_config/global';
  try {
    const snap = await getDoc(doc(db, 'app_config', 'global'));
    if (!snap.exists()) return null;
    const mapped = mapAppConfigDoc(snap.data());
    saveCachedGlobalAppConfig(mapped);
    return mapped;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path, db);
  }
}

export async function publishGlobalAppConfig(
  patch: Partial<
    Pick<
      AppGlobalConfig,
      | 'apkDownloadUrl'
      | 'appVersionLabel'
      | 'supportWhatsApp'
      | 'announcementActive'
      | 'announcementLevel'
      | 'announcementText'
      | 'maintenanceMode'
      | 'maintenanceMessage'
    >
  >,
  developerEmail: string,
): Promise<AppGlobalConfig> {
  const path = 'app_config/global';
  try {
    const ref = doc(db, 'app_config', 'global');
    const existingSnap = await getDoc(ref);
    const current = existingSnap.exists()
      ? mapAppConfigDoc(existingSnap.data())
      : loadCachedGlobalAppConfig();

    const nextRevision = Math.min(1_000_000_000, current.configRevision + 1);
    const merged: AppGlobalConfig = {
      id: 'global',
      apkDownloadUrl:
        patch.apkDownloadUrl !== undefined
          ? sanitizeHttpUrl(patch.apkDownloadUrl)
          : sanitizeHttpUrl(current.apkDownloadUrl),
      appVersionLabel: safeString(
        patch.appVersionLabel ?? current.appVersionLabel,
        40,
        '1.0.0',
      ).trim() || '1.0.0',
      supportWhatsApp: safeString(
        patch.supportWhatsApp ?? current.supportWhatsApp,
        32,
        DEFAULT_SUPPORT_WHATSAPP,
      ).trim(),
      announcementActive:
        patch.announcementActive !== undefined
          ? Boolean(patch.announcementActive)
          : current.announcementActive,
      announcementLevel: patch.announcementLevel ?? current.announcementLevel,
      announcementText: safeString(
        patch.announcementText ?? current.announcementText,
        500,
      ).trim(),
      maintenanceMode:
        patch.maintenanceMode !== undefined
          ? Boolean(patch.maintenanceMode)
          : current.maintenanceMode,
      maintenanceMessage: safeString(
        patch.maintenanceMessage ?? current.maintenanceMessage,
        400,
        DEFAULT_GLOBAL_APP_CONFIG.maintenanceMessage,
      ).trim() || DEFAULT_GLOBAL_APP_CONFIG.maintenanceMessage,
      configRevision: nextRevision,
      updatedByEmail: safeString(developerEmail, 200),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(ref, {
      id: 'global',
      apkDownloadUrl: merged.apkDownloadUrl,
      appVersionLabel: merged.appVersionLabel,
      supportWhatsApp: merged.supportWhatsApp,
      announcementActive: merged.announcementActive,
      announcementLevel: merged.announcementLevel,
      announcementText: merged.announcementText,
      maintenanceMode: merged.maintenanceMode,
      maintenanceMessage: merged.maintenanceMessage,
      configRevision: merged.configRevision,
      updatedByEmail: merged.updatedByEmail,
      updatedAt: serverTimestamp(),
    });

    saveCachedGlobalAppConfig(merged);
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, db);
  }
}

export function subscribeToGlobalAppConfig(
  activeDb: Firestore,
  onChange: (config: AppGlobalConfig) => void,
  onError?: (error: unknown) => void,
): () => void {
  const path = 'app_config/global';
  return onSnapshot(
    doc(activeDb, 'app_config', 'global'),
    (snap) => {
      if (!snap.exists()) return;
      const mapped = mapAppConfigDoc(snap.data());
      saveCachedGlobalAppConfig(mapped);
      onChange(mapped);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Global app_config listener warning:', path, error);
      }
    },
  );
}

export async function sendMerchantCommand(
  merchantId: string,
  commandType: MerchantCommandType,
  commandMessage = '',
): Promise<number> {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  const nonce = Date.now();
  try {
    await updateDoc(doc(db, 'merchants', id), {
      commandNonce: nonce,
      commandType,
      commandMessage: safeString(commandMessage.trim(), 400),
      commandAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return nonce;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, db);
  }
}

export function subscribeToMerchantProfile(
  merchantId: string,
  activeDb: Firestore,
  onChange: (record: MerchantCloudRecord) => void,
  onError?: (error: unknown) => void,
): () => void {
  const id = assertValidDocId(merchantId);
  const path = `merchants/${id}`;
  return onSnapshot(
    doc(activeDb, 'merchants', id),
    (snap) => {
      if (!snap.exists()) return;
      onChange(mapMerchantDoc(snap.data()));
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Merchant live listener warning:', path, error);
      }
    },
  );
}

