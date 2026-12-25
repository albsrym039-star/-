import type {
  Contact,
  LedgerDatabase,
  LedgerSettings,
  LedgerTransaction,
  OperationKind,
  PaymentMethod,
} from '../types';
import { CURRENCIES, OPERATION_TO_TYPE, roundMoney, todayISO } from './format';
import { DEFAULT_SETTINGS, LEGACY_DEFAULT_BUSINESS_NAME } from './sampleData';
import { normalizeStorageScope } from './storage';

export interface SystemHealthReport {
  status: 'healthy' | 'repaired' | 'warning';
  checkedAt: string;
  fixesApplied: number;
  orphanTransactionsFixed: number;
  invalidAmountsFixed: number;
  duplicatesFixed: number;
  datesFixed: number;
  methodsFixed: number;
  contactsFixed: number;
  settingsFixed: number;
  summary: string;
}

export interface HandledErrorEvent {
  id: string;
  timestamp: string;
  source: 'runtime' | 'promise' | 'boundary' | 'storage';
  message: string;
}

const ERROR_LOG_KEY = 'smart_debt_health_log_v1';
const LAST_REPORT_KEY = 'smart_debt_last_health_report_v1';
const MAX_ERROR_EVENTS = 10;
const ERROR_COOLDOWN_MS = 8000;

function getScopedReportKey(scopeKey?: string | null): string {
  return `${LAST_REPORT_KEY}__${normalizeStorageScope(scopeKey)}`;
}

const VALID_CATEGORIES = new Set<Contact['category']>(['customer', 'supplier', 'personal', 'other']);
const VALID_METHODS = new Set<PaymentMethod>(['cash', 'mastercard']);
const VALID_OP_KINDS = new Set<OperationKind>([
  'for_you_debt',
  'for_you_payment',
  'on_you_debt',
  'on_you_payment',
  'for_you_installment',
  'on_you_installment',
]);

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  return !Number.isNaN(new Date(value).getTime());
}

function sanitizeErrorMessage(raw: unknown): string {
  if (raw instanceof Error) {
    return (raw.message || raw.name || 'خطأ غير معروف').trim().slice(0, 220);
  }
  if (typeof raw === 'string') {
    return raw.trim().slice(0, 220) || 'خطأ غير معروف';
  }
  if (raw && typeof raw === 'object' && 'message' in raw) {
    const msg = (raw as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 220);
  }
  return 'خطأ غير متوقع أثناء التشغيل';
}

function isBenignBrowserError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('resizeobserver loop') ||
    lower.includes('websocket') ||
    lower.includes('hmr') ||
    lower === 'script error.' ||
    lower.includes('aborterror') ||
    lower.includes('the user aborted a request')
  );
}

export function loadHandledErrors(): HandledErrorEvent[] {
  try {
    const raw = window.localStorage.getItem(ERROR_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is HandledErrorEvent =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.timestamp === 'string' &&
          typeof item.source === 'string' &&
          typeof item.message === 'string',
      )
      .slice(0, MAX_ERROR_EVENTS);
  } catch {
    return [];
  }
}

export function clearHandledErrors(): void {
  try {
    window.localStorage.removeItem(ERROR_LOG_KEY);
  } catch {
    // ignore storage errors
  }
}

