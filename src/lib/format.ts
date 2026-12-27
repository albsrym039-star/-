import type {
  Contact,
  ContactCategory,
  ContactSummary,
  LedgerSettings,
  LedgerTransaction,
  OperationKind,
  PaymentMethod,
  TransactionType,
} from '../types';

export const CURRENCIES: { code: string; symbol: string; label: string; primary?: boolean }[] = [
  { code: 'IQD', symbol: 'د.ع', label: 'دينار عراقي (د.ع)', primary: true },
  { code: 'USD', symbol: '$', label: 'دولار أمريكي ($)', primary: true },
  { code: 'SAR', symbol: 'ر.س', label: 'ريال سعودي (ر.س)' },
  { code: 'EGP', symbol: 'ج.م', label: 'جنيه مصري (ج.م)' },
  { code: 'AED', symbol: 'د.إ', label: 'درهم إماراتي (د.إ)' },
  { code: 'KWD', symbol: 'د.ك', label: 'دينار كويتي (د.ك)' },
  { code: 'JOD', symbol: 'د.أ', label: 'دينار أردني (د.أ)' },
  { code: 'QAR', symbol: 'ر.ق', label: 'ريال قطري (ر.ق)' },
  { code: 'OMR', symbol: 'ر.ع', label: 'ريال عماني (ر.ع)' },
  { code: 'MAD', symbol: 'د.م', label: 'درهم مغربي (د.م)' },
  { code: 'YER', symbol: 'ر.ي', label: 'ريال يمني (ر.ي)' },
  { code: 'SYP', symbol: 'ل.س', label: 'ليرة سورية (ل.س)' },
  { code: 'EUR', symbol: '€', label: 'يورو (€)' },
];

export const CATEGORY_LABELS: Record<ContactCategory, string> = {
  customer: 'عميل',
  supplier: 'مورد',
  personal: 'شخصي',
  other: 'أخرى',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'نقداً',
  mastercard: 'ماستركارد',
};

export const OPERATION_LABELS: Record<OperationKind, string> = {
  for_you_debt: '(لك) تسجيل دين',
  for_you_payment: '(لك) تسديد دين',
  on_you_debt: '(عليك) تسجيل دين',
  on_you_payment: '(عليك) تسجيل تسديد',
  for_you_installment: 'تقسيم دين لك (أقساط)',
  on_you_installment: 'تقسيم دين عليك (أقساط)',
};

export const OPERATION_TO_TYPE: Record<OperationKind, TransactionType> = {
  for_you_debt: 'debit',
  for_you_payment: 'credit',
  on_you_debt: 'credit',
  on_you_payment: 'debit',
  for_you_installment: 'debit',
  on_you_installment: 'credit',
};

export function getTransactionOperationKind(
  tx: Pick<LedgerTransaction, 'type' | 'operationKind'>,
): OperationKind {
  if (tx.operationKind && tx.operationKind in OPERATION_TO_TYPE) {
    return tx.operationKind;
  }
  return tx.type === 'debit' ? 'for_you_debt' : 'for_you_payment';
}

export function getTransactionOperationLabel(
  tx: Pick<LedgerTransaction, 'type' | 'operationKind' | 'installment'>,
): string {
  const kind = getTransactionOperationKind(tx);
  if (tx.installment && tx.installment.total > 1) {
    const dir = kind === 'on_you_installment' || tx.type === 'credit' ? 'عليك' : 'لك';
    return `قسط ${dir} (${tx.installment.index}/${tx.installment.total})`;
  }
  return OPERATION_LABELS[kind];
}

export interface ScheduledInstallment {
  index: number;
  amount: number;
  dueDate: string;
}

