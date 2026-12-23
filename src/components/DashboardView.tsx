import { useMemo, useState } from 'react';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  Clock,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
  Store,
  TrendingUp,
  Trophy,
  UserPlus,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Contact, ContactSummary, LedgerSettings, LedgerTransaction } from '../types';
import {
  CATEGORY_LABELS,
  formatDateArabic,
  formatMoney,
  formatNumber,
  formatTimeArabic,
  getTransactionOperationLabel,
  roundMoney,
} from '../lib/format';

interface DashboardViewProps {
  summaries: ContactSummary[];
  contacts: Contact[];
  transactions: LedgerTransaction[];
  settings: LedgerSettings;
  merchantName?: string | null;
  onAddContact: () => void;
  onAddTransaction: (type?: 'debit' | 'credit', contactId?: string) => void;
  onOpenContact: (contactId: string) => void;
  onOpenReminder: (summary: ContactSummary) => void;
  onNavigateContacts: (filter?: 'overdue' | 'receivable' | 'payable') => void;
  onNavigateTransactions: () => void;
}

export function DashboardView({
  summaries,
  contacts,
  transactions,
  settings,
  merchantName,
  onAddContact,
  onAddTransaction,
  onOpenContact,
  onOpenReminder,
  onNavigateContacts,
  onNavigateTransactions,
}: DashboardViewProps) {
  const stats = useMemo(() => {
    let totalReceivable = 0; // لك
    let totalPayable = 0; // عليك
    let overdueTotal = 0;
    let overdueCount = 0;
    let activeDebtors = 0;
    let activeCreditors = 0;

    for (const s of summaries) {
      if (s.netBalance > 0) {
        totalReceivable += s.netBalance;
        activeDebtors += 1;
      } else if (s.netBalance < 0) {
        totalPayable += Math.abs(s.netBalance);
        activeCreditors += 1;
      }
      if (s.overdueAmount > 0) {
        overdueTotal += s.overdueAmount;
        overdueCount += 1;
      }
    }

    return {
      totalReceivable: roundMoney(totalReceivable),
      totalPayable: roundMoney(totalPayable),
      netPosition: roundMoney(totalReceivable - totalPayable),
      overdueTotal: roundMoney(overdueTotal),
      overdueCount,
      activeDebtors,
      activeCreditors,
    };
  }, [summaries]);

  const [chartMonths, setChartMonths] = useState<3 | 6 | 12>(6);
  const [recentFilter, setRecentFilter] = useState<'all' | 'debit' | 'credit'>('all');
  const [tipIndex, setTipIndex] = useState(0);

  const animReceivable = useAnimatedNumber(stats.totalReceivable);
  const animPayable = useAnimatedNumber(stats.totalPayable);
  const animNet = useAnimatedNumber(stats.netPosition);
  const animOverdue = useAnimatedNumber(stats.overdueTotal);

  const collectionStats = useMemo(() => {
    let totalDebits = 0;
    let totalCredits = 0;
    for (const tx of transactions) {
      if (tx.type === 'debit') totalDebits += tx.amount;
      else totalCredits += tx.amount;
    }
    const rate =
      totalDebits > 0
        ? Math.min(100, Math.round((Math.min(totalCredits, totalDebits) / totalDebits) * 100))
        : 0;
    const settledCount = summaries.filter(
      (s) => s.netBalance === 0 && (s.totalDebit > 0 || s.totalCredit > 0),
    ).length;
    return {
      totalDebits: roundMoney(totalDebits),
      totalCredits: roundMoney(totalCredits),
      rate,
      settledCount,
    };
  }, [transactions, summaries]);

  const animCollectionRate = useAnimatedNumber(collectionStats.rate, 750);

  const motivationalTips = useMemo(() => {
    const tips: string[] = [];
    if (stats.overdueCount > 0) {
      tips.push(
        `تذكير لطيف اليوم لـ ${stats.overdueCount === 1 ? 'حساب واحد' : `${stats.overdueCount} حسابات`} يعزز تدفقك النقدي بسرعة.`,
      );
    } else {
      tips.push('انتظامك بالمتابعة أبقى دفترك خالياً من أي ديون متأخرة — استمر بهذا الإيقاع.');
    }
    if (collectionStats.settledCount > 0) {
      tips.push(
        `تم تسوية ${collectionStats.settledCount} ${collectionStats.settledCount === 1 ? 'حساب' : 'حسابات'} بالكامل — إنجاز رائع يستحق المتابعة.`,
      );
    }
    tips.push('تسجيل كل عملية فور حدوثها يوفر وقت المراجعة ويبقي أرصدتك دقيقة دائماً.');
    tips.push('استخدم النسخ الاحتياطي المضغوط للاحتفاظ بكشوف PDF منظمة لكل عميل بأمان.');
    return tips;
  }, [stats.overdueCount, collectionStats.settledCount]);

  const safeTipIndex = tipIndex % motivationalTips.length;

  const motivationHeadline = useMemo(() => {
    if (transactions.length === 0) {
      return 'بداية موفقة — سجّل أول عملية لبدء تتبع إنجازاتك المالية';
    }
    if (stats.overdueCount === 0 && collectionStats.rate >= 75) {
      return 'إنجاز ممتاز — انضباطك في التحصيل بمستوى متقدم!';
    }
    if (stats.overdueCount === 0) {
      return 'دفترك منتظم تماماً — لا توجد أي متأخرات عليك متابعتها الآن';
    }
    if (collectionStats.rate >= 50) {
      return 'تقدم قوي — خطوة متابعة سريعة اليوم ترفع نسبة التحصيل أكثر';
    }
    return 'أنت على المسار الصحيح — ابدأ بمتابعة أعلى المستحقات أولاً';
  }, [transactions.length, stats.overdueCount, collectionStats.rate]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    return h < 12 ? 'صباح الخير' : h < 18 ? 'طاب يومك' : 'مساء الخير';
  }, []);

  const totalVolume = stats.totalReceivable + stats.totalPayable;
  const receivablePct = totalVolume > 0 ? Math.round((stats.totalReceivable / totalVolume) * 100) : 50;

  const ringRadius = 25;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (Math.max(0, Math.min(100, animCollectionRate)) / 100) * ringCircumference;
  const isStrongPerformance = stats.overdueCount === 0 && transactions.length > 0;

  const monthlySeries = useMemo(() => {
    const now = new Date();
    const buckets: { key: string; label: string; debit: number; credit: number }[] = [];
    for (let i = chartMonths - 1; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('ar-SA', { month: 'short' });
      buckets.push({ key, label, debit: 0, credit: 0 });
    }
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));
    for (const tx of transactions) {
      const key = tx.date.slice(0, 7);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (tx.type === 'debit') bucket.debit = roundMoney(bucket.debit + tx.amount);
      else bucket.credit = roundMoney(bucket.credit + tx.amount);
    }
    return buckets;
  }, [transactions, chartMonths]);

  const overdueList = useMemo(
    () =>
      summaries
        .filter((s) => s.overdueAmount > 0)
        .sort((a, b) => b.daysOverdue - a.daysOverdue)
        .slice(0, 5),
    [summaries],
  );

  const contactMap = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const recentTransactions = useMemo(
    () =>
      [...transactions]
        .filter((tx) => (recentFilter === 'all' ? true : tx.type === recentFilter))
        .sort((a, b) => {
          if (a.date !== b.date) return b.date.localeCompare(a.date);
          return b.createdAt.localeCompare(a.createdAt);
        })
        .slice(0, 6),
    [transactions, recentFilter],
  );

  const isDark = settings.theme === 'dark';

  return (
    <div className="space-y-6">
      {/* Header row with live greeting & quick actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-gold-700 dark:text-gold-400 mb-1">
            {greeting} · {merchantName?.trim() || settings.ownerName || settings.businessName}
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-navy-900 dark:text-[#f4f1e8] tracking-tight">
              نظرة عامة على الدفتر
            </h1>
            {merchantName?.trim() && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gold-500/12 border border-gold-500/35 text-xs font-semibold text-gold-800 dark:text-gold-300">
                <Store className="w-3.5 h-3.5 shrink-0" />
                {merchantName.trim()}
              </span>
            )}
          </div>
          <p className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-[#8ea0b3] mt-1">
            <span
              className="w-2 h-2 rounded-full bg-emerald-500 animate-soft-pulse shrink-0"
              aria-hidden="true"
            />
            <span>
              {settings.businessName} · {contacts.length} حساب · {transactions.length} عملية مسجلة
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={onAddContact}
            className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 hover:border-gold-500/40 text-navy-900 dark:text-[#e8e3d5] text-sm font-medium whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            حساب جديد
          </button>
          <button
            type="button"
            onClick={() => onAddTransaction('debit')}
            className="btn-press btn-gold-shimmer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm shadow-sm hover:shadow-md hover:shadow-gold-500/25 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            تسجيل عملية
          </button>
        </div>
      </div>

      {/* Motivational progress banner with animated collection ring */}
      <section className="stagger-1 interactive-card relative overflow-hidden rounded-2xl border border-[#e4decf] dark:border-navy-800 bg-gradient-to-l from-white via-[#fcfaf4] to-[#f7f1e1] dark:from-navy-900 dark:via-navy-850 dark:to-[#11243a] p-4 sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -left-12 w-44 h-44 rounded-full bg-gold-400/15 dark:bg-gold-500/12 blur-2xl animate-ambient-glow"
        />

        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="relative shrink-0 mt-0.5">
              <span
                aria-hidden="true"
                className={`absolute inset-0 rounded-xl animate-ring-glow ${
                  isStrongPerformance
                    ? 'bg-emerald-500/25 dark:bg-emerald-400/25'
                    : 'bg-gold-500/25 dark:bg-gold-400/25'
                }`}
              />
              <div
                className={`relative w-11 h-11 rounded-xl flex items-center justify-center border animate-float-gentle ${
                  isStrongPerformance
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-400'
                    : 'bg-gold-50 dark:bg-navy-900 border-gold-300/60 dark:border-gold-500/40 text-gold-700 dark:text-gold-400'
                }`}
              >
                {isStrongPerformance ? (
                  <Trophy className="w-5 h-5" />
                ) : collectionStats.rate >= 45 ? (
                  <TrendingUp className="w-5 h-5" />
                ) : (
                  <Sparkles className="w-5 h-5" />
                )}
              </div>
            </div>

            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                {motivationHeadline}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p
                  key={safeTipIndex}
                  className="animate-tip-fade text-xs text-slate-600 dark:text-[#9eb0c4] leading-relaxed"
                >
                  {motivationalTips[safeTipIndex]}
                </p>
                <button
                  type="button"
                  onClick={() => setTipIndex((prev) => prev + 1)}
                  title="عرض نصيحة تحفيزية أخرى"
                  className="btn-press inline-flex items-center gap-1 text-[11px] font-semibold text-gold-700 dark:text-gold-400 hover:text-gold-600 dark:hover:text-gold-300 whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  نصيحة أخرى
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#e4decf]/70 dark:border-navy-800">
            {stats.overdueCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateContacts('overdue')}
                className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-300/70 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5" />
                متابعة المتأخرين
              </button>
            )}

            <div
              className="flex items-center gap-2.5"
              title="نسبة الدفعات المسددة إلى إجمالي الديون المسجلة"
            >
              <div className="text-left">
                <p className="text-[11px] font-medium text-slate-500 dark:text-[#8ea0b3]">
                  نسبة التحصيل
                </p>
                <p className="text-xs font-semibold text-navy-900 dark:text-[#e8e3d5] tabular-nums">
                  {collectionStats.settledCount > 0
                    ? `${collectionStats.settledCount} حساب مسوّى`
                    : `${transactions.length} عملية مسجلة`}
                </p>
              </div>
              <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
                <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60" aria-hidden="true">
                  <circle
                    cx="30"
                    cy="30"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4.5"
                    className="text-[#e4decf] dark:text-navy-700"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r={ringRadius}
                    fill="none"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className={`transition-all duration-700 ease-out ${
                      collectionStats.rate >= 70
                        ? 'stroke-emerald-500 dark:stroke-emerald-400'
                        : 'stroke-gold-500 dark:stroke-gold-400'
                    }`}
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-xs font-bold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8]">
                  {Math.round(animCollectionRate)}%
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4-column interactive KPI strip */}
      <section className="stagger-2 interactive-card grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl divide-y sm:divide-y-0 sm:grid-rows-2 xl:grid-rows-1 divide-[#e4decf] dark:divide-navy-800 overflow-hidden">
        <button
          type="button"
          onClick={() => onNavigateContacts('receivable')}
          className="group relative text-right p-5 hover:bg-[#f4f1e8] dark:hover:bg-navy-850/80 transition-all xl:border-l border-[#e4decf] dark:border-navy-800 sm:border-l active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-[#8ea0b3] mb-2">
            <span>إجمالي الديون لك</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400 transition-transform duration-200 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(animReceivable, settings.currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-1.5">
            {stats.activeDebtors} حساب لك عليه رصيد
          </p>
          <span
            aria-hidden="true"
            className="absolute bottom-0 inset-x-0 h-[2px] bg-emerald-500/70 scale-x-0 group-hover:scale-x-100 origin-right transition-transform duration-200"
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigateContacts('payable')}
          className="group relative text-right p-5 hover:bg-[#f4f1e8] dark:hover:bg-navy-850/80 transition-all xl:border-l border-[#e4decf] dark:border-navy-800 active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-[#8ea0b3] mb-2">
            <span>إجمالي الديون عليك</span>
            <ArrowDownLeft className="w-4 h-4 text-rose-600 dark:text-rose-400 transition-transform duration-200 group-hover:-translate-x-0.5 group-hover:translate-y-0.5" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
            {formatMoney(animPayable, settings.currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-1.5">
            {stats.activeCreditors} حساب عليك له رصيد
          </p>
          <span
            aria-hidden="true"
            className="absolute bottom-0 inset-x-0 h-[2px] bg-rose-500/70 scale-x-0 group-hover:scale-x-100 origin-right transition-transform duration-200"
          />
        </button>

        <div className="p-5 sm:border-t xl:border-t-0 sm:border-l border-[#e4decf] dark:border-navy-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-[#8ea0b3] mb-2">
              <span>صافي المركز المالي</span>
              <span className="text-slate-400 dark:text-slate-500">
                {stats.netPosition > 0 ? 'فائض لك' : stats.netPosition < 0 ? 'التزام عليك' : 'متوازن'}
              </span>
            </div>
            <p
              className={`text-2xl font-bold font-mono tabular-nums ${
                stats.netPosition > 0
                  ? 'text-navy-900 dark:text-[#f4f1e8]'
                  : stats.netPosition < 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-600 dark:text-[#96a7b9]'
              }`}
            >
              {formatMoney(animNet, settings.currencySymbol, true)}
            </p>
          </div>
          <div className="mt-2.5 space-y-1">
            <div
              className="h-1.5 w-full rounded-full bg-rose-500/25 dark:bg-rose-500/30 overflow-hidden"
              title={`لك ${receivablePct}% · عليك ${100 - receivablePct}%`}
            >
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500 ease-out"
                style={{ width: `${receivablePct}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] flex items-center justify-between">
              <span>لك {receivablePct}%</span>
              <span>عليك {100 - receivablePct}%</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateContacts('overdue')}
          className="group relative text-right p-5 hover:bg-[#f4f1e8] dark:hover:bg-navy-850/80 transition-all sm:border-t xl:border-t-0 border-[#e4decf] dark:border-navy-800 active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-[#8ea0b3] mb-2">
            <span>ديون متأخرة السداد</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 transition-transform duration-200 group-hover:rotate-12" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {formatMoney(animOverdue, settings.currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-1.5">
            {stats.overdueCount > 0
              ? `${stats.overdueCount} حساب تجاوز موعد الاستحقاق`
              : 'لا توجد متأخرات حالياً'}
          </p>
          <span
            aria-hidden="true"
            className="absolute bottom-0 inset-x-0 h-[2px] bg-amber-500/70 scale-x-0 group-hover:scale-x-100 origin-right transition-transform duration-200"
          />
        </button>
      </section>

      {/* Main split: Chart + Overdue Alerts */}
      <div className="stagger-3 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="interactive-card lg:col-span-7 bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                حركة الديون والتحصيل (آخر {chartMonths} أشهر)
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                مقارنة المبالغ المسجلة لك مقابل الدفعات المستلمة
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div
                className="inline-flex items-center p-0.5 rounded-lg bg-[#f1ede2] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800"
                role="group"
                aria-label="الفترة الزمنية للرسم البياني"
              >
                {([3, 6, 12] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setChartMonths(m)}
                    aria-pressed={chartMonths === m}
                    className={`btn-press px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap ${
                      chartMonths === m
                        ? 'bg-white dark:bg-navy-900 text-gold-700 dark:text-gold-300 shadow-sm'
                        : 'text-slate-600 dark:text-[#96a7b9] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                    }`}
                  >
                    {m} ش
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-[#b4c0ce]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-gold-500" />
                  لك
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#7b93ab] dark:bg-[#3a628d]" />
                  عليك
                </span>
              </div>
            </div>
          </div>

          <div className="h-[270px] w-full mt-auto" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={monthlySeries}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                barGap={6}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#17304c' : '#e4decf'}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: isDark ? '#96a7b9' : '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: isDark ? '#96a7b9' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                  tickFormatter={(val: number) =>
                    val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : String(val)
                  }
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(23,48,76,0.55)' : 'rgba(241,222,155,0.22)' }}
                  contentStyle={{
                    backgroundColor: isDark ? '#0c1a2a' : '#ffffff',
                    borderColor: isDark ? '#214266' : '#e4decf',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: isDark ? '#f4f1e8' : '#0c1a2a',
                    direction: 'rtl',
                    textAlign: 'right',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    `${formatNumber(Number(value) || 0)} ${settings.currencySymbol}`,
                    name === 'debit' ? 'ديون مسجلة (لك)' : 'دفعات / سداد (عليك)',
                  ]}
                />
                <Bar dataKey="debit" fill="#c9a23f" radius={[5, 5, 0, 0]} maxBarSize={30} />
                <Bar
                  dataKey="credit"
                  fill={isDark ? '#3a628d' : '#7b93ab'}
                  radius={[5, 5, 0, 0]}
                  maxBarSize={30}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Overdue reminders list */}
        <div className="interactive-card lg:col-span-5 bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                مستحقات بحاجة للمتابعة
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                حسابات تجاوزت تاريخ الاستحقاق
              </p>
            </div>
            {overdueList.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigateContacts('overdue')}
                className="text-xs font-medium text-gold-700 dark:text-gold-300 hover:underline whitespace-nowrap"
              >
                عرض الكل
              </button>
            )}
          </div>

          {overdueList.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-500 dark:text-[#8ea0b3]">
              <div className="relative mb-3">
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-emerald-500/20 dark:bg-emerald-400/20 animate-ring-glow"
                />
                <div className="relative w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400 animate-float-gentle">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
              </div>
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                ممتاز! جميع حساباتك منتظمة بلا تأخير
              </p>
              <p className="text-xs mt-1 max-w-[240px]">
                متابعتك المستمرة حافظت على سجل سداد نظيف وجاهز دائماً.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#ece7da] dark:divide-navy-800 flex-1">
              {overdueList.map((s) => (
                <div key={s.contact.id} className="py-3 first:pt-0 last:pb-0 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenContact(s.contact.id)}
                    className="flex-1 text-right min-w-0 group"
                  >
                    <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] group-hover:text-gold-700 dark:group-hover:text-gold-300 truncate transition-colors">
                      {s.contact.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                      {CATEGORY_LABELS[s.contact.category]} · متأخر {s.daysOverdue} يوم
                    </p>
                  </button>
                  <div className="text-left shrink-0">
                    <p className="text-sm font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                      {formatMoney(s.overdueAmount, settings.currencySymbol)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenReminder(s)}
                    title="إرسال تذكير واتساب / SMS"
                    aria-label={`تذكير ${s.contact.name} عبر واتساب أو SMS`}
                    className="p-2 rounded-lg text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors shrink-0"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent transactions with live quick-filter */}
      <section className="stagger-4 interactive-card bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              أحدث العمليات المسجلة
            </h2>
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[#f1ede2] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800"
              role="group"
              aria-label="تصفية أحدث العمليات"
            >
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'debit', label: 'لك' },
                  { id: 'credit', label: 'عليك' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRecentFilter(tab.id)}
                  aria-pressed={recentFilter === tab.id}
                  className={`btn-press px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap ${
                    recentFilter === tab.id
                      ? 'bg-white dark:bg-navy-900 text-gold-700 dark:text-gold-300 shadow-sm'
                      : 'text-slate-600 dark:text-[#96a7b9] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onNavigateTransactions}
            className="group inline-flex items-center gap-1 text-xs font-medium text-gold-700 dark:text-gold-300 hover:underline whitespace-nowrap"
          >
            سجل العمليات الكامل
            <ChevronLeft className="w-3.5 h-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-600 dark:text-[#96a7b9] mb-4">
              {recentFilter === 'all'
                ? 'لم يتم تسجيل أي عمليات مالية بعد.'
                : 'لا توجد عمليات مطابقة لهذا التصنيف حالياً.'}
            </p>
            {recentFilter === 'all' && (
              <button
                type="button"
                onClick={() => onAddTransaction('debit')}
                className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                تسجيل أول عملية
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#ece7da] dark:border-navy-800 text-xs text-slate-500 dark:text-[#8ea0b3]">
                  <th className="py-3 px-5 text-right font-medium">الحساب</th>
                  <th className="py-3 px-4 text-right font-medium">البيان</th>
                  <th className="py-3 px-4 text-right font-medium whitespace-nowrap">النوع</th>
                  <th className="py-3 px-4 text-right font-medium whitespace-nowrap">التاريخ</th>
                  <th className="py-3 px-5 text-left font-medium whitespace-nowrap">المبلغ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece7da] dark:divide-navy-800">
                {recentTransactions.map((tx) => {
                  const contact = contactMap.get(tx.contactId);
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-[#f7f5ef] dark:hover:bg-navy-850/80 transition-colors"
                    >
                      <td className="py-3 px-5 font-medium text-navy-900 dark:text-[#f4f1e8] whitespace-nowrap">
                        {contact ? (
                          <button
                            type="button"
                            onClick={() => onOpenContact(contact.id)}
                            className="hover:text-gold-700 dark:hover:text-gold-300 transition-colors"
                          >
                            {contact.name}
                          </button>
                        ) : (
                          'حساب محذوف'
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-[#b4c0ce] max-w-xs truncate">
                        {tx.description}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        <span
                          className={
                            tx.type === 'debit'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-rose-700 dark:text-rose-400 font-medium'
                          }
                        >
                          {getTransactionOperationLabel(tx)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-[#8ea0b3] whitespace-nowrap tabular-nums">
                        <div>{formatDateArabic(tx.date)}</div>
                        {formatTimeArabic(tx.createdAt) && (
                          <div className="text-[10px] text-slate-400 dark:text-[#7f93a8]">
                            {formatTimeArabic(tx.createdAt)}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-5 text-left font-mono tabular-nums font-semibold whitespace-nowrap ${
                          tx.type === 'debit'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {tx.type === 'debit' ? '+' : '-'}
                        {formatMoney(tx.amount, settings.currencySymbol)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
