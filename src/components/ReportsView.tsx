import { useMemo } from 'react';
import { Printer } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ContactCategory, ContactSummary, LedgerSettings, LedgerTransaction } from '../types';
import {
  CATEGORY_LABELS,
  formatMoney,
  formatNumber,
  roundMoney,
} from '../lib/format';

interface ReportsViewProps {
  summaries: ContactSummary[];
  transactions: LedgerTransaction[];
  settings: LedgerSettings;
  onOpenContact: (contactId: string) => void;
}

export function ReportsView({
  summaries,
  transactions,
  settings,
  onOpenContact,
}: ReportsViewProps) {
  const analytics = useMemo(() => {
    let totalAllDebits = 0;
    let totalAllCredits = 0;
    let totalReceivable = 0;
    let totalPayable = 0;

    for (const tx of transactions) {
      if (tx.type === 'debit') totalAllDebits += tx.amount;
      else totalAllCredits += tx.amount;
    }

    const aging = {
      current: 0,
      d1to30: 0,
      d31to60: 0,
      over60: 0,
    };

    const byCategory = new Map<ContactCategory, { label: string; receivable: number; payable: number }>(
      (['customer', 'supplier', 'personal', 'other'] as ContactCategory[]).map((cat) => [
        cat,
        { label: CATEGORY_LABELS[cat], receivable: 0, payable: 0 },
      ]),
    );

    for (const s of summaries) {
      const catEntry = byCategory.get(s.contact.category)!;
      if (s.netBalance > 0) {
        totalReceivable += s.netBalance;
        catEntry.receivable = roundMoney(catEntry.receivable + s.netBalance);

        const nonOverdue = Math.max(0, roundMoney(s.netBalance - s.overdueAmount));
        aging.current = roundMoney(aging.current + nonOverdue);

        if (s.overdueAmount > 0) {
          if (s.daysOverdue <= 30) aging.d1to30 = roundMoney(aging.d1to30 + s.overdueAmount);
          else if (s.daysOverdue <= 60) aging.d31to60 = roundMoney(aging.d31to60 + s.overdueAmount);
          else aging.over60 = roundMoney(aging.over60 + s.overdueAmount);
        }
      } else if (s.netBalance < 0) {
        const abs = Math.abs(s.netBalance);
        totalPayable += abs;
        catEntry.payable = roundMoney(catEntry.payable + abs);
      }
    }

    const collectionRate =
      totalAllDebits > 0
        ? Math.min(100, Math.round((Math.min(totalAllCredits, totalAllDebits) / totalAllDebits) * 100))
        : 0;

    const topDebtors = [...summaries]
      .filter((s) => s.netBalance > 0)
      .sort((a, b) => b.netBalance - a.netBalance)
      .slice(0, 5);

    const topCreditors = [...summaries]
      .filter((s) => s.netBalance < 0)
      .sort((a, b) => a.netBalance - b.netBalance)
      .slice(0, 5);

    return {
      totalAllDebits: roundMoney(totalAllDebits),
      totalAllCredits: roundMoney(totalAllCredits),
      totalReceivable: roundMoney(totalReceivable),
      totalPayable: roundMoney(totalPayable),
      collectionRate,
      agingData: [
        { name: 'جارية (غير متأخرة)', value: aging.current, color: '#c9a23f' },
        { name: 'متأخرة 1-30 يوم', value: aging.d1to30, color: '#d97706' },
        { name: 'متأخرة 31-60 يوم', value: aging.d31to60, color: '#ea580c' },
        { name: 'أكثر من 60 يوم', value: aging.over60, color: '#dc2626' },
      ],
      categoryData: Array.from(byCategory.values()),
      topDebtors,
      topCreditors,
    };
  }, [summaries, transactions]);

  const isDark = settings.theme === 'dark';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 dark:text-[#f4f1e8] tracking-tight">
            التقارير والتحليلات المالية
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mt-1">
            تحليل أعمار الديون، نسبة التحصيل، وأعلى الأرصدة المفتوحة
          </p>
        </div>

        <div className="no-print flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            طباعة التقرير
          </button>
        </div>
      </div>

      {/* Summary metrics */}
      <section className="print-surface grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#e4decf] dark:divide-navy-800">
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1">إجمالي الديون المسجلة</p>
          <p className="text-xl font-bold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8]">
            {formatMoney(analytics.totalAllDebits, settings.currencySymbol)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1">إجمالي المدفوعات المقيدة</p>
          <p className="text-xl font-bold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8]">
            {formatMoney(analytics.totalAllCredits, settings.currencySymbol)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1">نسبة التحصيل الكلية</p>
          <p className="text-xl font-bold font-mono tabular-nums text-gold-700 dark:text-gold-300">
            {analytics.collectionRate}%
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-1">الرصيد المتبقي لك</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(analytics.totalReceivable, settings.currencySymbol)}
          </p>
        </div>
      </section>

      {/* Charts grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="print-surface bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5">
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] mb-1">
            توزيع أعمار الديون المستحقة لك
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-5">
            تصنيف الأرصدة حسب مدة التأخر عن تاريخ الاستحقاق
          </p>

          <div className="h-[250px] w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.agingData}
                layout="vertical"
                margin={{ top: 0, right: 16, left: 10, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke={isDark ? '#17304c' : '#e4decf'}
                />
                <XAxis
                  type="number"
                  tick={{ fill: isDark ? '#96a7b9' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={122}
                  tick={{ fill: isDark ? '#dfd9c8' : '#0c1a2a', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(23,48,76,0.5)' : 'rgba(241,222,155,0.2)' }}
                  contentStyle={{
                    backgroundColor: isDark ? '#0c1a2a' : '#ffffff',
                    borderColor: isDark ? '#214266' : '#e4decf',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: isDark ? '#f4f1e8' : '#0c1a2a',
                    direction: 'rtl',
                    textAlign: 'right',
                  }}
                  formatter={(value: unknown) => [
                    `${formatNumber(Number(value) || 0)} ${settings.currencySymbol}`,
                    'المبلغ',
                  ]}
                />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={28}>
                  {analytics.agingData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="print-surface bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5">
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] mb-1">
            الأرصدة حسب التصنيف
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mb-5">
            توزيع ما لك وما عليك بين العملاء والموردين والحسابات الشخصية
          </p>

          <div className="h-[250px] w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.categoryData}
                margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
                barGap={6}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#17304c' : '#e4decf'}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: isDark ? '#dfd9c8' : '#0c1a2a', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: isDark ? '#96a7b9' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(23,48,76,0.5)' : 'rgba(241,222,155,0.2)' }}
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
                    name === 'receivable' ? 'لك عليه' : 'عليك له',
                  ]}
                />
                <Bar dataKey="receivable" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="payable" fill="#dc2626" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Debtors & Creditors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="print-surface bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5">
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] mb-4">
            أعلى الحسابات المستحقة لك
          </h2>
          {analytics.topDebtors.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-[#8ea0b3]">لا توجد أرصدة مستحقة لك حالياً.</p>
          ) : (
            <div className="divide-y divide-[#ece7da] dark:divide-navy-800">
              {analytics.topDebtors.map((s, idx) => (
                <div key={s.contact.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenContact(s.contact.id)}
                    className="text-right flex items-center gap-3 min-w-0 group"
                  >
                    <span className="text-xs font-mono text-slate-400 w-5">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] group-hover:text-gold-700 dark:group-hover:text-gold-300 truncate transition-colors">
                        {s.contact.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                        {CATEGORY_LABELS[s.contact.category]}
                        {s.daysOverdue > 0 ? ` · متأخر ${s.daysOverdue} يوم` : ''}
                      </p>
                    </div>
                  </button>
                  <span className="font-mono tabular-nums font-bold text-sm text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {formatMoney(s.netBalance, settings.currencySymbol)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="print-surface bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-5">
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] mb-4">
            أعلى الالتزامات عليك
          </h2>
          {analytics.topCreditors.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-[#8ea0b3]">لا توجد التزامات مستحقة عليك حالياً.</p>
          ) : (
            <div className="divide-y divide-[#ece7da] dark:divide-navy-800">
              {analytics.topCreditors.map((s, idx) => (
                <div key={s.contact.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenContact(s.contact.id)}
                    className="text-right flex items-center gap-3 min-w-0 group"
                  >
                    <span className="text-xs font-mono text-slate-400 w-5">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] group-hover:text-gold-700 dark:group-hover:text-gold-300 truncate transition-colors">
                        {s.contact.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                        {CATEGORY_LABELS[s.contact.category]}
                      </p>
                    </div>
                  </button>
                  <span className="font-mono tabular-nums font-bold text-sm text-rose-700 dark:text-rose-400 whitespace-nowrap">
                    {formatMoney(Math.abs(s.netBalance), settings.currencySymbol)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
