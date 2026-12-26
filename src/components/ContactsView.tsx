import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  FolderArchive,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { ContactCategory, ContactSummary, LedgerSettings } from '../types';
import {
  CATEGORY_LABELS,
  formatDateArabic,
  formatDateTimeArabic,
  formatMoney,
  getBalanceLabel,
} from '../lib/format';

export type BalanceFilter = 'all' | 'receivable' | 'payable' | 'overdue' | 'settled';
type SortOption = 'balance_desc' | 'recent' | 'name' | 'overdue';

interface ContactsViewProps {
  summaries: ContactSummary[];
  settings: LedgerSettings;
  initialFilter?: BalanceFilter;
  isExportingZip?: boolean;
  lastZipUpdatedAt?: string | null;
  isDemoMode?: boolean;
  demoContactLimit?: number;
  onExportClientsZip: () => void;
  onAddContact: () => void;
  onOpenContact: (contactId: string) => void;
  onQuickTransaction: (contactId: string, type: 'debit' | 'credit') => void;
  onOpenReminder: (summary: ContactSummary) => void;
}

export function ContactsView({
  summaries,
  settings,
  initialFilter = 'all',
  isExportingZip = false,
  lastZipUpdatedAt = null,
  isDemoMode = false,
  demoContactLimit = 2,
  onExportClientsZip,
  onAddContact,
  onOpenContact,
  onQuickTransaction,
  onOpenReminder,
}: ContactsViewProps) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [balanceFilter, setBalanceFilter] = useState<BalanceFilter>(initialFilter);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ContactCategory>('all');
  const [sortBy, setSortBy] = useState<SortOption>('balance_desc');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [visibleCount, setVisibleCount] = useState(50);

  useEffect(() => {
    setVisibleCount(50);
  }, [deferredSearch, balanceFilter, categoryFilter, sortBy, viewMode]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = summaries.filter((s) => {
      if (categoryFilter !== 'all' && s.contact.category !== categoryFilter) return false;
      if (balanceFilter === 'receivable' && s.netBalance <= 0) return false;
      if (balanceFilter === 'payable' && s.netBalance >= 0) return false;
      if (balanceFilter === 'overdue' && s.overdueAmount <= 0) return false;
      if (balanceFilter === 'settled' && s.netBalance !== 0) return false;
      if (!q) return true;
      return (
        s.contact.name.toLowerCase().includes(q) ||
        s.contact.phone.toLowerCase().includes(q) ||
        s.contact.notes.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return a.contact.name.localeCompare(b.contact.name, 'ar');
        case 'recent':
          return (b.lastTransactionDate ?? '').localeCompare(a.lastTransactionDate ?? '');
        case 'overdue':
          return b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount;
        case 'balance_desc':
        default:
          return Math.abs(b.netBalance) - Math.abs(a.netBalance);
      }
    });
  }, [summaries, deferredSearch, balanceFilter, categoryFilter, sortBy]);

  const visibleItems = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const remainingCount = filtered.length - visibleItems.length;

  const filterTabs: { id: BalanceFilter; label: string }[] = [
    { id: 'all', label: 'الكل' },
    { id: 'receivable', label: 'لك عليهم' },
    { id: 'payable', label: 'عليك لهم' },
    { id: 'overdue', label: 'متأخرون' },
    { id: 'settled', label: 'خالص' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 dark:text-[#f4f1e8] tracking-tight">
            الحسابات والعملاء
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mt-1">
            عرض {filtered.length} من أصل {summaries.length} حساب
            {lastZipUpdatedAt && (
              <span className="text-xs text-gold-700 dark:text-gold-400">
                {' '}
                · آخر تحديث لملف ZIP: {formatDateTimeArabic(lastZipUpdatedAt)}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={onExportClientsZip}
            disabled={isExportingZip}
            title="تنزيل وتحديث ملف مضغوط ZIP يحتوي على ملف PDF منفصل لكل عميل"
            className="btn-press inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-gold-500/45 bg-gold-500/10 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 text-sm font-semibold whitespace-nowrap disabled:opacity-60"
          >
            {isDemoMode ? (
              <Lock className="w-4 h-4" />
            ) : isExportingZip ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FolderArchive className="w-4 h-4" />
            )}
            {isExportingZip ? 'جارٍ تجهيز ZIP...' : 'نسخ احتياطي ZIP'}
          </button>
          <button
            type="button"
            onClick={onAddContact}
            className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm whitespace-nowrap"
          >
            {isDemoMode && summaries.length >= demoContactLimit ? (
              <Lock className="w-4 h-4" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            {isDemoMode
              ? `إضافة حساب (${Math.min(summaries.length, demoContactLimit)}/${demoContactLimit})`
              : 'إضافة حساب'}
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم أو رقم الهاتف أو الملاحظات..."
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

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | ContactCategory)}
              aria-label="تصفية حسب التصنيف"
              className="px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-xs font-medium text-navy-800 dark:text-[#dfd9c8] focus:outline-none"
            >
              <option value="all">جميع التصنيفات</option>
              {(Object.keys(CATEGORY_LABELS) as ContactCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="ترتيب الحسابات"
              className="px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-xs font-medium text-navy-800 dark:text-[#dfd9c8] focus:outline-none"
            >
              <option value="balance_desc">الأعلى رصيداً</option>
              <option value="recent">الأحدث حركة</option>
              <option value="overdue">الأكثر تأخراً</option>
              <option value="name">الاسم (أ - ي)</option>
            </select>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-navy-850">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="عرض جدول"
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-[#f4f1e8] shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="عرض بطاقات"
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-[#f4f1e8] shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Interactive segmented filter tabs */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-navy-850 overflow-x-auto">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setBalanceFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                balanceFilter === tab.id
                  ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-[#f4f1e8] shadow-sm'
                  : 'text-slate-600 dark:text-[#96a7b9] hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-12 text-center">
          <Users className="w-10 h-10 mx-auto mb-3 text-slate-300 dark:text-slate-700" />
          <p className="text-base font-semibold text-navy-900 dark:text-[#e8e3d5] mb-1">
            لا توجد حسابات مطابقة
          </p>
          <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mb-5">
            جرّب تغيير معايير البحث أو أضف حساب عميل أو مورد جديد.
          </p>
          <button
            type="button"
            onClick={onAddContact}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" />
            إضافة حساب جديد
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl overflow-hidden w-full">
          {/* Mobile edge-to-edge ledger list (no horizontal scroll) */}
          <div className="md:hidden divide-y divide-[#ece7da] dark:divide-navy-800">
            {visibleItems.map((s) => (
              <div key={s.contact.id} className="cv-auto p-4 space-y-3">
                <button
                  type="button"
                  onClick={() => onOpenContact(s.contact.id)}
                  className="w-full text-right flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-navy-900 dark:text-[#f4f1e8] truncate">
                      {s.contact.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 truncate">
                      {CATEGORY_LABELS[s.contact.category]} · {s.transactionsCount} عملية ·{' '}
                      {formatDateArabic(s.lastTransactionDate)}
                    </p>
                    {s.contact.phone && (
                      <p className="text-[11px] font-mono text-slate-500 dark:text-[#8ea0b3] mt-0.5 text-right" dir="ltr">
                        {s.contact.phone}
                      </p>
                    )}
                  </div>
                  <div className="text-left shrink-0">
                    <p
                      className={`text-base font-mono tabular-nums font-bold ${
                        s.netBalance > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : s.netBalance < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500 dark:text-[#8ea0b3]'
                      }`}
                    >
                      {formatMoney(Math.abs(s.netBalance), settings.currencySymbol)}
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        s.overdueAmount > 0
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-slate-500 dark:text-[#8ea0b3]'
                      }`}
                    >
                      {getBalanceLabel(s.netBalance)}
                      {s.overdueAmount > 0 ? ` · ${s.daysOverdue}ي` : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onQuickTransaction(s.contact.id, 'debit')}
                    className="flex-1 py-2 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 active:opacity-80 transition-colors"
                  >
                    + دين (لك)
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickTransaction(s.contact.id, 'credit')}
                    className="flex-1 py-2 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 active:opacity-80 transition-colors"
                  >
                    - سداد (عليك)
                  </button>
                  {s.netBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenReminder(s)}
                      title="تذكير واتساب / SMS"
                      aria-label={`تذكير ${s.contact.name}`}
                      className="p-2 rounded-lg border border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#b4c0ce] hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors shrink-0"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop & Tablet full-width balanced table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm table-fixed">
              <thead>
                <tr className="border-b border-[#e4decf] dark:border-navy-800 text-xs text-slate-500 dark:text-[#8ea0b3] bg-[#f4f1e8] dark:bg-navy-850/55">
                  <th className="py-3.5 px-5 text-right font-medium w-[28%]">الاسم والتصنيف</th>
                  <th className="py-3.5 px-4 text-right font-medium w-[15%] whitespace-nowrap">رقم الهاتف</th>
                  <th className="py-3.5 px-4 text-right font-medium w-[13%] whitespace-nowrap">آخر حركة</th>
                  <th className="py-3.5 px-4 text-left font-medium w-[14%] whitespace-nowrap">صافي الرصيد</th>
                  <th className="py-3.5 px-4 text-right font-medium w-[14%] whitespace-nowrap">الحالة</th>
                  <th className="py-3.5 px-5 text-left font-medium w-[16%] whitespace-nowrap">إجراءات سريعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece7da] dark:divide-navy-800">
                {visibleItems.map((s) => (
                  <tr
                    key={s.contact.id}
                    className="hover:bg-[#f7f5ef] dark:hover:bg-navy-850/80 transition-colors"
                  >
                    <td className="py-3.5 px-5 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenContact(s.contact.id)}
                        className="text-right group block w-full min-w-0"
                      >
                        <p className="font-semibold text-navy-900 dark:text-[#f4f1e8] group-hover:text-gold-700 dark:group-hover:text-gold-300 truncate transition-colors">
                          {s.contact.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 truncate">
                          {CATEGORY_LABELS[s.contact.category]} · {s.transactionsCount} عملية
                        </p>
                      </button>
                    </td>
                    <td
                      className="py-3.5 px-4 text-xs font-mono text-slate-600 dark:text-[#b4c0ce] text-right whitespace-nowrap truncate"
                      dir="ltr"
                    >
                      {s.contact.phone || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-[#8ea0b3] whitespace-nowrap tabular-nums">
                      {formatDateArabic(s.lastTransactionDate)}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-left font-mono tabular-nums font-bold whitespace-nowrap ${
                        s.netBalance > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : s.netBalance < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500 dark:text-[#8ea0b3]'
                      }`}
                    >
                      {formatMoney(Math.abs(s.netBalance), settings.currencySymbol)}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap truncate">
                      <span
                        className={
                          s.overdueAmount > 0
                            ? 'text-amber-700 dark:text-amber-400 font-medium'
                            : s.netBalance > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : s.netBalance < 0
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-slate-500 dark:text-[#8ea0b3]'
                        }
                      >
                        {getBalanceLabel(s.netBalance)}
                        {s.overdueAmount > 0 ? ` · متأخر ${s.daysOverdue} يوم` : ''}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-left whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onQuickTransaction(s.contact.id, 'debit')}
                          className="px-2.5 py-1.5 rounded-md text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                        >
                          + دين
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickTransaction(s.contact.id, 'credit')}
                          className="px-2.5 py-1.5 rounded-md text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                        >
                          - سداد
                        </button>
                        {s.netBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenReminder(s)}
                            title="تذكير واتساب / SMS"
                            aria-label={`تذكير ${s.contact.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
                          >
                            <MessageSquare className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
          {visibleItems.map((s) => (
            <div
              key={s.contact.id}
              className="cv-auto bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-gold-500/40 transition-colors"
            >
              <button
                type="button"
                onClick={() => onOpenContact(s.contact.id)}
                className="text-right group"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] group-hover:text-gold-700 dark:group-hover:text-gold-300 truncate transition-colors">
                      {s.contact.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                      {CATEGORY_LABELS[s.contact.category]} · {s.transactionsCount} عملية
                    </p>
                  </div>
                  <div className="text-left shrink-0">
                    <p
                      className={`text-lg font-mono tabular-nums font-bold ${
                        s.netBalance > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : s.netBalance < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500 dark:text-[#8ea0b3]'
                      }`}
                    >
                      {formatMoney(Math.abs(s.netBalance), settings.currencySymbol)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                      {getBalanceLabel(s.netBalance)}
                    </p>
                  </div>
                </div>
                {s.overdueAmount > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-3">
                    مستحق متأخر: {formatMoney(s.overdueAmount, settings.currencySymbol)} ({s.daysOverdue} يوم)
                  </p>
                )}
              </button>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#ece7da] dark:border-navy-800">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onQuickTransaction(s.contact.id, 'debit')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                  >
                    + دين
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickTransaction(s.contact.id, 'credit')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                  >
                    - سداد
                  </button>
                </div>

                {s.netBalance > 0 ? (
                  <button
                    type="button"
                    onClick={() => onOpenReminder(s)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-[#b4c0ce] hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    تذكير
                  </button>
                ) : (
                  <span className="text-xs text-slate-400 tabular-nums">
                    {formatDateArabic(s.lastTransactionDate)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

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
