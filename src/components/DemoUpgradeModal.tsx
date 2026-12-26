import { CheckCircle2, Lock, LogIn, MessageCircle, X } from 'lucide-react';

interface DemoUpgradeModalProps {
  open: boolean;
  featureTitle: string;
  description: string;
  supportWhatsApp?: string;
  onClose: () => void;
  onSwitchToLogin: () => void;
}

const LIFETIME_FEATURES = [
  'تسجيل عدد غير محدود من العملاء والعمليات',
  'سحب واستعادة النسخ الاحتياطية (ZIP و PDF)',
  'التقارير والتحليلات المالية وطباعة كشوف الحسابات',
  'إرسال تذكيرات وإشعارات واتساب و SMS مباشرة',
  'نظام الحماية بالبصمة وكلمة المرور والمزامنة السحابية',
];

export function DemoUpgradeModal({
  open,
  featureTitle,
  description,
  supportWhatsApp,
  onClose,
  onSwitchToLogin,
}: DemoUpgradeModalProps) {
  if (!open) return null;

  const digits = (supportWhatsApp || '9647806781156').replace(/[^\d]/g, '') || '9647806781156';
  const whatsappHref =
    `https://wa.me/${digits}?text=` +
    encodeURIComponent(
      `مرحباً، أجرّب التطبيق الآن وأرغب في تفعيل نسخة مدى الحياة لفتح ميزة: ${featureTitle}.`,
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-backdrop-enter"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-upgrade-title"
    >
      <div
        className="animate-modal-enter w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-gold-500/45 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/75">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gold-500/15 border border-gold-500/45 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="demo-upgrade-title"
                className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
              >
                {featureTitle}
              </h2>
              <p className="text-[11px] font-medium text-gold-700 dark:text-gold-400">
                ميزة مقفلة في النسخة التجريبية
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-navy-800 dark:text-[#dfe6ee] leading-relaxed">
            {description}
          </p>

          <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3.5 space-y-2">
            <p className="text-xs font-bold text-navy-900 dark:text-gold-300">
              تُفتح جميع المزايا مع نسخة مدى الحياة:
            </p>
            <ul className="space-y-1.5">
              {LIFETIME_FEATURES.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs text-slate-600 dark:text-[#b4c0ce]"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm"
            >
              <MessageCircle className="w-4 h-4" />
              طلب تفعيل نسخة مدى الحياة
            </a>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onSwitchToLogin}
                className="btn-press inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-gold-500/45 bg-gold-500/10 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 text-xs font-bold"
              >
                <LogIn className="w-3.5 h-3.5" />
                لدي حساب مفعّل
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn-press inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-850 text-navy-800 dark:text-[#dfe6ee] text-xs font-semibold hover:bg-slate-50 dark:hover:bg-navy-800"
              >
                متابعة التجربة
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
