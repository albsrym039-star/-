import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  CheckCircle2,
  Clock,
  CreditCard,
  X,
} from 'lucide-react';
import type {
  Contact,
  LedgerTransaction,
  OperationKind,
  PaymentMethod,
  TransactionType,
} from '../types';
import {
  addDaysISO,
  buildInstallmentSchedule,
  formatDateArabic,
  formatDateTimeArabic,
  formatMoney,
  formatTimeArabic,
  getTransactionOperationKind,
  OPERATION_LABELS,
  OPERATION_TO_TYPE,
  PAYMENT_METHOD_LABELS,
  roundMoney,
  todayISO,
} from '../lib/format';
import { formatAmountInput, parseAmountInput } from '../lib/amountText';
import { buildDraftKey, clearDraft, loadDraft, saveDraft } from '../lib/autoSaveDraft';
import { AmountInput } from './AmountInput';

export interface SingleTransactionInput {
  contactId: string;
  type: TransactionType;
  operationKind: OperationKind;
  amount: number;
  description: string;
  date: string;
  dueDate?: string;
  paymentMethod: PaymentMethod;
  reference?: string;
  notes?: string;
}

export interface InstallmentPlanInput {
  contactId: string;
  type: TransactionType;
  operationKind: 'for_you_installment' | 'on_you_installment';
  description: string;
  date: string;
  paymentMethod: PaymentMethod;
  reference?: string;
  notes?: string;
  installments: { index: number; amount: number; dueDate: string }[];
}

interface TransactionModalProps {
  open: boolean;
  scopeKey?: string;
  contacts: Contact[];
  defaultContactId?: string | null;
  defaultType?: TransactionType;
  defaultOperationKind?: OperationKind;
  defaultAmount?: number;
  defaultDescription?: string;
  editingTransaction?: LedgerTransaction | null;
  currencyCode?: string;
  currencySymbol: string;
  defaultDueDays: number;
  onClose: () => void;
  onSave: (data: SingleTransactionInput) => void;
  onSaveInstallments?: (data: InstallmentPlanInput) => void;
}

const SINGLE_OPERATIONS: {
  kind: OperationKind;
  label: string;
  hint: string;
  Icon: typeof ArrowUpRight;
  activeCls: string;
}[] = [
  {
    kind: 'for_you_debt',
    label: '(لك) تسجيل دين',
    hint: 'يزيد ما لك على الحساب',
    Icon: ArrowUpRight,
    activeCls:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-300',
  },
  {
    kind: 'for_you_payment',
    label: '(لك) تسديد دين',
    hint: 'دفعة استلمتها من الحساب',
    Icon: CheckCircle2,
    activeCls:
      'bg-gold-500/15 border-gold-500 text-gold-700 dark:text-gold-300',
  },
  {
    kind: 'on_you_debt',
    label: '(عليك) تسجيل دين',
    hint: 'يزيد ما عليك للحساب',
    Icon: ArrowDownLeft,
    activeCls:
      'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-800 dark:text-rose-300',
  },
  {
    kind: 'on_you_payment',
    label: '(عليك) تسجيل تسديد',
    hint: 'دفعة سددتها أنت للحساب',
    Icon: CheckCircle2,
    activeCls:
      'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-sky-800 dark:text-sky-300',
  },
];

const INSTALLMENT_OPERATIONS: {
  kind: 'for_you_installment' | 'on_you_installment';
  label: string;
  hint: string;
  activeCls: string;
}[] = [
  {
    kind: 'for_you_installment',
    label: 'تقسيم دين لك (أقساط)',
    hint: 'توزيع مبلغ لك على أقساط مجدولة',
    activeCls:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-300',
  },
  {
    kind: 'on_you_installment',
    label: 'تقسيم دين عليك (أقساط)',
    hint: 'توزيع مبلغ عليك على أقساط مجدولة',
    activeCls:
      'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-800 dark:text-rose-300',
  },
];

const INTERVAL_PRESETS = [
  { label: 'أسبوعي (7 أيام)', value: 7 },
  { label: 'نصف شهري (15 يوم)', value: 15 },
  { label: 'شهري (30 يوم)', value: 30 },
];