export function buildInstallmentSchedule(
  totalAmount: number,
  count: number,
  firstDueDate: string,
  intervalDays: number,
): ScheduledInstallment[] {
  const safeTotal = roundMoney(totalAmount);
  const safeCount = Math.max(2, Math.min(60, Math.floor(count) || 2));
  const safeInterval = Math.max(1, Math.min(365, Math.floor(intervalDays) || 30));
  if (!Number.isFinite(safeTotal) || safeTotal <= 0) return [];

  const base = Math.floor((safeTotal / safeCount) * 100) / 100;
  const remainder = roundMoney(safeTotal - base * safeCount);

  return Array.from({ length: safeCount }, (_, i) => ({
    index: i + 1,
    amount: i === safeCount - 1 ? roundMoney(base + remainder) : base,
    dueDate: addDaysISO(firstDueDate, i * safeInterval),
  }));
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(amount: number, currencySymbol: string, showSign = false): string {
  const safe = roundMoney(amount);
  const absFormatted = Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const sign = showSign ? (safe > 0 ? '+' : safe < 0 ? '-' : '') : safe < 0 ? '-' : '';
  return `${sign}${absFormatted} ${currencySymbol}`;
}

export function formatNumber(amount: number): string {
  const safe = roundMoney(amount);
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return todayISO();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetweenISO(fromStr: string, toStr: string): number {
  const a = new Date(`${fromStr}T12:00:00`).getTime();
  const b = new Date(`${toStr}T12:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

export function formatDateArabic(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTimeArabic(isoStr: string | null | undefined): string {
  if (!isoStr) return 'لم يتم بعد';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeArabic(isoStr: string | null | undefined): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ar-SA', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 بايت';
  if (bytes < 1024) return `${Math.round(bytes)} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ج.ب`;
}

export function computeContactSummaries(
  contacts: Contact[],
  transactions: LedgerTransaction[],
): ContactSummary[] {
  const today = todayISO();
  const txByContact = new Map<string, LedgerTransaction[]>();

  for (const tx of transactions) {
    const list = txByContact.get(tx.contactId);
    if (list) list.push(tx);
    else txByContact.set(tx.contactId, [tx]);
  }

  return contacts.map((contact) => {
    const list = txByContact.get(contact.id) ?? [];
    let totalDebit = 0;
    let totalCredit = 0;
    let lastTransactionDate: string | null = null;
    let nearestDueDate: string | null = null;
    let oldestOverdueDate: string | null = null;

    // Sort chronologically to compute unpaid aging accurately
    const sorted = [...list].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.createdAt.localeCompare(b.createdAt);
    });

    for (const tx of sorted) {
      if (tx.type === 'debit') totalDebit += tx.amount;
      else totalCredit += tx.amount;

      if (!lastTransactionDate || tx.date > lastTransactionDate) {
        lastTransactionDate = tx.date;
      }
    }

    const netBalance = roundMoney(totalDebit - totalCredit);

    // FIFO estimate for overdue receivable amount
    let overdueAmount = 0;
    let daysOverdue = 0;
    if (netBalance > 0) {
      let remainingCredits = roundMoney(totalCredit);
      for (const tx of sorted) {
        if (tx.type !== 'debit') continue;
        const covered = Math.min(remainingCredits, tx.amount);
        const unpaid = roundMoney(tx.amount - covered);
        remainingCredits = roundMoney(remainingCredits - covered);

        if (unpaid > 0 && tx.dueDate) {
          if (!nearestDueDate || tx.dueDate < nearestDueDate) {
            nearestDueDate = tx.dueDate;
          }
          if (tx.dueDate < today) {
            overdueAmount = roundMoney(overdueAmount + unpaid);
            if (!oldestOverdueDate || tx.dueDate < oldestOverdueDate) {
              oldestOverdueDate = tx.dueDate;
            }
          }
        }
      }
      if (oldestOverdueDate) {
        daysOverdue = Math.max(0, daysBetweenISO(oldestOverdueDate, today));
      }
    }

    return {
      contact,
      totalDebit: roundMoney(totalDebit),
      totalCredit: roundMoney(totalCredit),
      netBalance,
      transactionsCount: list.length,
      lastTransactionDate,
      overdueAmount,
      nearestDueDate,
      daysOverdue,
    };
  });
}

export function getCurrencyName(currencyCode: string, fallbackSymbol: string): string {
  const found = CURRENCIES.find((c) => c.code === currencyCode);
  if (!found) return fallbackSymbol;
  return found.label.replace(/\s*\([^)]*\)\s*$/, '').trim() || fallbackSymbol;
}

export type ReminderChannel = 'whatsapp' | 'sms';
export type ReminderTemplateType =
  | 'new_debt'
  | 'new_debt_on_you'
  | 'payment_due'
  | 'payment_received'
  | 'payment_sent';

export interface ReminderMessageOptions {
  addedAmount?: number;
  previousBalance?: number;
  paymentAmount?: number;
  paymentMethod?: PaymentMethod;
  contactTransactions?: LedgerTransaction[];
  channel?: ReminderChannel;
  templateType?: ReminderTemplateType;
}

export function resolveDebtBreakdown(
  summary: ContactSummary,
  options?: ReminderMessageOptions,
): { addedAmount: number; previousBalance: number } {
  if (
    typeof options?.addedAmount === 'number' &&
    typeof options?.previousBalance === 'number'
  ) {
    return {
      addedAmount: roundMoney(Math.max(0, options.addedAmount)),
      previousBalance: roundMoney(Math.max(0, options.previousBalance)),
    };
  }

  const txs = options?.contactTransactions ?? [];
  const debtTxs = txs
    .filter((tx) => {
      if (tx.contactId !== summary.contact.id) return false;
      const kind = getTransactionOperationKind(tx);
      return kind === 'for_you_debt' || kind === 'for_you_installment';
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  if (debtTxs.length > 0 && summary.netBalance > 0) {
    const latest = debtTxs[0];
    let latestAmount = latest.amount;
    if (latest.installment?.planId) {
      const planId = latest.installment.planId;
      latestAmount = txs
        .filter((tx) => tx.installment?.planId === planId)
        .reduce((sum, tx) => sum + tx.amount, 0);
    }
    const added = roundMoney(Math.max(0, latestAmount));
    const prev = roundMoney(Math.max(0, summary.netBalance - added));
    return { addedAmount: added, previousBalance: prev };
  }

  return {
    addedAmount: 0,
    previousBalance: roundMoney(Math.max(0, summary.netBalance)),
  };
}

export function resolveNewDebtOnYouBreakdown(
  summary: ContactSummary,
  options?: ReminderMessageOptions,
): { addedAmount: number; previousBalance: number } {
  if (
    typeof options?.addedAmount === 'number' &&
    typeof options?.previousBalance === 'number'
  ) {
    return {
      addedAmount: roundMoney(Math.max(0, options.addedAmount)),
      previousBalance: roundMoney(Math.max(0, options.previousBalance)),
    };
  }

  const txs = options?.contactTransactions ?? [];
  const debtTxs = txs
    .filter((tx) => {
      if (tx.contactId !== summary.contact.id) return false;
      const kind = getTransactionOperationKind(tx);
      return kind === 'on_you_debt' || kind === 'on_you_installment';
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  const owedNow = Math.max(0, roundMoney(-summary.netBalance));
  if (debtTxs.length > 0 && owedNow > 0) {
    const latest = debtTxs[0];
    let latestAmount = latest.amount;
    if (latest.installment?.planId) {
      const planId = latest.installment.planId;
      latestAmount = txs
        .filter((tx) => tx.installment?.planId === planId)
        .reduce((sum, tx) => sum + tx.amount, 0);
    }
    const added = roundMoney(Math.max(0, latestAmount));
    const prev = roundMoney(Math.max(0, owedNow - added));
    return { addedAmount: added, previousBalance: prev };
  }

  return {
    addedAmount: 0,
    previousBalance: owedNow,
  };
}

export function resolvePaymentBreakdown(
  summary: ContactSummary,
  options?: ReminderMessageOptions,
): { paymentAmount: number; previousBalance: number; paymentMethod: PaymentMethod } {
  if (
    typeof options?.paymentAmount === 'number' &&
    typeof options?.previousBalance === 'number'
  ) {
    return {
      paymentAmount: roundMoney(Math.max(0, options.paymentAmount)),
      previousBalance: roundMoney(Math.max(0, options.previousBalance)),
      paymentMethod: options.paymentMethod ?? 'cash',
    };
  }

  const txs = options?.contactTransactions ?? [];
  const paymentTxs = txs
    .filter((tx) => {
      if (tx.contactId !== summary.contact.id) return false;
      return getTransactionOperationKind(tx) === 'for_you_payment';
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  if (paymentTxs.length > 0) {
    const latest = paymentTxs[0];
    const amt = roundMoney(Math.max(0, latest.amount));
    const prev = roundMoney(Math.max(0, summary.netBalance + amt));
    return {
      paymentAmount: amt,
      previousBalance: prev,
      paymentMethod: latest.paymentMethod,
    };
  }

  return {
    paymentAmount: 0,
    previousBalance: roundMoney(Math.max(0, summary.netBalance)),
    paymentMethod: 'cash',
  };
}

export function resolveOutgoingPaymentBreakdown(
  summary: ContactSummary,
  options?: ReminderMessageOptions,
): { paymentAmount: number; previousBalance: number; paymentMethod: PaymentMethod } {
  if (
    typeof options?.paymentAmount === 'number' &&
    typeof options?.previousBalance === 'number'
  ) {
    return {
      paymentAmount: roundMoney(Math.max(0, options.paymentAmount)),
      previousBalance: roundMoney(Math.max(0, options.previousBalance)),
      paymentMethod: options.paymentMethod ?? 'cash',
    };
  }

  const txs = options?.contactTransactions ?? [];
  const sentTxs = txs
    .filter((tx) => {
      if (tx.contactId !== summary.contact.id) return false;
      return getTransactionOperationKind(tx) === 'on_you_payment';
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  const owedAfter = Math.max(0, roundMoney(-summary.netBalance));
  if (sentTxs.length > 0) {
    const latest = sentTxs[0];
    const amt = roundMoney(Math.max(0, latest.amount));
    return {
      paymentAmount: amt,
      previousBalance: roundMoney(owedAfter + amt),
      paymentMethod: latest.paymentMethod,
    };
  }

  return {
    paymentAmount: 0,
    previousBalance: owedAfter,
    paymentMethod: 'cash',
  };
}

export function buildReminderMessage(
  summary: ContactSummary,
  settings: LedgerSettings,
  options?: ReminderMessageOptions,
): string {
  const templateType: ReminderTemplateType = options?.templateType ?? 'new_debt';
  const absBalance = formatNumber(Math.abs(summary.netBalance));
  const debtBreakdown = resolveDebtBreakdown(summary, options);
  const debtOnYouBreakdown = resolveNewDebtOnYouBreakdown(summary, options);
  const paymentBreakdown = resolvePaymentBreakdown(summary, options);
  const outgoingBreakdown = resolveOutgoingPaymentBreakdown(summary, options);
  const previousBalance =
    templateType === 'payment_sent'
      ? outgoingBreakdown.previousBalance
      : templateType === 'payment_received'
        ? paymentBreakdown.previousBalance
        : templateType === 'new_debt_on_you'
          ? debtOnYouBreakdown.previousBalance
          : debtBreakdown.previousBalance;
  const activeAddedAmount =
    templateType === 'new_debt_on_you'
      ? debtOnYouBreakdown.addedAmount
      : debtBreakdown.addedAmount;
  const activePaymentAmount =
    templateType === 'payment_sent'
      ? outgoingBreakdown.paymentAmount
      : paymentBreakdown.paymentAmount;
  const activePaymentMethod =
    templateType === 'payment_sent'
      ? outgoingBreakdown.paymentMethod
      : paymentBreakdown.paymentMethod;
  const currencyName = getCurrencyName(settings.currencyCode, settings.currencySymbol);
  const mastercard = settings.mastercardNumber?.trim() || '_______________';
  const paymentMethodLabel = PAYMENT_METHOD_LABELS[activePaymentMethod];
  const dueLine = summary.nearestDueDate
    ? formatDateArabic(summary.nearestDueDate)
    : 'في أقرب وقت مناسب';

  const newDebtFallback = [
    'إشعار تذكير إضافة دين جديد',
    'السيد/ {name}',
    'تحية طيبة وبعد،',
    'تم إضافة مبلغ وقدره : ({addedAmount} {currencyName})',
    'الدين السابق : ({previousBalance} {currencyName})',
    'نود تذكيركم بمراجعة الحساب القائم بذمتكم والبالغ قدره ({balance} {currency}) لغرض التسديد.',
    '━━━━━━━━━━━━━━━━━━━',
    'طرق التسديد المتاحة:',
    '• نقداً (كاش)',
    '• إلكترونياً (ماستر كارد):',
    '💳 رقم الماستر كارد: {mastercard}',
    '(يرجى إرسال إشعار التحويل بعد الإيداع لتأكيد السداد)',
    '━━━━━━━━━━━━━━━━━━━',
  ].join('\n');

  const newDebtOnYouFallback = [
    'إشعار تسجيل دين جديد علينا لكم',
    'السيد/ {name}',
    'تحية طيبة وبعد،',
    'نؤكد لكم تسجيل دين جديد علينا لكم وقدره : ({addedAmount} {currencyName})',
    'الدين السابق علينا : ({previousBalance} {currencyName})',
    'إجمالي الرصيد القائم علينا لكم : ({balance} {currency})',
    '━━━━━━━━━━━━━━━━━━━',
    'يرجى مراجعة الحساب وتأكيد المطابقة، ولكم جزيل الشكر.',
    '━━━━━━━━━━━━━━━━━━━',
  ].join('\n');

  const dueFallback = [
    'إشعار تذكير بمستحقات مالية',
    'السيد/ {name}',
    'تحية طيبة وبعد،',
    'نود تذكيركم بلطف بمراجعة المستحقات المالية القائمة بذمتكم والبالغة ({balance} {currency}) لغرض التسديد في أقرب وقت ممكن.',
    '━━━━━━━━━━━━━━━━━━━',
    'طرق التسديد المتاحة:',
    '• نقداً (كاش)',
    '• إلكترونياً (ماستر كارد):',
    '💳 رقم الماستر كارد: {mastercard}',
    '(يرجى إرسال إشعار التحويل بعد الإيداع لتأكيد السداد)',
    '━━━━━━━━━━━━━━━━━━━',
  ].join('\n');

  const receivedFallback = [
    'إشعار استلام دفعة مالية',
    'السيد/ {name}',
    'تحية طيبة وبعد،',
    'نؤكد لكم استلام دفعة مالية وقدرها : ({paymentAmount} {currencyName})',
    'طريقة التسديد : ({paymentMethod})',
    'الرصيد السابق : ({previousBalance} {currencyName})',
    'الرصيد المتبقي بذمتكم : ({balance} {currency})',
    '━━━━━━━━━━━━━━━━━━━',
    'شاكرين لكم حسن تعاونكم والتزامكم بالسداد.',
    '━━━━━━━━━━━━━━━━━━━',
  ].join('\n');

  const sentFallback = [
    'إشعار تسليم دفعة مالية',
    'السيد/ {name}',
    'تحية طيبة وبعد،',
    'نود إبلاغكم بأنه تم تسليمكم دفعة مالية وقدرها : ({paymentAmount} {currencyName})',
    'طريقة التسليم : ({paymentMethod})',
    'الدين السابق علينا : ({previousBalance} {currencyName})',
    'الرصيد المتبقي علينا لكم : ({balance} {currency})',
    '━━━━━━━━━━━━━━━━━━━',
    'يرجى تأكيد استلام المبلغ، ولكم جزيل الشكر.',
    '━━━━━━━━━━━━━━━━━━━',
  ].join('\n');

  let rawTemplate: string | undefined;
  let fallback: string;
  if (templateType === 'new_debt_on_you') {
    rawTemplate = settings.newDebtOnYouTemplate?.trim();
    fallback = newDebtOnYouFallback;
  } else if (templateType === 'payment_sent') {
    rawTemplate = settings.paymentSentTemplate?.trim();
    fallback = sentFallback;
  } else if (templateType === 'payment_received') {
    rawTemplate = settings.paymentReceivedTemplate?.trim();
    fallback = receivedFallback;
  } else if (templateType === 'payment_due') {
    rawTemplate = settings.dueReminderTemplate?.trim();
    fallback = dueFallback;
  } else {
    rawTemplate = settings.reminderTemplate?.trim();
    fallback = newDebtFallback;
  }
  const activeTemplate = rawTemplate || fallback;

  return activeTemplate
    .replaceAll('{name}', summary.contact.name)
    .replaceAll('{addedAmount}', formatNumber(activeAddedAmount))
    .replaceAll('{paymentAmount}', formatNumber(activePaymentAmount))
    .replaceAll('{paymentMethod}', paymentMethodLabel)
    .replaceAll('{previousBalance}', formatNumber(previousBalance))
    .replaceAll('{balance}', absBalance)
    .replaceAll('{currencyName}', currencyName)
    .replaceAll('{currency}', settings.currencySymbol)
    .replaceAll('{mastercard}', mastercard)
    .replaceAll('{business}', settings.businessName || 'دفتر الديون الذكي')
    .replaceAll('{dueDate}', dueLine);
}

export type MerchantWhatsAppType = 'whatsapp' | 'whatsapp_business' | 'whatsapp_web';

const WHATSAPP_TYPE_STORAGE_PREFIX = 'smart_debt_merchant_whatsapp_type_v1:';

export function loadPreferredWhatsAppType(scopeKey?: string | null): MerchantWhatsAppType {
  try {
    const key = `${WHATSAPP_TYPE_STORAGE_PREFIX}${(scopeKey ?? '').trim() || 'primary'}`;
    const raw = window.localStorage.getItem(key);
    if (raw === 'whatsapp_business' || raw === 'whatsapp_web' || raw === 'whatsapp') {
      return raw;
    }
  } catch {
    // Ignore storage errors.
  }
  return 'whatsapp';
}

export function savePreferredWhatsAppType(
  type: MerchantWhatsAppType,
  scopeKey?: string | null,
): void {
  try {
    const key = `${WHATSAPP_TYPE_STORAGE_PREFIX}${(scopeKey ?? '').trim() || 'primary'}`;
    window.localStorage.setItem(key, type);
  } catch {
    // Ignore storage errors.
  }
}

export function buildWhatsAppHref(phone: string, message: string): string | null {
  const asciiPhone = phone
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
  let cleaned = asciiPhone.replace(/[^\d]/g, '');
  if (cleaned.length < 8) return null;
  if (cleaned.startsWith('00')) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.length === 11 && cleaned.startsWith('07')) {
    cleaned = `964${cleaned.slice(1)}`;
  }
  return `https://wa.me/${cleaned}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppLink(
  phone: string,
  message: string,
  type: MerchantWhatsAppType = 'whatsapp',
): { href: string; externalTab: boolean } | null {
  const asciiPhone = phone
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
  let cleaned = asciiPhone.replace(/[^\d]/g, '');
  if (cleaned.length < 8) return null;
  if (cleaned.startsWith('00')) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.length === 11 && cleaned.startsWith('07')) {
    cleaned = `964${cleaned.slice(1)}`;
  }
  const encoded = encodeURIComponent(message);
  const webFallback = `https://wa.me/${cleaned}?text=${encoded}`;

  if (type === 'whatsapp_web') {
    return {
      href: `https://web.whatsapp.com/send?phone=${cleaned}&text=${encoded}`,
      externalTab: true,
    };
  }

  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  if (isAndroid) {
    const pkg = type === 'whatsapp_business' ? 'com.whatsapp.w4b' : 'com.whatsapp';
    return {
      href: `intent://send?phone=${cleaned}&text=${encoded}#Intent;scheme=whatsapp;package=${pkg};S.browser_fallback_url=${encodeURIComponent(webFallback)};end;`,
      externalTab: false,
    };
  }

  if (type === 'whatsapp_business') {
    return {
      href: `https://api.whatsapp.com/send?phone=${cleaned}&text=${encoded}`,
      externalTab: true,
    };
  }

  return { href: webFallback, externalTab: true };
}

export function buildSmsHref(phone: string, message: string): string | null {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (digits.length < 7) return null;
  const normalized = hasPlus ? `+${digits}` : digits;
  return `sms:${normalized}?body=${encodeURIComponent(message)}`;
}

export function estimateSmsSegments(text: string): number {
  const len = text.length;
  if (len === 0) return 0;
  const hasUnicode = /[^\x00-\x7F]/.test(text);
  if (hasUnicode) {
    return len <= 70 ? 1 : Math.ceil(len / 67);
  }
  return len <= 160 ? 1 : Math.ceil(len / 153);
}

export function getBalanceLabel(netBalance: number): string {
  if (netBalance > 0) return 'لك عليه';
  if (netBalance < 0) return 'عليك له';
  return 'خالص';
}

export function csvEscape(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportTransactionsCSV(
  transactions: LedgerTransaction[],
  contacts: Contact[],
  currencySymbol: string,
): void {
  const contactMap = new Map(contacts.map((c) => [c.id, c]));
  const headers = [
    'التاريخ',
    'الوقت',
    'الاسم',
    'التصنيف',
    'نوع العملية',
    'المبلغ',
    'العملة',
    'طريقة التسديد',
    'الوصف',
    'المرجع',
    'ملاحظات',
  ];

  const rows = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((tx) => {
      const contact = contactMap.get(tx.contactId);
      return [
        tx.date,
        formatTimeArabic(tx.createdAt),
        contact?.name ?? 'غير معروف',
        contact ? CATEGORY_LABELS[contact.category] : '',
        getTransactionOperationLabel(tx),
        roundMoney(tx.amount),
        currencySymbol,
        PAYMENT_METHOD_LABELS[tx.paymentMethod],
        tx.description,
        tx.reference ?? '',
        tx.notes ?? '',
      ]
        .map(csvEscape)
        .join(',');
    });

  // Add UTF-8 BOM so Arabic text opens correctly in Microsoft Excel
  const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
  downloadFile(csv, `ledger-transactions-${todayISO()}.csv`, 'text/csv;charset=utf-8;');
}

export function exportContactsCSV(
  summaries: ContactSummary[],
  currencySymbol: string,
): void {
  const headers = [
    'الاسم',
    'رقم الهاتف',
    'التصنيف',
    'إجمالي لك عليه',
    'إجمالي عليك له',
    'صافي الرصيد',
    'الحالة',
    'المبلغ المتأخر',
    'العملة',
    'عدد العمليات',
    'آخر حركة',
    'ملاحظات',
  ];

  const rows = summaries.map((s) =>
    [
      s.contact.name,
      s.contact.phone,
      CATEGORY_LABELS[s.contact.category],
      s.totalDebit,
      s.totalCredit,
      s.netBalance,
      getBalanceLabel(s.netBalance),
      s.overdueAmount,
      currencySymbol,
      s.transactionsCount,
      s.lastTransactionDate ?? '',
      s.contact.notes,
    ]
      .map(csvEscape)
      .join(','),
  );

  const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
  downloadFile(csv, `ledger-contacts-${todayISO()}.csv`, 'text/csv;charset=utf-8;');
}
