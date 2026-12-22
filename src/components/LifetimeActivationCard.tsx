import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Lock,
  MessageCircle,
  Phone,
  RefreshCw,
} from 'lucide-react';
import {
  activateLifetimeWithCredentials,
  buildActivationWhatsAppHref,
  buildActivationWhatsAppMessage,
  regenerateLifetimeCode,
  type AppAuthState,
} from '../lib/appAuth';

interface LifetimeActivationCardProps {
  authState: AppAuthState;
  businessName: string;
  onAuthChange: (next: AppAuthState) => void;
  onNotify: (type: 'success' | 'info', message: string) => void;
}

export function LifetimeActivationCard({
  authState,
  businessName,
  onAuthChange,
  onNotify,
}: LifetimeActivationCardProps) {
  const [phone, setPhone] = useState(authState.phone);
  const [password, setPassword] = useState(authState.password);
  const [recipientPhone, setRecipientPhone] = useState(authState.phone);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  useEffect(() => {
    setPhone(authState.phone);
    setPassword(authState.password);
    if (!recipientPhone && authState.phone) {
      setRecipientPhone(authState.phone);
    }
  }, [authState.phone, authState.password, recipientPhone]);

  const previewState: AppAuthState = {
    ...authState,
    phone: phone.trim() || authState.phone,
    password: password || authState.password,
  };

  const whatsappMessage = buildActivationWhatsAppMessage(previewState, businessName);
  const targetPhone = (recipientPhone.trim() || phone.trim() || authState.phone).trim();
  const whatsappHref =
    previewState.phone && previewState.password
      ? buildActivationWhatsAppHref(targetPhone, whatsappMessage)
      : null;

  const copyText = async (text: string, which: 'code' | 'message') => {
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
    if (which === 'code') {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } else {
      setCopiedMessage(true);
      window.setTimeout(() => setCopiedMessage(false), 1800);
    }
  };

  const handleActivate = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const result = activateLifetimeWithCredentials(authState, phone, password);
    if (!result.ok) {
      setError(result.error ?? 'تعذر تفعيل النسخة.');
      return;
    }
    onAuthChange(result.state);
    if (!recipientPhone.trim()) {
      setRecipientPhone(result.state.phone);
    }
    onNotify('success', 'تم حفظ البيانات وتفعيل نسخة مدى الحياة بنجاح!');
  };

  const handleRegenerateCode = () => {
    const next = regenerateLifetimeCode(authState);
    onAuthChange(next);
    onNotify('info', 'تم إنشاء كود تفعيل جديد لنسخة مدى الحياة.');
  };

  return (
    <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-gold-100/70 dark:bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/35 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              تفعيل نسخة مدى الحياة وإرسال البيانات عبر واتساب
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
              فعّل النسخة عبر رقم الهاتف وكلمة المرور وأرسل معلومات الدخول والتفعيل للمستخدم مباشرة
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap self-start sm:self-center ${
            authState.lifetimeActivated
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-700/60 text-amber-700 dark:text-amber-300'
          }`}
        >
          {authState.lifetimeActivated ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              مفعّلة مدى الحياة
            </>
          ) : (
            <>
              <Crown className="w-3.5 h-3.5" />
              بانتظار التفعيل
            </>
          )}
        </span>
      </div>

      <form onSubmit={handleActivate} className="space-y-4 pt-2 border-t border-[#ece7da] dark:border-navy-800">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="settings-lifetime-phone"
              className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
            >
              رقم الهاتف (للدخول والتفعيل)
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
              <input
                id="settings-lifetime-phone"
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="07xxxxxxxxx"
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-3 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-lifetime-password"
              className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
            >
              كلمة المرور
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
              <input
                id="settings-lifetime-password"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-9 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-gold-600 dark:hover:text-gold-400"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Lifetime Code & WhatsApp recipient phone */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-gold-500/35 bg-gold-500/5 dark:bg-gold-500/10 p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-gold-800 dark:text-gold-300">
                كود التفعيل (مدى الحياة)
              </p>
              <p
                dir="ltr"
                className="text-sm font-mono font-bold text-navy-900 dark:text-gold-200 truncate"
              >
                {authState.lifetimeCode}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => copyText(authState.lifetimeCode, 'code')}
                aria-label="نسخ كود التفعيل"
                className="p-2 rounded-lg border border-gold-500/35 bg-white dark:bg-navy-900 text-gold-700 dark:text-gold-300 hover:bg-gold-50 dark:hover:bg-navy-800"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={handleRegenerateCode}
                title="توليد كود جديد"
                aria-label="توليد كود تفعيل جديد"
                className="p-2 rounded-lg border border-gold-500/35 bg-white dark:bg-navy-900 text-slate-600 dark:text-[#b4c0ce] hover:text-gold-700 dark:hover:text-gold-300"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-whatsapp-recipient"
              className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
            >
              رقم واتساب المستلم لإرسال التفعيل
            </label>
            <div className="relative">
              <MessageCircle className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <input
                id="settings-whatsapp-recipient"
                type="tel"
                dir="ltr"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder={phone || '07xxxxxxxxx'}
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-3 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            className="btn-press btn-gold-shimmer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm shadow-sm whitespace-nowrap"
          >
            <Crown className="w-4 h-4" />
            {authState.lifetimeActivated ? 'تحديث بيانات التفعيل' : 'حفظ وتفعيل نسخة مدى الحياة'}
          </button>

          {whatsappHref ? (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shadow-sm whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              إرسال التفعيل عبر واتساب
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-navy-800 text-slate-400 dark:text-slate-500 font-semibold text-sm cursor-not-allowed whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              إرسال التفعيل عبر واتساب
            </button>
          )}

          <button
            type="button"
            onClick={() => copyText(whatsappMessage, 'message')}
            className="btn-press inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-850 hover:border-gold-500/40 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5] whitespace-nowrap"
          >
            {copiedMessage ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                تم نسخ الرسالة
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                نسخ رسالة التفعيل
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