function LiveClockText() {
  const [nowISO, setNowISO] = useState(() => new Date().toISOString());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowISO(new Date().toISOString());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return <>{formatDateTimeArabic(nowISO)}</>;
}

export function TransactionModal({
  open,
  scopeKey,
  contacts,
  defaultContactId,
  defaultType = 'debit',
  defaultOperationKind,
  defaultAmount,
  defaultDescription,
  editingTransaction,
  currencyCode,
  currencySymbol,
  defaultDueDays,
  onClose,
  onSave,
  onSaveInstallments,
}: TransactionModalProps) {
  const [contactId, setContactId] = useState('');
  const [operationKind, setOperationKind] = useState<OperationKind>('for_you_debt');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(todayISO());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  // Installment state
  const [installmentCount, setInstallmentCount] = useState('4');
  const [intervalDays, setIntervalDays] = useState('30');
  const [firstDueDate, setFirstDueDate] = useState(addDaysISO(todayISO(), 30));

  const [error, setError] = useState('');
  const [draftRestored, setDraftRestored] = useState(false);
  const wasOpenRef = useRef(false);
  const lastEditingIdRef = useRef<string | null>(null);
  const draftHydratedRef = useRef(false);

  const draftKey = buildDraftKey(`tx_modal_${editingTransaction?.id ?? 'new'}`, scopeKey);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastEditingIdRef.current = null;
      draftHydratedRef.current = false;
      setDraftRestored(false);
      return;
    }

    const editingId = editingTransaction?.id ?? null;
    const justOpened = !wasOpenRef.current;
    const switchedTarget = lastEditingIdRef.current !== editingId;
    if (!justOpened && !switchedTarget) return;

    wasOpenRef.current = true;
    lastEditingIdRef.current = editingId;

    const today = todayISO();
    const saved = loadDraft<{
      contactId: string;
      operationKind: OperationKind;
      amount: string;
      description: string;
      date: string;
      paymentMethod: PaymentMethod;
      reference: string;
      notes: string;
      installmentCount: string;
      intervalDays: string;
      firstDueDate: string;
    }>(draftKey);
    const hasSavedDraft = Boolean(
      saved &&
        (saved.amount.trim() ||
          saved.description.trim() ||
          saved.reference.trim() ||
          saved.notes.trim()),
    );

    if (editingTransaction) {
      if (saved && hasSavedDraft) {
        setContactId(saved.contactId || editingTransaction.contactId);
        setOperationKind(saved.operationKind || getTransactionOperationKind(editingTransaction));
        setAmount(formatAmountInput(saved.amount));
        setDescription(saved.description);
        setDate(saved.date || editingTransaction.date);
        setPaymentMethod(saved.paymentMethod || editingTransaction.paymentMethod);
        setReference(saved.reference);
        setNotes(saved.notes);
        setDraftRestored(true);
      } else {
        setContactId(editingTransaction.contactId);
        setOperationKind(getTransactionOperationKind(editingTransaction));
        setAmount(formatAmountInput(String(editingTransaction.amount)));
        setDescription(editingTransaction.description);
        setDate(editingTransaction.date);
        setPaymentMethod(editingTransaction.paymentMethod);
        setReference(editingTransaction.reference ?? '');
        setNotes(editingTransaction.notes ?? '');
        setDraftRestored(false);
      }
    } else if (!defaultAmount && !defaultDescription && saved && hasSavedDraft) {
      setContactId(
        defaultContactId && contacts.some((c) => c.id === defaultContactId)
          ? defaultContactId
          : saved.contactId || contacts[0]?.id || '',
      );
      setOperationKind(
        saved.operationKind ||
          defaultOperationKind ||
          (defaultType === 'debit' ? 'for_you_debt' : 'for_you_payment'),
      );
      setAmount(formatAmountInput(saved.amount));
      setDescription(saved.description);
      setDate(saved.date || today);
      setPaymentMethod(saved.paymentMethod || 'cash');
      setReference(saved.reference);
      setNotes(saved.notes);
      setInstallmentCount(saved.installmentCount || '4');
      setIntervalDays(saved.intervalDays || '30');
      setFirstDueDate(saved.firstDueDate || addDaysISO(today, Math.max(1, defaultDueDays || 30)));
      setDraftRestored(true);
    } else {
      const initialKind: OperationKind =
        defaultOperationKind ??
        (defaultType === 'debit' ? 'for_you_debt' : 'for_you_payment');
      setContactId(defaultContactId || contacts[0]?.id || '');
      setOperationKind(initialKind);
      setAmount(
        defaultAmount && defaultAmount > 0
          ? formatAmountInput(String(roundMoney(defaultAmount)))
          : '',
      );
      setDescription(defaultDescription ?? '');
      setDate(today);
      setPaymentMethod('cash');
      setReference('');
      setNotes('');
      setInstallmentCount('4');
      setIntervalDays('30');
      setFirstDueDate(addDaysISO(today, Math.max(1, defaultDueDays || 30)));
      setDraftRestored(false);
    }
    draftHydratedRef.current = true;
    setError('');
  }, [
    open,
    editingTransaction,
    defaultContactId,
    defaultType,
    defaultOperationKind,
    defaultAmount,
    defaultDescription,
    contacts,
    defaultDueDays,
    draftKey,
  ]);

  useEffect(() => {
    if (!open || !draftHydratedRef.current) return;
    const hasContent = Boolean(
      amount.trim() || description.trim() || reference.trim() || notes.trim(),
    );
    const matchesOriginal = editingTransaction
      ? contactId === editingTransaction.contactId &&
        operationKind === getTransactionOperationKind(editingTransaction) &&
        amount === formatAmountInput(String(editingTransaction.amount)) &&
        description === editingTransaction.description &&
        date === editingTransaction.date &&
        paymentMethod === editingTransaction.paymentMethod &&
        reference === (editingTransaction.reference ?? '') &&
        notes === (editingTransaction.notes ?? '')
      : !hasContent;

    const timer = window.setTimeout(() => {
      if (matchesOriginal) {
        clearDraft(draftKey);
      } else {
        saveDraft(draftKey, {
          contactId,
          operationKind,
          amount,
          description,
          date,
          paymentMethod,
          reference,
          notes,
          installmentCount,
          intervalDays,
          firstDueDate,
        });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    open,
    draftKey,
    editingTransaction,
    contactId,
    operationKind,
    amount,
    description,
    date,
    paymentMethod,
    reference,
    notes,
    installmentCount,
    intervalDays,
    firstDueDate,
  ]);

  useEffect(() => {
    if (!open || editingTransaction) return;
    if (contacts.length === 0) return;
    if (!contactId || !contacts.some((c) => c.id === contactId)) {
      setContactId(defaultContactId && contacts.some((c) => c.id === defaultContactId) ? defaultContactId : contacts[0].id);
    }
  }, [open, editingTransaction, contacts, contactId, defaultContactId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const isInstallment =
    !editingTransaction &&
    (operationKind === 'for_you_installment' || operationKind === 'on_you_installment');

  const schedulePreview = useMemo(() => {
    if (!isInstallment) return [];
    const total = roundMoney(parseAmountInput(amount));
    const count = Math.floor(Number(installmentCount));
    const interval = Math.floor(Number(intervalDays));
    if (
      !Number.isFinite(total) ||
      total <= 0 ||
      !Number.isFinite(count) ||
      count < 2 ||
      !Number.isFinite(interval) ||
      interval < 1
    ) {
      return [];
    }
    return buildInstallmentSchedule(total, count, firstDueDate || todayISO(), interval);
  }, [isInstallment, amount, installmentCount, intervalDays, firstDueDate]);

  if (!open) return null;

  const derivedType = OPERATION_TO_TYPE[operationKind];

  const handleSelectOperation = (nextKind: OperationKind) => {
    setOperationKind(nextKind);
    setError('');
    if (!editingTransaction) {
      if (nextKind === 'for_you_installment' || nextKind === 'on_you_installment') {
        const step = Math.max(1, Math.floor(Number(intervalDays) || 30));
        setFirstDueDate(addDaysISO(date || todayISO(), step));
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!contactId) {
      setError('يرجى اختيار الحساب أولاً.');
      return;
    }
    const parsedAmount = roundMoney(parseAmountInput(amount));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }

    if (isInstallment) {
      const count = Math.floor(Number(installmentCount));
      const interval = Math.floor(Number(intervalDays));
      if (!Number.isFinite(count) || count < 2 || count > 60) {
        setError('يرجى إدخال عدد أقساط بين 2 و 60 قسطاً.');
        return;
      }
      if (!Number.isFinite(interval) || interval < 1 || interval > 365) {
        setError('يرجى إدخال مدة بين الأقساط من 1 إلى 365 يوماً.');
        return;
      }
      const schedule = buildInstallmentSchedule(
        parsedAmount,
        count,
        firstDueDate || addDaysISO(date || todayISO(), interval),
        interval,
      );
      if (schedule.length < 2) {
        setError('تعذر حساب جدول الأقساط. تحقق من المبلغ وعدد الأقساط.');
        return;
      }
      const cleanDesc =
        description.trim() ||
        (operationKind === 'for_you_installment' ? 'دين لك مقسّط' : 'دين عليك مقسّط');

      if (onSaveInstallments) {
        onSaveInstallments({
          contactId,
          type: derivedType,
          operationKind: operationKind as 'for_you_installment' | 'on_you_installment',
          description: cleanDesc,
          date: date || todayISO(),
          paymentMethod,
          reference: reference.trim() || undefined,
          notes: notes.trim() || undefined,
          installments: schedule,
        });
      }
      clearDraft(draftKey);
      setDraftRestored(false);
      onClose();
      return;
    }

    const cleanDesc = description.trim() || OPERATION_LABELS[operationKind];

    const nowDate = todayISO();
    onSave({
      contactId,
      type: derivedType,
      operationKind,
      amount: parsedAmount,
      description: cleanDesc,
      date: editingTransaction ? date : nowDate,
      paymentMethod,
      reference: reference.trim() || undefined,
      notes: notes.trim() || undefined,
    });
    clearDraft(draftKey);
    setDraftRestored(false);
    onClose();
  };

  const singleOptions = SINGLE_OPERATIONS;

  const scheduleSum = roundMoney(
    schedulePreview.reduce((acc, item) => acc + item.amount, 0),
  );

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#040a12]/70 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter w-full max-w-xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e4decf] dark:border-navy-800 shrink-0">
          <h3
            id="tx-modal-title"
            className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
          >
            {editingTransaction ? 'تعديل العملية المالية' : 'نظام العمليات — تسجيل عملية جديدة'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {draftRestored && (
          <div className="px-6 py-2 bg-emerald-50/80 dark:bg-emerald-950/30 border-b border-emerald-200/70 dark:border-emerald-800/50 flex items-center justify-between gap-2 text-[11px] text-emerald-800 dark:text-emerald-300 shrink-0">
            <span>تم استرجاع مسودة العملية المحفوظة تلقائياً.</span>
            <button
              type="button"
              onClick={() => {
                clearDraft(draftKey);
                const today = todayISO();
                if (editingTransaction) {
                  setContactId(editingTransaction.contactId);
                  setOperationKind(getTransactionOperationKind(editingTransaction));
                  setAmount(formatAmountInput(String(editingTransaction.amount)));
                  setDescription(editingTransaction.description);
                  setDate(editingTransaction.date);
                  setPaymentMethod(editingTransaction.paymentMethod);
                  setReference(editingTransaction.reference ?? '');
                  setNotes(editingTransaction.notes ?? '');
                } else {
                  setAmount('');
                  setDescription('');
                  setReference('');
                  setNotes('');
                  setDate(today);
                  setPaymentMethod('cash');
                  setInstallmentCount('4');
                  setIntervalDays('30');
                  setFirstDueDate(addDaysISO(today, Math.max(1, defaultDueDays || 30)));
                }
                setDraftRestored(false);
              }}
              className="font-bold underline hover:opacity-80"
            >
              مسح المسودة
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="modal-scroll p-5 sm:p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
              {error}
            </div>
          )}

          {/* 6 Operations selector */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-500 dark:text-[#8ea0b3]">
              اختر نوع العملية
            </span>
            <div className="grid grid-cols-2 gap-2">
              {singleOptions.map((op) => {
                const Icon = op.Icon;
                const active = operationKind === op.kind;
                return (
                  <button
                    key={op.kind}
                    type="button"
                    onClick={() => handleSelectOperation(op.kind)}
                    aria-pressed={active}
                    className={`flex flex-col items-start gap-0.5 py-2.5 px-3 rounded-lg border text-right transition-colors ${
                      active
                        ? op.activeCls
                        : 'bg-[#f7f5ef] dark:bg-navy-850/90 border-[#e4decf] dark:border-navy-700 text-navy-800 dark:text-[#c7d1dc] hover:border-gold-500/40'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs sm:text-sm font-bold leading-snug">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {op.label}
                    </span>
                    <span className="text-[10px] opacity-75 leading-tight">{op.hint}</span>
                  </button>
                );
              })}

              {!editingTransaction &&
                INSTALLMENT_OPERATIONS.map((op) => {
                  const active = operationKind === op.kind;
                  return (
                    <button
                      key={op.kind}
                      type="button"
                      onClick={() => handleSelectOperation(op.kind)}
                      aria-pressed={active}
                      className={`flex flex-col items-start gap-0.5 py-2.5 px-3 rounded-lg border text-right transition-colors ${
                        active
                          ? op.activeCls
                          : 'bg-[#f7f5ef] dark:bg-navy-850/90 border-[#e4decf] dark:border-navy-700 text-navy-800 dark:text-[#c7d1dc] hover:border-gold-500/40'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs sm:text-sm font-bold leading-snug">
                        <CalendarRange className="w-3.5 h-3.5 shrink-0" />
                        {op.label}
                      </span>
                      <span className="text-[10px] opacity-75 leading-tight">{op.hint}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="tx-contact"
                className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
              >
                الحساب <span className="text-rose-500">*</span>
              </label>
              <select
                id="tx-contact"
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                disabled={Boolean(editingTransaction)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 disabled:opacity-60"
              >
                {contacts.length === 0 && <option value="">لا توجد حسابات</option>}
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-amount"
                className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
              >
                {isInstallment
                  ? `إجمالي المبلغ للتقسيم (${currencySymbol})`
                  : `المبلغ (${currencySymbol})`}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <AmountInput
                id="tx-amount"
                value={amount}
                onChange={(formatted) => {
                  setAmount(formatted);
                  if (error) setError('');
                }}
                currencyCode={currencyCode}
                currencySymbol={currencySymbol}
                placeholder="0"
                autoFocus
                enterKeyHint="next"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm font-mono tabular-nums font-semibold text-left focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
              />
            </div>
          </div>

          {/* Installment plan controls & live preview */}
          {isInstallment && (
            <div className="p-4 rounded-xl bg-[#f7f5ef] dark:bg-navy-850/80 border border-[#e4decf] dark:border-navy-700 space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-gold-700 dark:text-gold-300">
                <CalendarRange className="w-4 h-4" />
                إعدادات نظام الأقساط
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="inst-count"
                    className="block text-[11px] font-medium text-slate-600 dark:text-[#b4c0ce] mb-1"
                  >
                    عدد الأقساط
                  </label>
                  <input
                    id="inst-count"
                    type="number"
                    inputMode="numeric"
                    autoComplete="off"
                    enterKeyHint="next"
                    min="2"
                    max="60"
                    dir="ltr"
                    value={installmentCount}
                    onChange={(e) => setInstallmentCount(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-sm font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="inst-interval"
                    className="block text-[11px] font-medium text-slate-600 dark:text-[#b4c0ce] mb-1"
                  >
                    المدة بالأيام
                  </label>
                  <input
                    id="inst-interval"
                    type="number"
                    inputMode="numeric"
                    autoComplete="off"
                    enterKeyHint="next"
                    min="1"
                    max="365"
                    dir="ltr"
                    value={intervalDays}
                    onChange={(e) => setIntervalDays(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-sm font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="inst-start"
                    className="block text-[11px] font-medium text-slate-600 dark:text-[#b4c0ce] mb-1"
                  >
                    تاريخ أول قسط
                  </label>
                  <input
                    id="inst-start"
                    type="date"
                    dir="ltr"
                    value={firstDueDate}
                    onChange={(e) => setFirstDueDate(e.target.value)}
                    className="w-full px-2 py-2 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-xs font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {INTERVAL_PRESETS.map((preset) => {
                  const active = Number(intervalDays) === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => {
                        setIntervalDays(String(preset.value));
                        setFirstDueDate(addDaysISO(date || todayISO(), preset.value));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        active
                          ? 'bg-gold-500/15 border-gold-500 text-gold-700 dark:text-gold-300'
                          : 'bg-white dark:bg-navy-900 border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#96a7b9]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {schedulePreview.length > 0 && (
                <div className="rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 border-b border-[#ece7da] dark:border-navy-800 text-[11px] font-semibold text-navy-800 dark:text-[#dfd9c8]">
                    <span>معاينة جدول الأقساط ({schedulePreview.length})</span>
                    <span className="font-mono tabular-nums text-gold-700 dark:text-gold-300">
                      المجموع: {formatMoney(scheduleSum, currencySymbol)}
                    </span>
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-[#ece7da] dark:divide-navy-800">
                    {schedulePreview.map((item) => (
                      <div
                        key={item.index}
                        className="flex items-center justify-between px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-navy-900 dark:text-[#e8e3d5]">
                          قسط {item.index} من {schedulePreview.length}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                          {formatDateArabic(item.dueDate)}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-navy-900 dark:text-[#f4f1e8]">
                          {formatMoney(item.amount, currencySymbol)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="tx-description"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              البيان / الوصف
            </label>
            <input
              id="tx-description"
              type="text"
              autoComplete="off"
              enterKeyHint="next"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isInstallment
                  ? 'مثال: فاتورة بضاعة مقسّطة رقم 1090'
                  : operationKind === 'for_you_debt'
                    ? 'مثال: فاتورة بضاعة رقم 1090'
                    : operationKind === 'on_you_debt'
                      ? 'مثال: شراء مواد بالآجل من المورد'
                      : 'مثال: دفعة تسديد نقدية'
              }
              maxLength={240}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700">
            <div className="flex items-center gap-2.5 min-w-0">
              <Clock className="w-4 h-4 text-gold-700 dark:text-gold-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-navy-900 dark:text-[#f4f1e8]">
                  {editingTransaction
                    ? 'الوقت والتاريخ المسجّل للعملية'
                    : 'التاريخ والوقت (يُسجَّل تلقائياً)'}
                </p>
                <p className="text-xs text-slate-600 dark:text-[#b4c0ce] tabular-nums mt-0.5 truncate">
                  {editingTransaction
                    ? `${formatDateArabic(editingTransaction.date)}${
                        formatTimeArabic(editingTransaction.createdAt)
                          ? ` · ${formatTimeArabic(editingTransaction.createdAt)}`
                          : ''
                      }`
                    : <LiveClockText />}
                </p>
              </div>
            </div>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-gold-500/15 text-gold-700 dark:text-gold-300 whitespace-nowrap shrink-0">
              {editingTransaction ? 'محفوظ' : 'تلقائي'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5">
                طريقة التسديد
              </span>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="طريقة التسديد">
                {(['cash', 'mastercard'] as PaymentMethod[]).map((method) => {
                  const active = paymentMethod === method;
                  const Icon = method === 'cash' ? Banknote : CreditCard;
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      aria-pressed={active}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                        active
                          ? 'bg-gold-500/15 border-gold-500 text-gold-700 dark:text-gold-300'
                          : 'bg-[#f7f5ef] dark:bg-navy-850 border-[#e4decf] dark:border-navy-700 text-navy-700 dark:text-[#98abc0] hover:border-gold-500/40'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{PAYMENT_METHOD_LABELS[method]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="tx-ref"
                className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
              >
                رقم المرجع / الفاتورة
              </label>
              <input
                id="tx-ref"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                dir="ltr"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="INV-1090"
                maxLength={60}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm font-mono text-left focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-navy-800 dark:text-[#c7d1dc] bg-slate-100 dark:bg-navy-850 hover:bg-slate-200 dark:hover:bg-navy-700 transition-colors"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg text-sm font-semibold text-navy-950 bg-gold-500 hover:bg-gold-400 transition-colors"
            >
              {editingTransaction
                ? 'حفظ التعديلات'
                : isInstallment
                  ? `إنشاء ${schedulePreview.length || ''} أقساط تلقائياً`
                  : `تسجيل: ${OPERATION_LABELS[operationKind]}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
