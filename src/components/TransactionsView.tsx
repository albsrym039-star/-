import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import type { Contact, LedgerSettings, LedgerTransaction, PaymentMethod } from '../types';
import {
  formatDateArabic,
  formatMoney,
  formatTimeArabic,
  getTransactionOperationLabel,
  PAYMENT_METHOD_LABELS,
  roundMoney,
} from '../lib/format';

interface TransactionsViewProps {
  transactions: LedgerTransaction[];
  contacts: Contact[];
  settings: LedgerSettings;
  onAddTransaction: (type?: 'debit' | 'credit') => void;
  onEditTransaction: (tx: LedgerTransaction) => void;
  onDeleteTransaction: (tx: LedgerTransaction) => void;
  onOpenContact: (contactId: string) => void;
}

export function TransactionsView({
  transactions,
  contacts,
  settings,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onOpenContact,
}: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [typeFilter, setTypeFilter] = useState<'all' | 'debit' | 'credit'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);

  useEffect(() => {
    setVisibleCount(50);
  }, [deferredSearch, typeFilter, methodFilter, fromDate, toDate]);

  const contactMap = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return [...transactions]
      .filter((tx) => {
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (methodFilter !== 'all' && tx.paymentMethod !== methodFilter) return false;
        if (fromDate && tx.date < fromDate) return false;
        if (toDate && tx.date > toDate) return false;
        if (!q) return true;
        const contactName = contactMap.get(tx.contactId)?.name ?? '';
        return (
          contactName.toLowerCase().includes(q) ||
          tx.description.toLowerCase().includes(q) ||
          (tx.reference ?? '').toLowerCase().includes(q) ||
          (tx.notes ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [transactions, deferredSearch, typeFilter, methodFilter, fromDate, toDate, contactMap]);

  const visibleTransactions = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );
  const remainingCount = filtered.length - visibleTransactions.length;

  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const tx of filtered) {
      if (tx.type === 'debit') debit += tx.amount;
      else credit += tx.amount;
    }
    return {
      debit: roundMoney(debit),
      credit: roundMoney(credit),
      net: roundMoney(debit - credit),
    };
  }, [filtered]);

  const hasFilters = Boolean(
    search || typeFilter !== 'all' || methodFilter !== 'all' || fromDate || toDate,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 dark:text-[#f4f1e8] tracking-tight">
            سجل العمليات العام
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mt-1">
            عرض {filtered.length} من أصل {transactions.length} عملية مسجلة
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onAddTransaction('debit')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            تسجيل عملية
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-12 gap-3">
          <div className="relative col-span-2 md:col-span-5">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم، الوصف، أو رقم المرجع..."
              className="w-full pr-10 pl-9 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 [&::-webkit-search-cancel-button]:hidden"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="مسح البحث"
                className="p-1 rounded-md text-slate-400 hover:text-navy-900 dark:hover:text-[#f4f1e8] absolute left-2 top-1/2 -translate-y-1/2 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
            aria-label="طريقة التسديد"
            className="col-span-2 md:col-span-2 px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-xs font-medium text-navy-800 dark:text-[#dfd9c8] focus:outline-none"
          >
            <option value="all">كل طرق التسديد</option>
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => (
              <option key={method} value={method}>
                {PAYMENT_METHOD_LABELS[method]}
              </option>
            ))}
          </select>

          <input
            type="date"
            dir="ltr"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="من تاريخ"
            className="col-span-1 md:col-span-2 px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-xs font-mono text-navy-800 dark:text-[#dfd9c8] focus:outline-none min-w-0"
          />

          <input
            type="date"
            dir="ltr"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="إلى تاريخ"
            className="col-span-1 md:col-span-2 px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-xs font-mono text-navy-800 dark:text-[#dfd9c8] focus:outline-none min-w-0"
          />

          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('all');
                setMethodFilter('all');
                setFromDate('');
                setToDate('');
              }}
              className="col-span-2 md:col-span-1 px-2 py-2 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap"
            >
              مسح
            </button>
          ) : (
            <div className="hidden md:block md:col-span-1" />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-navy-850">
            {[
              { id: 'all' as const, label: 'الكل' },
              { id: 'debit' as const, label: 'لك عليه (ديون)' },
              { id: 'credit' as const, label: 'عليك له (دفعات)' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === tab.id
                    ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-[#f4f1e8] shadow-sm'
                    : 'text-slate-600 dark:text-[#96a7b9] hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
            <span className="text-slate-500 dark:text-[#8ea0b3]">
              لك:{' '}
              <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(totals.debit, settings.currencySymbol)}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-[#8ea0b3]">
              عليك:{' '}
              <strong className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                {formatMoney(totals.credit, settings.currencySymbol)}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-[#8ea0b3]">
              الصافي:{' '}
              <strong className="font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8]">
                {formatMoney(totals.net, settings.currencySymbol, true)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Responsive ledger list (mobile) + full-width table (desktop/tablet) */}
      <div className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl overflow-hidden w-full">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500 dark:text-[#8ea0b3]">
            لا توجد عمليات مطابقة لعوامل التصفية الحالية.
          </div>
        ) : (
          <>
            {/* Mobile compact transaction list */}
            <div className="md:hidden divide-y divide-[#ece7da] dark:divide-navy-800">
              {visibleTransactions.map((tx) => {
                const contact = contactMap.get(tx.contactId);
                return (
                  <div key={tx.id} className="cv-auto p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {contact ? (
                          <button
                            type="button"
                            onClick={() => onOpenContact(contact.id)}
                            className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8] truncate block max-w-full text-right"
                          >
                            {contact.name}
                          </button>
                        ) : (
                          <span className="text-sm text-slate-400">حساب غير موجود</span>
                        )}
                        <p className="text-xs text-slate-600 dark:text-[#b4c0ce] mt-0.5 leading-snug">
                          {tx.description}
                        </p>
                      </div>
                      <p
                        className={`text-sm font-mono tabular-nums font-bold whitespace-nowrap shrink-0 ${
                          tx.type === 'debit'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {tx.type === 'debit' ? '+' : '-'}
                        {formatMoney(tx.amount, settings.currencySymbol)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                      <div className="truncate">
                        <span
                          className={
                            tx.type === 'debit'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-rose-700 dark:text-rose-400 font-medium'
                          }
                        >
                          {getTransactionOperationLabel(tx)}
                        </span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatDateArabic(tx.date)}</span>
                        {formatTimeArabic(tx.createdAt) && (
                          <>
                            <span className="mx-1" aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatTimeArabic(tx.createdAt)}</span>
                          </>
                        )}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{PAYMENT_METHOD_LABELS[tx.paymentMethod]}</span>
                        {tx.reference && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono">{tx.reference}</span>
                          </>
                        )}
                      </div>

                      <div className="inline-flex items-center gap-1 shrink-0">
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

            {/* Desktop & Tablet full-width balanced table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm table-fixed">
                <thead>
                  <tr className="border-b border-[#e4decf] dark:border-navy-800 text-xs text-slate-500 dark:text-[#8ea0b3] bg-[#f4f1e8] dark:bg-navy-850/55">
                    <th className="py-3.5 px-5 text-right font-medium w-[13%] whitespace-nowrap">التاريخ</th>
                    <th className="py-3.5 px-4 text-right font-medium w-[19%] whitespace-nowrap">الحساب</th>
                    <th className="py-3.5 px-4 text-right font-medium w-[33%]">البيان والمرجع</th>
                    <th className="py-3.5 px-4 text-right font-medium w-[12%] whitespace-nowrap">طريقة التسديد</th>
                    <th className="py-3.5 px-4 text-left font-medium w-[14%] whitespace-nowrap">المبلغ</th>
                    <th className="py-3.5 px-5 text-left font-medium w-[9%] whitespace-nowrap">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ece7da] dark:divide-navy-800">
                  {visibleTransactions.map((tx) => {
                    const contact = contactMap.get(tx.contactId);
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
                        <td className="py-3.5 px-4 font-medium text-navy-900 dark:text-[#f4f1e8] truncate">
                          {contact ? (
                            <button
                              type="button"
                              onClick={() => onOpenContact(contact.id)}
                              className="hover:text-gold-700 dark:hover:text-gold-300 transition-colors truncate max-w-full text-right block"
                            >
                              {contact.name}
                            </button>
                          ) : (
                            <span className="text-slate-400">حساب غير موجود</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 min-w-0">
                          <p className="text-navy-900 dark:text-[#e8e3d5] truncate">
                            {tx.description}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 flex items-center gap-x-2 truncate">
                            <span
                              className={
                                tx.type === 'debit'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-rose-700 dark:text-rose-400 font-medium'
                              }
                            >
                              {getTransactionOperationLabel(tx)}
                            </span>
                            {tx.reference && <span aria-hidden="true">·</span>}
                            {tx.reference && <span className="font-mono">{tx.reference}</span>}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-[#8ea0b3] whitespace-nowrap truncate">
                          {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-left font-mono tabular-nums font-semibold whitespace-nowrap ${
                            tx.type === 'debit'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {tx.type === 'debit' ? '+' : '-'}
                          {formatMoney(tx.amount, settings.currencySymbol)}
                        </td>
                        <td className="py-3.5 px-5 text-left whitespace-nowrap">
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
      </div>

      {remainingCount > 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + 50)}
            className="btn-press px-5 py-2.5 rounded-xl border border-gold-500/40 bg-white dark:bg-navy-900 hover:bg-gold-500/10 text-sm font-semibold text-navy-900 dark:text-gold-200 transition-colors"
          >
            عرض المزيد (متبقي {remainingCount})
          </button>
        </div>
      )}
    </div>
  );
}
