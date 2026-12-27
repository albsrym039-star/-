import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  MoreVertical,
  RefreshCw,
  Share,
  Smartphone,
  Sparkles,
  SquarePlus,
  X,
} from 'lucide-react';
import {
  buildOpenInChromeUrl,
  getInstallPromptState,
  subscribeInstallPrompt,
  triggerDirectInstall,
} from '../lib/installPrompt';

export type InstallPlatform = 'android' | 'ios' | 'desktop';

export function detectInstallPlatform(): InstallPlatform {
  if (typeof navigator === 'undefined') return 'android';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

interface InstallAppModalProps {
  open: boolean;
  apkDownloadUrl?: string;
  hasUpdate?: boolean;
  latestVersion?: string;
  onDownloadApk?: () => void;
  onReloadUpdate?: () => void;
  onClose: () => void;
  onCopied: () => void;
  onInstalled?: () => void;
}

export function InstallAppModal({
  open,
  apkDownloadUrl,
  hasUpdate = false,
  latestVersion,
  onDownloadApk,
  onReloadUpdate,
  onClose,
  onCopied,
  onInstalled,
}: InstallAppModalProps) {
  const [platform, setPlatform] = useState<InstallPlatform>(() => detectInstallPlatform());
  const [copied, setCopied] = useState(false);
  const [promptState, setPromptState] = useState(() => getInstallPromptState());
  const [installing, setInstalling] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (open) {
      setPlatform(detectInstallPlatform());
      setCopied(false);
    }
  }, [open]);

  useEffect(() => {
    return subscribeInstallPrompt((next) => {
      setPromptState(next);
      if (next.isInstalled && open) {
        onInstalled?.();
        onClose();
      }
    });
  }, [open, onClose, onInstalled]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const chromeIntentUrl = platform === 'android' ? buildOpenInChromeUrl(appUrl) : null;

  const handleDirectInstall = async () => {
    setInstalling(true);
    const outcome = await triggerDirectInstall();
    setInstalling(false);
    if (outcome === 'accepted') {
      onInstalled?.();
      onClose();
    }
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await window.navigator.clipboard.writeText(appUrl);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = appUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(textarea);
      }
    }
    setCopied(true);
    onCopied();
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 2000);
  };

  const tabs: { id: InstallPlatform; label: string; icon: typeof Smartphone }[] = [
    { id: 'android', label: 'أندرويد', icon: Smartphone },
    { id: 'ios', label: 'آيفون / آيباد', icon: Smartphone },
    { id: 'desktop', label: 'حاسوب', icon: Laptop },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-backdrop-enter"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-app-modal-title"
    >
      <div
        className="animate-modal-enter w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="install-app-modal-title"
                className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
              >
                تحميل التطبيق على الجهاز
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                أضف دفتر الديون الذكي كأيقونة تطبيق مباشرة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {promptState.canPromptDirectly && (
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleDirectInstall()}
              className="btn-press w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-sm disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {installing ? 'جاري التثبيت...' : 'تثبيت التطبيق الآن مباشرةً'}
            </button>
          )}

          {promptState.isInIframe && appUrl && (
            <div className="rounded-xl border border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                أنت داخل نافذة المعاينة حالياً
              </p>
              <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/85 leading-relaxed">
                لظهور نافذة التثبيت المباشر على جهازك، افتح التطبيق مباشرةً في متصفح Chrome أو Edge أو Safari.
              </p>
              <a
                href={appUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                فتح التطبيق مباشرةً للتثبيت
              </a>
            </div>
          )}

          {!promptState.isInIframe &&
            !promptState.canPromptDirectly &&
            promptState.isInAppBrowser &&
            platform === 'android' &&
            chromeIntentUrl && (
              <div className="rounded-xl border border-gold-500/45 bg-gold-500/10 p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-navy-900 dark:text-gold-200">
                  تم فتح الرابط داخل متصفح داخلي (مثل واتساب أو تيليجرام)
                </p>
                <p className="text-[11px] text-slate-600 dark:text-[#b4c0ce] leading-relaxed">
                  افتح الرابط في متصفح <strong>Chrome</strong> ليعمل التثبيت المباشر على جهازك بنقرة واحدة.
                </p>
                <a
                  href={chromeIntentUrl}
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  فتح في متصفح Chrome للتثبيت المباشر
                </a>
              </div>
            )}

          {/* Platform tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#f7f5ef] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-800">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = platform === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPlatform(tab.id)}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-navy-850 text-navy-900 dark:text-gold-300 shadow-sm border border-[#e4decf] dark:border-navy-700'
                      : 'text-slate-500 dark:text-[#8ea0b3] hover:text-navy-900 dark:hover:text-[#e8e3d5]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Update notification banner when developer published a newer version */}
          {hasUpdate && (
            <div className="rounded-xl border border-amber-400/75 dark:border-amber-600/60 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    {latestVersion
                      ? `يتوفر إصدار أحدث من التطبيق (v${latestVersion})`
                      : 'يتوفر تحديث جديد للتطبيق'}
                  </p>
                  <p className="text-[11px] text-amber-800/85 dark:text-amber-200/80 leading-relaxed">
                    ثبّت التحديث الجديد للحصول على آخر الميزات والإصلاحات — بياناتك وحساباتك ستبقى محفوظة بالكامل.
                  </p>
                </div>
              </div>
              {onReloadUpdate && (
                <button
                  type="button"
                  onClick={onReloadUpdate}
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-amber-500/50 bg-white/85 dark:bg-navy-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/35 text-amber-900 dark:text-amber-200 text-xs font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  تحديث نسخة الويب الآن
                </button>
              )}
            </div>
          )}

          {/* Step-by-step instructions */}
          {platform === 'android' && (
            <div className="space-y-3">
              {apkDownloadUrl ? (
                <div className="rounded-xl border border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 p-3.5 space-y-2.5">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      {hasUpdate
                        ? 'تحميل التحديث الجديد لأندرويد (APK)'
                        : 'ملف التثبيت المباشر لأندرويد (APK)'}
                    </p>
                    <p className="text-[11px] text-emerald-700/85 dark:text-emerald-300/80">
                      اضغط لتحميل ملف التطبيق مباشرة، ثم افتحه للتثبيت على هاتفك.
                    </p>
                  </div>
                  <a
                    href={apkDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download
                    onClick={() => onDownloadApk?.()}
                    className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm"
                  >
                    <Download className="w-4 h-4" />
                    {hasUpdate ? 'تحميل التحديث الجديد (APK)' : 'تحميل ملف APK مباشرة'}
                  </a>
                </div>
              ) : (
                <div className="rounded-xl border border-gold-500/35 bg-gold-500/8 dark:bg-gold-500/10 p-3 text-[11px] text-slate-600 dark:text-[#b4c0ce] leading-relaxed">
                  يمكن ربط رابط ملف <strong>APK</strong> الجاهز من واجهة المطور (الإعدادات ← رابط تحميل ملف APK) ليبدأ التحميل مباشرةً هنا، أو يمكنك التثبيت الفوري كأيقونة تطبيق عبر الخطوتين التاليتين:
                </div>
              )}

              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-[#cdd7e3]">
                <li className="flex items-start gap-3 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3">
                  <span className="w-6 h-6 rounded-lg bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="space-y-0.5 leading-relaxed">
                    <p className="font-bold text-navy-900 dark:text-[#f4f1e8] inline-flex items-center gap-1">
                      افتح قائمة المتصفح (Chrome)
                      <MoreVertical className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400" />
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                      اضغط على أيقونة النقاط الثلاث أعلى يسار الشاشة.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3">
                  <span className="w-6 h-6 rounded-lg bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="space-y-0.5 leading-relaxed">
                    <p className="font-bold text-navy-900 dark:text-[#f4f1e8] inline-flex items-center gap-1">
                      اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»
                      <SquarePlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                      ثم اضغط «إضافة» لتظهر أيقونة دفتر الديون الذكي مباشرة على جهازك.
                    </p>
                  </div>
                </li>
              </ol>
            </div>
          )}

          {platform === 'ios' && (
            <ol className="space-y-2.5 text-xs text-slate-700 dark:text-[#cdd7e3]">
              <li className="flex items-start gap-3 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3">
                <span className="w-6 h-6 rounded-lg bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="space-y-0.5 leading-relaxed">
                  <p className="font-bold text-navy-900 dark:text-[#f4f1e8] inline-flex items-center gap-1">
                    اضغط زر المشاركة في متصفح Safari
                    <Share className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400" />
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    تجد أيقونة المشاركة أسفل الشاشة على الآيفون أو أعلاها على الآيباد.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3">
                <span className="w-6 h-6 rounded-lg bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="space-y-0.5 leading-relaxed">
                  <p className="font-bold text-navy-900 dark:text-[#f4f1e8] inline-flex items-center gap-1">
                    اختر «إضافة إلى الشاشة الرئيسية»
                    <SquarePlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    ثم اضغط «إضافة» أعلى الشاشة لتثبيت التطبيق فوراً.
                  </p>
                </div>
              </li>
            </ol>
          )}

          {platform === 'desktop' && (
            <ol className="space-y-2.5 text-xs text-slate-700 dark:text-[#cdd7e3]">
              <li className="flex items-start gap-3 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3">
                <span className="w-6 h-6 rounded-lg bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="space-y-0.5 leading-relaxed">
                  <p className="font-bold text-navy-900 dark:text-[#f4f1e8]">
                    افتح التطبيق في متصفح Chrome أو Edge
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    ابحث عن أيقونة التثبيت داخل شريط العنوان أو في قائمة المتصفح (⋮).
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3">
                <span className="w-6 h-6 rounded-lg bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="space-y-0.5 leading-relaxed">
                  <p className="font-bold text-navy-900 dark:text-[#f4f1e8]">
                    اختر «تثبيت / إنشاء اختصار»
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    سيعمل التطبيق في نافذة مستقلة على سطح المكتب مع حفظ بياناتك محلياً.
                  </p>
                </div>
              </li>
            </ol>
          )}

          {/* Copy app link helper */}
          {appUrl && (
            <div className="flex items-center gap-2 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950 p-2.5">
              <span
                dir="ltr"
                className="flex-1 text-[11px] font-mono text-slate-600 dark:text-[#9eb0c4] truncate px-1"
              >
                {appUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#f4f1e8] hover:border-gold-500/50 shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    تم النسخ
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    نسخ الرابط
                  </>
                )}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="btn-press w-full py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm"
          >
            فهمت، إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
