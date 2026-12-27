export type ContactCategory = 'customer' | 'supplier' | 'personal' | 'other';

/**
 * Transaction direction from the ledger owner's perspective:
 * - 'debit' ("لك عليه" / دين جديد): Increases what the contact owes you.
 * - 'credit' ("عليك له" / دفعة أو سداد): Decreases what the contact owes you (or increases what you owe them).
 */
export type TransactionType = 'debit' | 'credit';

/**
 * Six explicit user-facing ledger operations:
 * - for_you_debt: (لك) تسجيل دين -> debit
 * - for_you_payment: (لك) تسديد دين -> credit
 * - on_you_debt: (عليك) تسجيل دين -> credit
 * - on_you_payment: (عليك) تسجيل تسديد -> debit
 * - for_you_installment: تقسيم دين لك (نظام الأقساط) -> debit
 * - on_you_installment: تقسيم دين عليك (نظام الأقساط) -> credit
 */
export type OperationKind =
  | 'for_you_debt'
  | 'for_you_payment'
  | 'on_you_debt'
  | 'on_you_payment'
  | 'for_you_installment'
  | 'on_you_installment';

export interface InstallmentMeta {
  planId: string;
  index: number;
  total: number;
}

export type PaymentMethod = 'cash' | 'mastercard';

export interface Contact {
  id: string;
  name: string;
  phone: string;
  category: ContactCategory;
  notes: string;
  creditLimit?: number;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerTransaction {
  id: string;
  contactId: string;
  type: TransactionType;
  amount: number;
  description: string;
  date: string; // YYYY-MM-DD
  dueDate?: string; // YYYY-MM-DD
  paymentMethod: PaymentMethod;
  operationKind?: OperationKind;
  installment?: InstallmentMeta;
  reference?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerSettings {
  businessName: string;
  ownerName: string;
  businessPhone: string;
  businessAddress: string;
  currencyCode: string;
  currencySymbol: string;
  theme: 'light' | 'dark';
  reminderTemplate: string;
  smsReminderTemplate?: string;
  dueReminderTemplate?: string;
  smsDueReminderTemplate?: string;
  paymentReceivedTemplate?: string;
  smsPaymentReceivedTemplate?: string;
  paymentSentTemplate?: string;
  smsPaymentSentTemplate?: string;
  newDebtOnYouTemplate?: string;
  smsNewDebtOnYouTemplate?: string;
  defaultDueDays: number;
  mastercardNumber?: string;
}

export interface LedgerDatabase {
  schemaVersion: number;
  contacts: Contact[];
  transactions: LedgerTransaction[];
  settings: LedgerSettings;
  lastSavedAt: string;
  initialized: boolean;
}

export interface RecoverySnapshot {
  id: string;
  createdAt: string;
  reason: string;
  contactsCount: number;
  transactionsCount: number;
  netBalance: number;
  data: LedgerDatabase;
}

export interface StorageDiagnostics {
  primaryEngine: 'indexeddb' | 'localstorage';
  schemaVersion: number;
  normalizedStores: boolean;
  mirrorSynced: boolean;
  mirrorSkippedDueToSize: boolean;
  bytesUsed: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  targetCapBytes: number;
  persisted: boolean;
  opfsSupported: boolean;
  opfsSynced?: boolean;
  opfsBytes?: number;
  opfsLastSavedAt?: string | null;
  cacheVaultSupported?: boolean;
  cacheVaultSynced?: boolean;
  integrityChecksum?: string | null;
  memoryLayersActive?: number;
  lastSavedAt: string | null;
  contactsCount: number;
  transactionsCount: number;
  orphanTransactions: number;
  invalidAmounts: number;
  snapshotsCount: number;
  cloudProvisionStatus: 'unavailable';
}

export interface ContactSummary {
  contact: Contact;
  totalDebit: number;  // إجمالي ما لك عليه
  totalCredit: number; // إجمالي ما عليك له / المدفوعات
  netBalance: number;  // totalDebit - totalCredit (> 0 يعني لك عليه، < 0 يعني عليك له)
  transactionsCount: number;
  lastTransactionDate: string | null;
  overdueAmount: number;
  nearestDueDate: string | null;
  daysOverdue: number;
}

export type ActivePage =
  | 'dashboard'
  | 'contacts'
  | 'transactions'
  | 'reports'
  | 'security'
  | 'settings';
