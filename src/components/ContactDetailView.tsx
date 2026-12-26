import { useMemo } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  Edit3,
  Lock,
  MessageSquare,
  Printer,
  Trash2,
} from 'lucide-react';
import type {
  ContactSummary,
  LedgerSettings,
  LedgerTransaction,
  OperationKind,
} from '../types';
import {
  CATEGORY_LABELS,
  formatDateArabic,
  formatMoney,
  formatTimeArabic,
  getBalanceLabel,
  getTransactionOperationLabel,
  PAYMENT_METHOD_LABELS,
  roundMoney,
  todayISO,
} from '../lib/format';
import { BrandLogo } from './BrandLogo';

interface ContactDetailViewProps {
  summary: ContactSummary;
  transactions: LedgerTransaction[];
  settings: LedgerSettings;
  isDemoMode?: boolean;
  editProtected?: boolean;
  deleteProtected?: boolean;
  onPrintStatement?: () => void;
  onBack: () => void;
  onEditContact: () => void;
  onDeleteContact: () => void;
  onAddTransaction: (
    type: 'debit' | 'credit',
    defaultAmount?: number,
    defaultDesc?: string,
    operationKind?: OperationKind,
  ) => void;
  onEditTransaction: (tx: LedgerTransaction) => void;
  onDeleteTransaction: (tx: LedgerTransaction) => void;
  onOpenReminder: () => void;
}

