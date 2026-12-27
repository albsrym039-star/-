import { useState } from 'react';
import {
  CheckCircle2,
  Database,
  HardDrive,
  History,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { LedgerDatabase, RecoverySnapshot, StorageDiagnostics } from '../types';
import { formatBytes, formatDateTimeArabic, formatMoney } from '../lib/format';

interface EmbeddedMemoryCardProps {
  database: LedgerDatabase;
  diagnostics: StorageDiagnostics | null;
  snapshots: RecoverySnapshot[];
  isProtected?: boolean;
  onSyncVault: () => Promise<void> | void;
  onRestoreVault: () => void;
  onRunIntegrityCheck: () => void;
  onRequestPersistentStorage: () => void;
  onCreateSnapshot: (reason: string) => void;
  onRestoreSnapshot: (snap: RecoverySnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  withGuardIfProtected: (description: string, action: () => void) => void;
}

export function EmbeddedMemoryCard({
  database,
  diagnostics,
  snapshots,
  isProtected = false,
  onSyncVault,
  onRestoreVault,
  onRunIntegrityCheck,
  onRequestPersistentStorage,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  withGuardIfProtected,
}: EmbeddedMemoryCardProps) {
  const [syncing, setSyncing] = useState(false);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await onSyncVault();
    } finally {
      setSyncing(false);
    }
  };

  const quota = diagnostics?.browserQuotaBytes ?? null;
  const usage = diagnostics?.browserUsageBytes ?? diagnostics?.bytesUsed ?? 0;
  const quotaPct =
    quota && quota > 0 ? Math.min(100, Math.max(0.4, (usage / quota) * 100)) : 0;

  const layers = [
    {
      id: 'idb',
      title: 'قاعدة البيانات المفهرسة',
      subtitle: `IndexedDB v${diagnostics?.schemaVersion ?? 2}`,
      active: Boolean(diagnostics?.normalizedStores),
      statusLabel: diagnostics?.normalizedStores ? 'متزامنة' : 'جارٍ التهيئة',
    },
    {
      id: 'mirror',
      title: 'النسخة المرآة السريعة',
      subtitle: 'LocalStorage Mirror',
      active: Boolean(diagnostics?.mirrorSynced && !diagnostics?.mirrorSkippedDueToSize),
      statusLabel: diagnostics?.mirrorSkippedDueToSize
        ? 'متجاوزة للحجم (>3.5 م.ب)'
        : diagnostics?.mirrorSynced
          ? 'متطابقة'
          : 'قيد المزامنة',
    },
    {
      id: 'opfs',
      title: 'الملف الخاص المدمج',
      subtitle: 'OPFS Private File',
      active: Boolean(diagnostics?.opfsSynced),
      statusLabel: !diagnostics?.opfsSupported
        ? 'غير مدعوم بهذا المتصفح'
        : diagnostics?.opfsSynced
          ? 'محفوظ ومطابق'
          : 'سيُزامن تلقائياً',
    },
    {
      id: 'cache',
      title: 'خزينة الكاش المدمجة',
      subtitle: 'Cache Storage Vault',
      active: Boolean(diagnostics?.cacheVaultSynced),
      statusLabel:
        diagnostics?.cacheVaultSupported === false
          ? 'غير مدعوم بهذا المتصفح'
          : diagnostics?.cacheVaultSynced
            ? 'محفوظ ومطابق'
            : 'سيُزامن تلقائياً',
    },
  ];

  const activeLayersCount =
    diagnostics?.memoryLayersActive ?? layers.filter((l) => l.active).length;

  return (
    <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700/80 rounded-2xl p-6 space-y-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl border bg-gold-500/15 border-gold-500/35 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              الذاكرة المدمجة للتطبيق
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
              تُحفظ بياناتك تلقائياً في 4 طبقات تخزين مدمجة داخل التطبيق مع بصمة تحقق للسلامة والاستعادة التلقائية عند أي عطل.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRequestPersistentStorage}
          className={`btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 self-start sm:self-center ${
            diagnostics?.persisted
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-gold-500 hover:bg-gold-400 text-navy-950'
          }`}
        >
          <Lock className="w-3.5 h-3.5" />
          <span>{diagnostics?.persisted ? 'التخزين الدائم مفعّل' : 'تفعيل الحماية الدائمة'}</span>
        </button>
      </div>

      {/* Layers grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {layers.map((layer) => (
          <div
            key={layer.id}
            className={`rounded-xl border p-3.5 space-y-1.5 transition-colors ${
              layer.active
                ? 'border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-950/20'
                : 'border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] truncate">
                {layer.title}
              </p>
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  layer.active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-300 dark:text-navy-600'
                }`}
              />
            </div>
            <p className="text-[10px] font-mono text-slate-500 dark:text-[#8ea0b3] truncate">
              {layer.subtitle}
            </p>
            <p
              className={`text-[11px] font-semibold ${
                layer.active
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-500 dark:text-[#8ea0b3]'
              }`}
            >
              {layer.statusLabel}
            </p>
          </div>
        ))}
      </div>

      {/* Capacity & Checksum panel */}
      <div className="rounded-xl bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700/80 p-4 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <p className="text-slate-500 dark:text-[#8ea0b3]">الطبقات النشطة</p>
            <p className="font-bold text-navy-900 dark:text-[#f4f1e8] mt-0.5 inline-flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400" />
              <span>{activeLayersCount} / 4 طبقات</span>
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-[#8ea0b3]">حجم بياناتك الفعلي</p>
            <p className="font-bold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8] mt-0.5">
              {formatBytes(diagnostics?.bytesUsed ?? 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-[#8ea0b3]">السعة المتاحة على الجهاز</p>
            <p className="font-bold font-mono tabular-nums text-gold-700 dark:text-gold-300 mt-0.5">
              {quota ? formatBytes(quota) : 'غير محددة'}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-[#8ea0b3]">بصمة السلامة</p>
            <p className="font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5">
              {diagnostics?.integrityChecksum ?? '—'}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-navy-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gold-500 transition-all duration-300"
              style={{ width: `${quota ? quotaPct : 1}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#8ea0b3]">
            <span>
              المستخدم من ذاكرة التطبيق: {formatBytes(usage)}
              {diagnostics?.opfsBytes ? ` · ملف OPFS: ${formatBytes(diagnostics.opfsBytes)}` : ''}
            </span>
            <span>
              آخر حفظ: {formatDateTimeArabic(diagnostics?.lastSavedAt ?? database.lastSavedAt)}
            </span>
          </div>
        </div>
      </div>

      {/* Vault Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => void handleSync()}
          disabled={syncing}
          className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-gold-500 hover:bg-gold-400 text-navy-950 transition-colors disabled:opacity-60"
        >
          {syncing ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          <span>{syncing ? 'جارٍ المزامنة...' : 'حفظ في الذاكرة المدمجة الآن'}</span>
        </button>

        <button
          type="button"
          onClick={onRunIntegrityCheck}
          className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border border-[#d8d0bd] dark:border-navy-600 bg-[#faf8f2] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8] hover:border-gold-500/60 transition-colors"
        >
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>فحص وإصلاح السلامة</span>
        </button>

        <button
          type="button"
          onClick={() =>
            withGuardIfProtected('استعادة البيانات من الذاكرة المدمجة', onRestoreVault)
          }
          className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border border-[#d8d0bd] dark:border-navy-600 bg-[#faf8f2] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8] hover:border-gold-500/60 transition-colors"
        >
          <Database className="w-4 h-4 text-gold-700 dark:text-gold-400" />
          <span>استعادة من الذاكرة المدمجة</span>
        </button>
      </div>

      {/* Recovery Snapshots */}
      <div className="pt-4 border-t border-[#ece7da] dark:border-navy-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-gold-700 dark:text-gold-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8]">
                نقاط الاستعادة الداخلية ({snapshots.length} / 6)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                نسخ تلقائية محفوظة داخل الذاكرة المدمجة قبل عمليات الحذف أو الاستيراد
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onCreateSnapshot('نقطة استعادة يدوية من التاجر')}
            className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gold-500/40 bg-gold-500/10 hover:bg-gold-500/20 text-xs font-bold text-gold-800 dark:text-gold-300 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>حفظ نقطة الآن</span>
          </button>
        </div>

        {snapshots.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] py-2">
            لا توجد نقاط استعادة محفوظة بعد. اضغط «حفظ نقطة الآن» لإنشاء أول نقطة أمان داخل الذاكرة المدمجة.
          </p>
        ) : (
          <div className="divide-y divide-[#ece7da] dark:divide-navy-800 rounded-xl border border-[#ece7da] dark:border-navy-800 bg-[#faf8f2]/70 dark:bg-navy-950/60 overflow-hidden">
            {snapshots.slice(0, 6).map((snap) => (
              <div
                key={snap.id}
                className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] truncate">
                    {snap.reason}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                    {formatDateTimeArabic(snap.createdAt)} · {snap.contactsCount} حساب ·{' '}
                    {snap.transactionsCount} عملية · صافي:{' '}
                    <span className="font-mono tabular-nums">
                      {formatMoney(snap.netBalance, database.settings.currencySymbol)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      withGuardIfProtected('استعادة نقطة سابقة من الذاكرة المدمجة', () =>
                        onRestoreSnapshot(snap),
                      )
                    }
                    className="btn-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 hover:border-gold-500/50 text-[11px] font-bold text-navy-900 dark:text-[#e8e3d5] transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>استعادة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      withGuardIfProtected('حذف نقطة استعادة', () => onDeleteSnapshot(snap.id))
                    }
                    aria-label="حذف نقطة الاستعادة"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {isProtected && (
          <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
            <span>عمليات الاستعادة والحذف من الذاكرة المدمجة محمية بقفل الأمان المفعل.</span>
          </p>
        )}
      </div>
    </section>
  );
}
