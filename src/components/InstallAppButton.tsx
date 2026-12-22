import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  PackageCheck,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const FALLBACK_APP_URL =
  'https://ais-pre-u44cmw5lrpdl767y4v2yfw-770313755941.europe-west1.run.app';

export function InstallAppButton() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [modalOpen, setModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSite, setCopiedSite] = useState(false);

  const shareUrl =
    typeof window !== 'undefined' &&
    window.location.origin &&
    !window.location.origin.includes('localhost') &&
    !window.location.origin.includes('127.0.0.1') &&
    !window.location.origin.includes('ais-dev-')
      ? window.location.origin
      : FALLBACK_APP_URL;

  useEffect(() => {
    if (!modalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen]);

  // Hide install button when already launched as an installed standalone app.
  if (isInstalled) {
    return null;
  }

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setModalOpen(true);
      }
      return;
    }
    setModalOpen(true);
  };

  const handleCopy = async (text: string, target: 'url' | 'site') => {
    try {
      await window.navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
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
    if (target === 'url') {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } else {
      setCopiedSite(true);
      window.setTimeout(() => setCopiedSite(false), 2200);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gold-500/50 bg-navy-900/5 dark:bg-gold-500/12 hover:bg-gold-500/15 dark:hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 text-sm font-semibold whitespace-nowrap shrink-0"
      >
        <Smartphone className="w-4 h-4" />
        تثبيت التطبيق
      </button>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-backdrop-enter"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-app-title"
        >
          <div
            className="animate-modal-enter w-full max-w-lg rounded-2xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/70">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gold-500/15 border border-gold-500/40 flex items-center justify-center text-gold-700 dark:text-gold-400 shrink-0">
                  <PackageCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="install-app-title"
                    className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
                  >
                    تثبيت دفتر الديون كحزمة مستقلة
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                    يفتح التطبيق بدون شريط المتصفح أو الروابط ويعمل حتى بدون إنترنت
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 hover:text-navy-900 dark:hover:text-[#f4f1e8] hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-5 overflow-y-auto">
              {/* Direct install action if browser supports native prompt */}
              {isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="btn-press btn-gold-shimmer w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  تثبيت فوري الآن على الجهاز
                </button>
              )}

              {/* Device-specific standalone install instructions */}
              <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/60 p-4 space-y-2.5">
                <p className="text-xs font-bold text-navy-900 dark:text-gold-300 flex items-center gap-2">
                  {isIOS ? (
                    <Share className="w-4 h-4" />
                  ) : (
                    <Smartphone className="w-4 h-4" />
                  )}
                  {isIOS
                    ? 'التثبيت على iPhone / iPad (وضع مستقل بالكامل)'
                    : isAndroid
                      ? 'التثبيت على Android بدون روابط متصفح'
                      : 'التثبيت المباشر كبرنامج مستقل على الجهاز'}
                </p>

                {isIOS ? (
                  <ol className="text-xs text-slate-600 dark:text-[#b4c0ce] space-y-1.5 list-decimal list-inside leading-relaxed">
                    <li>افتح التطبيق عبر متصفح Safari.</li>
                    <li>اضغط على زر المشاركة (Share) أسفل الشاشة.</li>
                    <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
                    <li>سيظهر بأيقونته الخاصة ويفتح كحزمة مستقلة بدون أي أشرطة أو روابط.</li>
                  </ol>
                ) : (
                  <ol className="text-xs text-slate-600 dark:text-[#b4c0ce] space-y-1.5 list-decimal list-inside leading-relaxed">
                    <li>افتح رابط التطبيق في متصفح Chrome أو Edge أو Samsung Internet.</li>
                    <li>اضغط على قائمة المتصفح (⋮) ثم اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
                    <li>سيُحفظ التطبيق على جهازك بأيقونته المستقلة ويفتح بملء الشاشة دون شريط روابط.</li>
                  </ol>
                )}
              </div>

              {/* Honest APK packaging guide */}
              <div className="rounded-xl border border-gold-500/35 bg-gold-500/5 dark:bg-gold-500/10 p-4 space-y-3">
                <div>
                  <p className="text-xs font-bold text-navy-900 dark:text-gold-300">
                    هل تحتاج ملف APK مستقل للأندرويد؟
                  </p>
                  <p className="text-xs text-slate-600 dark:text-[#b4c0ce] mt-1 leading-relaxed">
                    لا يمكن للمتصفح توليد ملف APK موقّع مباشرة داخل الصفحة، لكن التطبيق مُعد بالكامل (Manifest + Service Worker + أيقونات Android) لتحويله فوراً إلى ملف APK حقيقي عبر خدمة PWABuilder المجانية:
                  </p>
                </div>

                <ol className="text-xs text-slate-600 dark:text-[#b4c0ce] space-y-1 list-decimal list-inside leading-relaxed">
                  <li>انسخ رابط التطبيق أدناه.</li>
                  <li>ادخل إلى موقع <span className="font-mono font-semibold text-navy-900 dark:text-gold-200">pwabuilder.com</span> والصق الرابط.</li>
                  <li>اضغط <span className="font-semibold">Package for Stores</span> ثم اختر <span className="font-semibold">Android</span> لتحميل ملف الـ APK الموقّع.</li>
                </ol>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopy(shareUrl, 'url')}
                    className="btn-press flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#f4f1e8] hover:border-gold-500/50 transition-colors"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        تم نسخ رابط التطبيق
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        نسخ رابط التطبيق
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy('https://www.pwabuilder.com', 'site')}
                    className="btn-press inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gold-500/15 border border-gold-500/40 text-xs font-semibold text-gold-800 dark:text-gold-300 hover:bg-gold-500/25 transition-colors whitespace-nowrap"
                  >
                    {copiedSite ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        تم نسخ PWABuilder
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        نسخ رابط PWABuilder
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-[#e4decf] dark:border-navy-800 flex justify-end bg-[#fcfaf4] dark:bg-navy-850/50">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press px-4 py-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5] hover:bg-slate-50 dark:hover:bg-navy-800"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