export function recordHandledError(
  source: HandledErrorEvent['source'],
  rawError: unknown,
): HandledErrorEvent | null {
  const message = sanitizeErrorMessage(rawError);
  if (isBenignBrowserError(message)) return null;

  const event: HandledErrorEvent = {
    id: `err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    source,
    message,
  };

  try {
    const existing = loadHandledErrors();
    const next = [event, ...existing].slice(0, MAX_ERROR_EVENTS);
    window.localStorage.setItem(ERROR_LOG_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }

  return event;
}

export function loadLastHealthReport(scopeKey?: string | null): SystemHealthReport | null {
  try {
    const key = getScopedReportKey(scopeKey);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SystemHealthReport>;
    if (!parsed || typeof parsed.checkedAt !== 'string' || typeof parsed.summary !== 'string') {
      return null;
    }
    return {
      status:
        parsed.status === 'repaired' || parsed.status === 'warning' ? parsed.status : 'healthy',
      checkedAt: parsed.checkedAt,
      fixesApplied: Number(parsed.fixesApplied) || 0,
      orphanTransactionsFixed: Number(parsed.orphanTransactionsFixed) || 0,
      invalidAmountsFixed: Number(parsed.invalidAmountsFixed) || 0,
      duplicatesFixed: Number(parsed.duplicatesFixed) || 0,
      datesFixed: Number(parsed.datesFixed) || 0,
      methodsFixed: Number(parsed.methodsFixed) || 0,
      contactsFixed: Number(parsed.contactsFixed) || 0,
      settingsFixed: Number(parsed.settingsFixed) || 0,
      summary: parsed.summary,
    };
  } catch {
    return null;
  }
}

export function saveLastHealthReport(report: SystemHealthReport, scopeKey?: string | null): void {
  try {
    window.localStorage.setItem(getScopedReportKey(scopeKey), JSON.stringify(report));
  } catch {
    // ignore storage errors
  }
}

/**
 * Performs comprehensive, non-destructive integrity verification and automatic self-healing
 * on contacts, transactions, installment links, dates, payment methods, and unified templates.
 */
export function autoRepairDatabase(
  db: LedgerDatabase,
  scopeKey?: string | null,
): {
  repaired: LedgerDatabase;
  changed: boolean;
  report: SystemHealthReport;
} {
  const nowIso = new Date().toISOString();
  const fallbackDate = todayISO();

  let orphanTransactionsFixed = 0;
  let invalidAmountsFixed = 0;
  let duplicatesFixed = 0;
  let datesFixed = 0;
  let methodsFixed = 0;
  let contactsFixed = 0;
  let settingsFixed = 0;

  // 1. Repair & deduplicate contacts
  const contactMap = new Map<string, Contact>();
  for (const raw of db.contacts) {
    if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) {
      contactsFixed += 1;
      continue;
    }
    const id = raw.id.trim();
    const existing = contactMap.get(id);
    if (existing) {
      duplicatesFixed += 1;
      const existingTs = isValidTimestamp(existing.updatedAt) ? existing.updatedAt : '';
      const currentTs = isValidTimestamp(raw.updatedAt) ? raw.updatedAt : '';
      if (currentTs < existingTs) continue;
    }

    let name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) {
      name = 'حساب غير مسمى';
      contactsFixed += 1;
    }
    const category = VALID_CATEGORIES.has(raw.category) ? raw.category : 'customer';
    if (category !== raw.category) contactsFixed += 1;

    const createdAt = isValidTimestamp(raw.createdAt) ? raw.createdAt : nowIso;
    const updatedAt = isValidTimestamp(raw.updatedAt) ? raw.updatedAt : createdAt;
    if (createdAt !== raw.createdAt || updatedAt !== raw.updatedAt) datesFixed += 1;

    const phone = typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 32) : '';
    const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 500) : '';
    const creditLimit =
      typeof raw.creditLimit === 'number' && Number.isFinite(raw.creditLimit) && raw.creditLimit >= 0
        ? roundMoney(raw.creditLimit)
        : undefined;
    if (raw.creditLimit !== undefined && creditLimit === undefined) {
      invalidAmountsFixed += 1;
    }

    contactMap.set(id, {
      ...raw,
      id,
      name: name.slice(0, 120),
      phone,
      category,
      notes,
      creditLimit,
      createdAt,
      updatedAt,
    });
  }
  const contacts = Array.from(contactMap.values());

  // 2. Repair & deduplicate transactions
  const txMap = new Map<string, LedgerTransaction>();
  for (const raw of db.transactions) {
    if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) {
      invalidAmountsFixed += 1;
      continue;
    }
    if (!contactMap.has(raw.contactId)) {
      orphanTransactionsFixed += 1;
      continue;
    }
    const numAmount = Number(raw.amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      invalidAmountsFixed += 1;
      continue;
    }

    const id = raw.id.trim();
    const existing = txMap.get(id);
    if (existing) {
      duplicatesFixed += 1;
      const existingTs = isValidTimestamp(existing.updatedAt) ? existing.updatedAt : '';
      const currentTs = isValidTimestamp(raw.updatedAt) ? raw.updatedAt : '';
      if (currentTs < existingTs) continue;
    }

    const roundedAmount = roundMoney(numAmount);
    if (roundedAmount !== raw.amount) {
      invalidAmountsFixed += 1;
    }

    const createdAt = isValidTimestamp(raw.createdAt) ? raw.createdAt : nowIso;
    const updatedAt = isValidTimestamp(raw.updatedAt) ? raw.updatedAt : createdAt;
    if (createdAt !== raw.createdAt || updatedAt !== raw.updatedAt) datesFixed += 1;

    const date = isIsoDate(raw.date)
      ? raw.date
      : isIsoDate(createdAt.slice(0, 10))
        ? createdAt.slice(0, 10)
        : fallbackDate;
    if (date !== raw.date) datesFixed += 1;

    const dueDate = isIsoDate(raw.dueDate) ? raw.dueDate : undefined;
    if (raw.dueDate !== undefined && dueDate === undefined) datesFixed += 1;

    const paymentMethod: PaymentMethod = VALID_METHODS.has(raw.paymentMethod)
      ? raw.paymentMethod
      : 'cash';
    if (paymentMethod !== raw.paymentMethod) methodsFixed += 1;

    let operationKind =
      raw.operationKind && VALID_OP_KINDS.has(raw.operationKind) ? raw.operationKind : undefined;
    if (raw.operationKind && !operationKind) methodsFixed += 1;

    let type: LedgerTransaction['type'] = raw.type === 'credit' ? 'credit' : 'debit';
    if (raw.type !== 'credit' && raw.type !== 'debit') {
      type = operationKind ? OPERATION_TO_TYPE[operationKind] : 'debit';
      methodsFixed += 1;
    } else if (operationKind && OPERATION_TO_TYPE[operationKind] !== type) {
      // Align operation kind direction with stored debit/credit value safely
      operationKind = type === 'debit' ? 'for_you_debt' : 'for_you_payment';
      methodsFixed += 1;
    }

    let installment = raw.installment;
    if (installment) {
      const validPlan =
        typeof installment.planId === 'string' &&
        installment.planId.trim().length > 0 &&
        Number.isInteger(installment.index) &&
        Number.isInteger(installment.total) &&
        installment.total >= 2 &&
        installment.index >= 1 &&
        installment.index <= installment.total;
      if (!validPlan) {
        installment = undefined;
        methodsFixed += 1;
      }
    }

    txMap.set(id, {
      ...raw,
      id,
      type,
      amount: roundedAmount,
      date,
      dueDate,
      paymentMethod,
      operationKind,
      installment,
      description: typeof raw.description === 'string' ? raw.description : '',
      createdAt,
      updatedAt,
    });
  }
  const transactions = Array.from(txMap.values());

  // 3. Repair settings & unified templates
  const rawSettings: Partial<LedgerSettings> = db.settings ?? {};
  const matchedCurrency = CURRENCIES.find((c) => c.code === rawSettings.currencyCode);
  const rawBusinessName =
    typeof rawSettings.businessName === 'string' ? rawSettings.businessName.trim().slice(0, 100) : '';
  const businessName =
    !rawBusinessName || rawBusinessName === LEGACY_DEFAULT_BUSINESS_NAME
      ? DEFAULT_SETTINGS.businessName
      : rawBusinessName;
  const currencyCode = matchedCurrency?.code ?? DEFAULT_SETTINGS.currencyCode;
  const currencySymbol =
    typeof rawSettings.currencySymbol === 'string' && rawSettings.currencySymbol.trim()
      ? rawSettings.currencySymbol.trim().slice(0, 10)
      : (matchedCurrency?.symbol ?? DEFAULT_SETTINGS.currencySymbol);
  const theme: LedgerSettings['theme'] = rawSettings.theme === 'light' ? 'light' : 'dark';

  const reminderTemplate =
    typeof rawSettings.reminderTemplate === 'string' && rawSettings.reminderTemplate.trim()
      ? rawSettings.reminderTemplate
      : DEFAULT_SETTINGS.reminderTemplate;
  const dueReminderTemplate =
    typeof rawSettings.dueReminderTemplate === 'string' && rawSettings.dueReminderTemplate.trim()
      ? rawSettings.dueReminderTemplate
      : DEFAULT_SETTINGS.dueReminderTemplate;
  const paymentReceivedTemplate =
    typeof rawSettings.paymentReceivedTemplate === 'string' &&
    rawSettings.paymentReceivedTemplate.trim()
      ? rawSettings.paymentReceivedTemplate
      : DEFAULT_SETTINGS.paymentReceivedTemplate;
  const paymentSentTemplate =
    typeof rawSettings.paymentSentTemplate === 'string' && rawSettings.paymentSentTemplate.trim()
      ? rawSettings.paymentSentTemplate
      : DEFAULT_SETTINGS.paymentSentTemplate;
  const newDebtOnYouTemplate =
    typeof rawSettings.newDebtOnYouTemplate === 'string' &&
    rawSettings.newDebtOnYouTemplate.trim()
      ? rawSettings.newDebtOnYouTemplate
      : DEFAULT_SETTINGS.newDebtOnYouTemplate;

  const settingsChanged =
    businessName !== rawSettings.businessName ||
    currencyCode !== rawSettings.currencyCode ||
    currencySymbol !== rawSettings.currencySymbol ||
    theme !== rawSettings.theme ||
    reminderTemplate !== rawSettings.reminderTemplate ||
    dueReminderTemplate !== rawSettings.dueReminderTemplate ||
    paymentReceivedTemplate !== rawSettings.paymentReceivedTemplate ||
    paymentSentTemplate !== rawSettings.paymentSentTemplate ||
    newDebtOnYouTemplate !== rawSettings.newDebtOnYouTemplate ||
    rawSettings.smsReminderTemplate !== reminderTemplate ||
    rawSettings.smsDueReminderTemplate !== dueReminderTemplate ||
    rawSettings.smsPaymentReceivedTemplate !== paymentReceivedTemplate ||
    rawSettings.smsPaymentSentTemplate !== paymentSentTemplate ||
    rawSettings.smsNewDebtOnYouTemplate !== newDebtOnYouTemplate;

  if (settingsChanged) settingsFixed += 1;

  const repairedSettings: LedgerSettings = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    businessName,
    currencyCode,
    currencySymbol,
    theme,
    reminderTemplate,
    smsReminderTemplate: reminderTemplate,
    dueReminderTemplate,
    smsDueReminderTemplate: dueReminderTemplate,
    paymentReceivedTemplate,
    smsPaymentReceivedTemplate: paymentReceivedTemplate,
    paymentSentTemplate,
    smsPaymentSentTemplate: paymentSentTemplate,
    newDebtOnYouTemplate,
    smsNewDebtOnYouTemplate: newDebtOnYouTemplate,
  };

  const fixesApplied =
    orphanTransactionsFixed +
    invalidAmountsFixed +
    duplicatesFixed +
    datesFixed +
    methodsFixed +
    contactsFixed +
    settingsFixed;

  const changed = fixesApplied > 0;

  let summary = 'جميع الحسابات والعمليات والإعدادات سليمة ومتزامنة.';
  if (changed) {
    const parts: string[] = [];
    if (orphanTransactionsFixed > 0) parts.push(`${orphanTransactionsFixed} عملية يتيمة`);
    if (invalidAmountsFixed > 0) parts.push(`${invalidAmountsFixed} مبلغ غير صالح`);
    if (duplicatesFixed > 0) parts.push(`${duplicatesFixed} سجل مكرر`);
    if (datesFixed > 0) parts.push(`${datesFixed} تاريخ غير منتظم`);
    if (methodsFixed > 0) parts.push(`${methodsFixed} طريقة/نوع عملية`);
    if (contactsFixed > 0) parts.push(`${contactsFixed} حساب`);
    if (settingsFixed > 0) parts.push('مواءمة الإعدادات والقوالب');
    summary = `تم الإصلاح التلقائي لـ: ${parts.join('، ')}.`;
  }

  const report: SystemHealthReport = {
    status: changed ? 'repaired' : 'healthy',
    checkedAt: nowIso,
    fixesApplied,
    orphanTransactionsFixed,
    invalidAmountsFixed,
    duplicatesFixed,
    datesFixed,
    methodsFixed,
    contactsFixed,
    settingsFixed,
    summary,
  };

  saveLastHealthReport(report, scopeKey);

  return {
    repaired: changed
      ? {
          ...db,
          contacts,
          transactions,
          settings: repairedSettings,
          lastSavedAt: nowIso,
        }
      : db,
    changed,
    report,
  };
}

/**
 * Installs global runtime error and unhandled promise rejection handlers with burst cooldown.
 */
export function installGlobalErrorHandlers(
  onHandledError: (event: HandledErrorEvent) => void,
): () => void {
  const recentMap = new Map<string, number>();

  const dispatch = (source: HandledErrorEvent['source'], raw: unknown) => {
    const event = recordHandledError(source, raw);
    if (!event) return;
    const now = Date.now();
    const last = recentMap.get(event.message) ?? 0;
    if (now - last < ERROR_COOLDOWN_MS) return;
    recentMap.set(event.message, now);
    onHandledError(event);
  };

  const handleWindowError = (e: ErrorEvent) => {
    const errObj = e.error ?? e.message;
    dispatch('runtime', errObj);
  };

  const handleRejection = (e: PromiseRejectionEvent) => {
    dispatch('promise', e.reason);
  };

  window.addEventListener('error', handleWindowError);
  window.addEventListener('unhandledrejection', handleRejection);

  return () => {
    window.removeEventListener('error', handleWindowError);
    window.removeEventListener('unhandledrejection', handleRejection);
  };
}