export function ContactDetailView({
  summary,
  transactions,
  settings,
  isDemoMode = false,
  editProtected = false,
  deleteProtected = false,
  onPrintStatement,
  onBack,
  onEditContact,
  onDeleteContact,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onOpenReminder,
}: ContactDetailViewProps) {
  const rowsWithRunningBalance = useMemo(() => {
    const sorted = [...transactions].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.createdAt.localeCompare(b.createdAt);
    });
    let running = 0;
    return sorted.map((tx) => {
      running = roundMoney(tx.type === 'debit' ? running + tx.amount : running - tx.amount);
      return { tx, runningBalance: running };
    });
  }, [transactions]);

  const handleSettleBalance = () => {
    if (summary.netBalance === 0) return;
    if (summary.netBalance > 0) {
      onAddTransaction(
        'credit',
        summary.netBalance,
        'تسوية وإغلاق الرصيد بالكامل',
        'for_you_payment',
      );
    } else {
      onAddTransaction(
        'debit',
        Math.abs(summary.netBalance),
        'تسوية وإغلاق الرصيد بالكامل',
        'on_you_payment',
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top action bar (hidden when printing) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="العودة إلى الحسابات"
            className="mt-1 p-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 text-slate-600 dark:text-[#b4c0ce] transition-colors shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-navy-900 dark:text-[#f4f1e8]">
              {summary.contact.name}
            </h1>
            <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mt-0.5 flex flex-wrap items-center gap-x-2">
              <span>{CATEGORY_LABELS[summary.contact.category]}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono" dir="ltr">
                {summary.contact.phone || 'بدون رقم هاتف'}
              </span>
              {summary.contact.creditLimit !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    سقف الائتمان: {formatMoney(summary.contact.creditLimit, settings.currencySymbol)}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {summary.netBalance !== 0 && (
            <button
              type="button"
              onClick={onOpenReminder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-medium transition-colors whitespace-nowrap"
            >
              {isDemoMode ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <MessageSquare className="w-3.5 h-3.5" />
              )}
              {summary.netBalance < 0 ? 'إشعار واتساب / SMS' : 'تذكير واتساب / SMS'}
            </button>
          )}
          <button
            type="button"
            onClick={() => (onPrintStatement ? onPrintStatement() : window.print())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 text-navy-800 dark:text-[#dfd9c8] text-xs font-medium transition-colors whitespace-nowrap"
          >
            {isDemoMode ? <Lock className="w-3.5 h-3.5" /> : <Printer className="w-3.5 h-3.5" />}
            طباعة كشف الحساب
          </button>
          <button
            type="button"
            onClick={onEditContact}
            aria-label="تعديل بيانات الحساب"
            title={editProtected ? 'محمي بالبصمة أو كلمة المرور — تعديل بيانات الحساب' : 'تعديل بيانات الحساب'}
            className="relative p-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 text-slate-600 dark:text-[#b4c0ce] transition-colors"
          >
            <Edit3 className="w-4 h-4" />
            {editProtected && (
              <span className="absolute -top-1 -left-1 w-3.5 h-3.5 rounded-full bg-gold-500 text-navy-950 flex items-center justify-center shadow-sm">
                <Lock className="w-2 h-2" />
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onDeleteContact}
            aria-label="حذف الحساب"
            title={deleteProtected ? 'محمي بالبصمة أو كلمة المرور وتأكيد الحذف — حذف الحساب' : 'حذف الحساب (يتطلب تأكيد)'}
            className="relative p-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            {deleteProtected && (
              <span className="absolute -top-1 -left-1 w-3.5 h-3.5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-sm">
                <Lock className="w-2 h-2" />
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Print-only official statement header */}
      <div className="print-only pb-5 mb-4 border-b border-slate-300">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3.5">
            <BrandLogo size="md" className="shadow-none border-amber-600/40" />
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{settings.businessName}</h1>
              {settings.businessAddress && (
                <p className="text-xs text-slate-600 mt-0.5">{settings.businessAddress}</p>
              )}
              {settings.businessPhone && (
                <p className="text-xs text-slate-600 font-mono" dir="ltr">
                  {settings.businessPhone}
                </p>
              )}
            </div>
          </div>
          <div className="text-left">
            <h2 className="text-lg font-bold text-slate-900">كشف حساب عميل</h2>
            <p className="text-xs text-slate-600 mt-1">تاريخ الطباعة: {formatDateArabic(todayISO())}</p>
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-slate-200 text-sm">
          <strong>اسم الحساب:</strong> {summary.contact.name} ·{' '}
          <strong>التصنيف:</strong> {CATEGORY_LABELS[summary.contact.category]}
          {summary.contact.phone ? (
            <>
              {' '}
              · <strong>الهاتف:</strong>{' '}
              <span className="font-mono" dir="ltr">
                {summary.contact.phone}
              </span>
            </>
          ) : null}
        </div>
      </div>

      {/* Summary strip */}
      <section className="print-surface grid grid-cols-1 sm:grid-cols-3 bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#e4decf] dark:divide-navy-800">
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1.5">إجمالي ما لك عليه</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(summary.totalDebit, settings.currencySymbol)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1.5">إجمالي المدفوعات / ما عليك</p>
          <p className="text-xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
            {formatMoney(summary.totalCredit, settings.currencySymbol)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1.5">
            الرصيد الصافي ({getBalanceLabel(summary.netBalance)})
          </p>
          <p
            className={`text-xl font-bold font-mono tabular-nums ${
              summary.netBalance > 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : summary.netBalance < 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-600 dark:text-[#96a7b9]'
            }`}
          >
            {formatMoney(Math.abs(summary.netBalance), settings.currencySymbol)}
          </p>
          {summary.overdueAmount > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
              منها متأخر السداد: {formatMoney(summary.overdueAmount, settings.currencySymbol)}
            </p>
          )}
        </div>
      </section>

      {/* 6 Operations quick entry bar */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-3 xl:flex xl:flex-wrap items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => onAddTransaction('debit', undefined, undefined, 'for_you_debt')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          (لك) تسجيل دين
        </button>
        <button
          type="button"
          onClick={() => onAddTransaction('credit', undefined, undefined, 'for_you_payment')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          (لك) تسديد دين
        </button>
        <button
          type="button"
          onClick={() => onAddTransaction('credit', undefined, undefined, 'on_you_debt')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
          (عليك) تسجيل دين
        </button>
        <button
          type="button"
          onClick={() => onAddTransaction('debit', undefined, undefined, 'on_you_payment')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          (عليك) تسجيل تسديد
        </button>
        <button
          type="button"
          onClick={() => onAddTransaction('debit', undefined, undefined, 'for_you_installment')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-950/55 text-emerald-800 dark:text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <CalendarRange className="w-3.5 h-3.5 shrink-0" />
          تقسيم دين لك (أقساط)
        </button>
        <button
          type="button"
          onClick={() => onAddTransaction('credit', undefined, undefined, 'on_you_installment')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-rose-600/40 bg-rose-50 dark:bg-rose-950/35 hover:bg-rose-100 dark:hover:bg-rose-950/55 text-rose-800 dark:text-rose-300 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <CalendarRange className="w-3.5 h-3.5 shrink-0" />
          تقسيم دين عليك (أقساط)
        </button>
        {summary.netBalance !== 0 && (
          <button
            type="button"
            onClick={handleSettleBalance}
            className="col-span-2 lg:col-span-3 xl:col-span-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 text-navy-900 dark:text-[#e8e3d5] text-xs font-medium transition-colors whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
            تسوية الرصيد بالكامل
          </button>
        )}
      </div>

      {summary.contact.notes && (
        <p className="text-sm text-slate-600 dark:text-[#b4c0ce] bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl px-5 py-3.5">
          <span className="font-semibold text-navy-900 dark:text-[#e8e3d5]">ملاحظات الحساب: </span>
          {summary.contact.notes}
        </p>
      )}

      {/* Detailed statement ledger table */}
      <section className="print-surface bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 flex items-center justify-between">
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
            حركة الحساب والرصيد التراكمي
          </h2>
          <span className="text-xs text-slate-500 dark:text-[#8ea0b3]">
            {transactions.length} عملية
          </span>
        </div>

        {rowsWithRunningBalance.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-[#8ea0b3]">
            لا توجد عمليات مسجلة لهذا الحساب بعد. استخدم الأزرار أعلاه لإضافة أول عملية.
          </div>
        ) : (
          <>
            {/* Mobile compact running-balance ledger (hidden when printing) */}
            <div className="md:hidden print:hidden divide-y divide-[#ece7da] dark:divide-navy-800">
              {rowsWithRunningBalance.map(({ tx, runningBalance }) => {
                return (
                  <div key={tx.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] leading-snug">
                          {tx.description}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5 flex flex-wrap items-center gap-x-1.5">
                          <span className="tabular-nums">{formatDateArabic(tx.date)}</span>
                          {formatTimeArabic(tx.createdAt) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatTimeArabic(tx.createdAt)}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{PAYMENT_METHOD_LABELS[tx.paymentMethod]}</span>
                          {tx.reference && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{tx.reference}</span>
                            </>
                          )}
                        </p>
                      </div>
                      <div className="text-left shrink-0">
                        <p
                          className={`text-sm font-mono tabular-nums font-bold ${
                            tx.type === 'debit'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {tx.type === 'debit' ? '+' : '-'}
                          {formatMoney(tx.amount, settings.currencySymbol)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                          {getTransactionOperationLabel(tx)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-[#ece7da]/70 dark:border-navy-800/80 text-xs">
                      <span className="text-slate-500 dark:text-[#8ea0b3]">
                        الرصيد:{' '}
                        <strong
                          className={`font-mono tabular-nums ${
                            runningBalance > 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : runningBalance < 0
                                ? 'text-rose-700 dark:text-rose-300'
                                : 'text-slate-500 dark:text-[#8ea0b3]'
                          }`}
                        >
                          {formatMoney(Math.abs(runningBalance), settings.currencySymbol)}{' '}
                          <span className="font-sans font-normal text-[11px]">
                            {runningBalance > 0 ? 'لك' : runningBalance < 0 ? 'عليك' : 'خالص'}
                          </span>
                        </strong>
                      </span>

                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label="تعديل العملية"
                          className="p-1.5 rounded-md text-slate-400 hover:text-navy-900 dark:hover:text-[#f4f1e8] hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx)}
                          aria-label="حذف العملية"
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop, Tablet & Print full-width balanced statement table */}
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm table-fixed">
                <thead>
                  <tr className="border-b border-[#e4decf] dark:border-navy-800 text-xs text-slate-500 dark:text-[#8ea0b3] bg-[#f4f1e8] dark:bg-navy-850/55">
                    <th className="py-3.5 px-5 text-right font-medium w-[13%] whitespace-nowrap">التاريخ</th>
                    <th className="py-3.5 px-4 text-right font-medium w-[35%]">البيان والتفاصيل</th>
                    <th className="py-3.5 px-3 text-left font-medium w-[13%] whitespace-nowrap">لك عليه</th>
                    <th className="py-3.5 px-3 text-left font-medium w-[13%] whitespace-nowrap">عليك له</th>
                    <th className="py-3.5 px-4 text-left font-medium w-[17%] whitespace-nowrap">الرصيد التراكمي</th>
                    <th className="no-print py-3.5 px-4 text-left font-medium w-[9%] whitespace-nowrap">تعديل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ece7da] dark:divide-navy-800">
                  {rowsWithRunningBalance.map(({ tx, runningBalance }) => {
                    return (
                      <tr
                        key={tx.id}
                        className="hover:bg-[#f7f5ef] dark:hover:bg-navy-850/80 transition-colors"
                      >
                        <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-[#b4c0ce] whitespace-nowrap tabular-nums">
                          <div>{formatDateArabic(tx.date)}</div>
                          {formatTimeArabic(tx.createdAt) && (
                            <div className="text-[11px] text-slate-400 dark:text-[#7f93a8] mt-0.5">
                              {formatTimeArabic(tx.createdAt)}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 min-w-0">
                          <p className="font-medium text-navy-900 dark:text-[#f4f1e8] truncate">
                            {tx.description}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 flex flex-wrap items-center gap-x-2">
                            <span
                              className={
                                tx.type === 'debit'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-rose-700 dark:text-rose-400 font-medium'
                              }
                            >
                              {getTransactionOperationLabel(tx)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{PAYMENT_METHOD_LABELS[tx.paymentMethod]}</span>
                            {tx.reference && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{tx.reference}</span>
                              </>
                            )}
                          </p>
                        </td>
                        <td className="py-3.5 px-3 text-left font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {tx.type === 'debit' ? formatMoney(tx.amount, settings.currencySymbol) : '—'}
                        </td>
                        <td className="py-3.5 px-3 text-left font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                          {tx.type === 'credit' ? formatMoney(tx.amount, settings.currencySymbol) : '—'}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-left font-mono tabular-nums font-bold whitespace-nowrap ${
                            runningBalance > 0
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : runningBalance < 0
                                ? 'text-rose-800 dark:text-rose-300'
                                : 'text-slate-500 dark:text-[#8ea0b3]'
                          }`}
                        >
                          {formatMoney(Math.abs(runningBalance), settings.currencySymbol)}
                          <span className="text-[11px] font-sans font-normal text-slate-500 dark:text-[#8ea0b3] mr-1">
                            {runningBalance > 0 ? 'لك' : runningBalance < 0 ? 'عليك' : 'خالص'}
                          </span>
                        </td>
                        <td className="no-print py-3.5 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label="تعديل العملية"
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTransaction(tx)}
                              aria-label="حذف العملية"
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Print-only signature area */}
      <div className="print-only pt-10 grid grid-cols-2 gap-12 text-center text-sm text-slate-700">
        <div>
          <p className="font-semibold mb-10">توقيع صاحب الحساب / المحاسب</p>
          <div className="border-t border-slate-400 w-48 mx-auto" />
        </div>
        <div>
          <p className="font-semibold mb-10">توقيع العميل بالمطابقة</p>
          <div className="border-t border-slate-400 w-48 mx-auto" />
        </div>
      </div>
    </div>
  );
}
