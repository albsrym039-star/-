import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AUTO_SYNC_INTERVAL_SECONDS,
  DRIVE_BACKUP_FILE_NAME,
  type CloudSyncStatus,
  type DriveBackupMeta,
} from '../lib/googleDriveSync';
import { formatBytes, formatDateTimeArabic } from '../lib/format';

export interface CloudSyncUIState {
  user: User | null;
  status: CloudSyncStatus;
  remoteMeta: DriveBackupMeta | null;
  backupFileName?: string;
  awaitingInitialChoice: boolean;
  lastSyncedAt: string | null;
  autoSyncEnabled: boolean;
  nextSyncSeconds: number;
  hasUnsyncedChanges: boolean;
  errorMessage: string | null;
  isSigningIn: boolean;
  isRestoring: boolean;
}

interface CloudSyncCardProps {
  id?: string;
  cloud: CloudSyncUIState;
  onConnect: () => void;
  onDisconnect: () => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onSyncNow: () => void;
  onRequestRestore: () => void;
  onConfirmInitialUpload: () => void;
}

function GoogleLogo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-5 h-5 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function CloudSyncCard({
  id,
  cloud,
  onConnect,
  onDisconnect,
  onToggleAutoSync,
  onSyncNow,
  onRequestRestore,
  onConfirmInitialUpload,
}: CloudSyncCardProps) {
  const activeFileName = cloud.remoteMeta?.name || cloud.backupFileName || DRIVE_BACKUP_FILE_NAME;
  const isConnected =
    Boolean(cloud.user) &&
    cloud.status !== 'disconnected' &&
    cloud.status !== 'needs_reauth';

  const statusMeta = (() => {
    switch (cloud.status) {
      case 'syncing':
        return {
          label: 'جارٍ المزامنة الآن...',
          cls: 'bg-gold-500/15 text-gold-700 dark:text-gold-300 border-gold-500/35',
          Icon: Loader2,
          spin: true,
        };
      case 'checking':
        return {
          label: 'جارٍ الفحص...',
          cls: 'bg-gold-500/15 text-gold-700 dark:text-gold-300 border-gold-500/35',
          Icon: Loader2,
          spin: true,
        };
      case 'synced':
        return {
          label: cloud.hasUnsyncedChanges ? 'توجد تعديلات بانتظار الرفع' : 'متزامن ومحدّث',
          cls: cloud.hasUnsyncedChanges
            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
          Icon: cloud.hasUnsyncedChanges ? CloudUpload : CheckCircle2,
          spin: false,
        };
      case 'ready':
        return {
          label: 'متصل — بانتظار تأكيد النسخة',
          cls: 'bg-gold-500/15 text-gold-700 dark:text-gold-300 border-gold-500/35',
          Icon: Cloud,
          spin: false,
        };
      case 'offline':
        return {
          label: 'دون اتصال بالإنترنت',
          cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          Icon: CloudOff,
          spin: false,
        };
      case 'needs_reauth':
        return {
          label: 'يلزم إعادة الربط',
          cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          Icon: AlertTriangle,
          spin: false,
        };
      case 'error':
        return {
          label: 'تعذرت المزامنة',
          cls: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
          Icon: AlertTriangle,
          spin: false,
        };
      default:
        return {
          label: 'غير متصل',
          cls: 'bg-slate-100 dark:bg-navy-800 text-slate-600 dark:text-[#96a7b9] border-[#e4decf] dark:border-navy-700',
          Icon: CloudOff,
          spin: false,
        };
    }
  })();

  const StatusIcon = statusMeta.Icon;

  return (
    <section
      id={id}
      className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-5 scroll-mt-20"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-gold-100/70 dark:bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/30 flex items-center justify-center shrink-0">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              المزامنة السحابية والنسخ الاحتياطي التلقائي (Google Drive)
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
              حفظ وتحديث تلقائي كل {AUTO_SYNC_INTERVAL_SECONDS} ثانية (وعند الخروج من التطبيق أو عودة الاتصال) على حساب Google Drive الخاص بك
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap self-start sm:self-center ${statusMeta.cls}`}
        >
          <StatusIcon className={`w-3.5 h-3.5 ${statusMeta.spin ? 'animate-spin' : ''}`} />
          {statusMeta.label}
        </span>
      </div>

      {/* Disconnected or needs re-auth state */}
      {!isConnected && (
        <div className="p-4 sm:p-5 rounded-xl bg-[#f7f5ef] dark:bg-navy-850/70 border border-[#e4decf] dark:border-navy-800 space-y-4">
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8]">
              {cloud.status === 'needs_reauth'
                ? 'أعد ربط حساب Google Drive لاستئناف المزامنة التلقائية'
                : `اربط حساب Google Drive لحماية دفترك سحابياً كل ${AUTO_SYNC_INTERVAL_SECONDS} ثانية`}
            </p>
            <p className="text-xs text-slate-600 dark:text-[#9eb0c3] leading-relaxed">
              {cloud.user?.email && cloud.status === 'needs_reauth' ? (
                <>
                  أنت مسجل الدخول بحساب <strong className="font-mono">{cloud.user.email}</strong>،
                  لكن إذن الوصول المؤقت انتهى بعد إعادة تحميل الصفحة. اضغط الزر أدناه لتجديد الربط.
                </>
              ) : (
                <>
                  بياناتك المحلية محفوظة وآمنة بالكامل على جهازك حتى بدون تسجيل الدخول. عند الربط،
                  ينشئ التطبيق ملف النسخة الاحتياطية الخاص بحسابك فقط ({' '}
                  <span className="font-mono" dir="ltr">{activeFileName}</span>) ولا يطّلع على أي
                  ملفات أخرى في حسابك.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onConnect}
              disabled={cloud.isSigningIn}
              className="inline-flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg bg-white hover:bg-slate-50 text-[#1f1f1f] border border-[#dadce0] shadow-xs text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {cloud.isSigningIn ? (
                <Loader2 className="w-5 h-5 animate-spin text-navy-700" />
              ) : (
                <GoogleLogo />
              )}
              <span>
                {cloud.status === 'needs_reauth'
                  ? 'إعادة الربط بحساب Google'
                  : 'تسجيل الدخول بحساب Google'}
              </span>
            </button>

            {cloud.status === 'needs_reauth' && (
              <button
                type="button"
                onClick={onDisconnect}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#e4decf] dark:border-navy-700 text-xs font-medium text-slate-600 dark:text-[#b4c0ce] hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                تسجيل الخروج
              </button>
            )}
          </div>
        </div>
      )}

      {/* Connected state */}
      {isConnected && (
        <div className="space-y-4">
          {/* Account bar + auto-sync toggle */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl bg-[#f7f5ef] dark:bg-navy-850/70 border border-[#e4decf] dark:border-navy-800">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">الحساب المرتبط</p>
              <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] truncate mt-0.5">
                {cloud.user?.displayName || 'مستخدم Google'}{' '}
                {cloud.user?.email && (
                  <span className="font-mono font-normal text-xs text-slate-500 dark:text-[#98abc0]">
                    ({cloud.user.email})
                  </span>
                )}
              </p>
            </div>

            {!cloud.awaitingInitialChoice && (
              <label className="inline-flex items-center gap-3 cursor-pointer select-none shrink-0">
                <div className="text-left">
                  <span className="block text-xs font-semibold text-navy-900 dark:text-[#f4f1e8]">
                    النسخ التلقائي كل {AUTO_SYNC_INTERVAL_SECONDS} ثانية
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-[#8ea0b3] font-mono tabular-nums">
                    {cloud.autoSyncEnabled
                      ? cloud.status === 'syncing'
                        ? 'جارٍ الرفع...'
                        : cloud.status === 'offline'
                          ? 'بانتظار عودة الإنترنت'
                          : `الفحص القادم خلال ${cloud.nextSyncSeconds} ث`
                      : 'متوقف مؤقتاً'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cloud.autoSyncEnabled}
                  onClick={() => onToggleAutoSync(!cloud.autoSyncEnabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                    cloud.autoSyncEnabled
                      ? 'bg-gold-500'
                      : 'bg-slate-300 dark:bg-navy-700'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      cloud.autoSyncEnabled ? '-translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
            )}
          </div>

          {/* Initial choice when an existing remote backup is discovered */}
          {cloud.awaitingInitialChoice && cloud.remoteMeta && (
            <div className="p-4 rounded-xl bg-gold-50/70 dark:bg-gold-500/10 border border-gold-400/50 dark:border-gold-500/35 space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-bold text-navy-900 dark:text-gold-200">
                  تم العثور على نسخة احتياطية سابقة في Google Drive
                </p>
                <p className="text-xs text-slate-700 dark:text-[#dfd9c8] leading-relaxed">
                  تاريخ آخر تحديث سحابي:{' '}
                  <strong>{formatDateTimeArabic(cloud.remoteMeta.modifiedTime)}</strong> · الحجم:{' '}
                  <strong className="font-mono tabular-nums">
                    {formatBytes(cloud.remoteMeta.sizeBytes)}
                  </strong>
                  . اختر الإجراء المطلوب قبل تفعيل التحديث التلقائي كل {AUTO_SYNC_INTERVAL_SECONDS}{' '}
                  ثانية حتى لا يتم استبدال بياناتك بالخطأ:
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onRequestRestore}
                  disabled={cloud.isRestoring}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-xs transition-colors disabled:opacity-60"
                >
                  {cloud.isRestoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CloudDownload className="w-3.5 h-3.5" />
                  )}
                  استعادة النسخة السحابية
                </button>
                <button
                  type="button"
                  onClick={onConfirmInitialUpload}
                  disabled={cloud.status === 'syncing'}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-slate-50 dark:hover:bg-navy-800 text-navy-900 dark:text-[#f4f1e8] text-xs font-medium transition-colors"
                >
                  <CloudUpload className="w-3.5 h-3.5 text-gold-700 dark:text-gold-400" />
                  رفع بيانات هذا الجهاز وتفعيل المزامنة
                </button>
              </div>
            </div>
          )}

          {/* First-time setup when no remote backup exists yet */}
          {cloud.awaitingInitialChoice && !cloud.remoteMeta && cloud.status !== 'checking' && (
            <div className="p-4 rounded-xl bg-gold-50/70 dark:bg-gold-500/10 border border-gold-400/50 dark:border-gold-500/35 space-y-3">
              <p className="text-sm font-bold text-navy-900 dark:text-gold-200">
                لا توجد نسخة احتياطية سابقة في حسابك
              </p>
              <p className="text-xs text-slate-700 dark:text-[#dfd9c8] leading-relaxed">
                اضغط أدناه لإنشاء ملف النسخة الاحتياطية (
                <span className="font-mono" dir="ltr">{activeFileName}</span>) ورفع بيانات دفترك،
                وسيبدأ التطبيق بعد ذلك بتحديثه تلقائياً كل {AUTO_SYNC_INTERVAL_SECONDS} ثانية عند
                أي تغيير.
              </p>
              <button
                type="button"
                onClick={onConfirmInitialUpload}
                disabled={cloud.status === 'syncing'}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-xs transition-colors"
              >
                <CloudUpload className="w-4 h-4" />
                رفع أول نسخة وتفعيل المزامنة التلقائية
              </button>
            </div>
          )}

          {/* Metadata grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-[#ece7da] dark:border-navy-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">اسم الملف السحابي</p>
              <p
                className="text-xs font-mono text-navy-900 dark:text-[#f4f1e8] mt-1 truncate"
                dir="ltr"
                title={activeFileName}
              >
                {activeFileName}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">آخر نسخة سحابية</p>
              <p className="text-xs font-medium text-navy-900 dark:text-[#e8e3d5] mt-1">
                {cloud.lastSyncedAt || cloud.remoteMeta?.modifiedTime
                  ? formatDateTimeArabic(cloud.lastSyncedAt ?? cloud.remoteMeta!.modifiedTime)
                  : 'لم يتم الرفع بعد'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">حجم النسخة السحابية</p>
              <p className="text-xs font-semibold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8] mt-1">
                {cloud.remoteMeta ? formatBytes(cloud.remoteMeta.sizeBytes) : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">دورة الفحص التلقائي</p>
              <p className="text-xs font-semibold text-gold-700 dark:text-gold-300 mt-1">
                كل {AUTO_SYNC_INTERVAL_SECONDS} ثانية
              </p>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            {!cloud.awaitingInitialChoice && (
              <>
                <button
                  type="button"
                  onClick={onSyncNow}
                  disabled={cloud.status === 'syncing' || cloud.status === 'checking'}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-xs transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${cloud.status === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  مزامنة الآن
                </button>

                <button
                  type="button"
                  onClick={onRequestRestore}
                  disabled={
                    cloud.isRestoring ||
                    !cloud.remoteMeta ||
                    cloud.status === 'syncing'
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 text-navy-900 dark:text-[#e8e3d5] text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {cloud.isRestoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CloudDownload className="w-3.5 h-3.5 text-gold-700 dark:text-gold-400" />
                  )}
                  استعادة من Google Drive
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onDisconnect}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 text-xs font-medium text-slate-600 dark:text-[#b4c0ce] hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              فصل الحساب
            </button>
          </div>
        </div>
      )}

      {cloud.errorMessage && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <p className="leading-relaxed">{cloud.errorMessage}</p>
          </div>
          {isConnected && cloud.status === 'error' && (
            <button
              type="button"
              onClick={onSyncNow}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <RefreshCw className="w-3 h-3" />
              إعادة المحاولة
            </button>
          )}
        </div>
      )}
    </section>
  );
}
