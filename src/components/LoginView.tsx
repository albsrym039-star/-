import { useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Moon,
  Phone,
  RefreshCw,
  Save,
  Sun,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { signInWithFirebaseGoogle } from '../lib/firebase';
import {
  activateLifetimeLicense,
  buildActivationWhatsAppHref,
  buildActivationWhatsAppMessage,
  developerRegisterAndActivate,
  enterAppWithStoredCredentials,
  loginWithCredentials,
  regenerateLifetimeCode,
  type AppAuthState,
} from '../lib/appAuth';

interface LoginViewProps {
  authState: AppAuthState;
  businessName: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthChange: (next: AppAuthState) => void;
  onLoginSuccess: (isFirstSetup: boolean) => void;
  onNotify: (type: 'success' | 'info', message: string) => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await window.navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      return true;
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
}

export function LoginView({
  authState,
  businessName,
  theme,
  onToggleTheme,
  onAuthChange,
  onLoginSuccess,
  onNotify,
}: LoginViewProps) {
  const isFirstSetup = !authState.phone || !authState.password;

  const [phone, setPhone] = useState(authState.phone || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);

  // Lifetime activation modal
  const [lifetimeModalOpen, setLifetimeModalOpen] = useState(false);
  const [activationInput, setActivationInput] = useState('');
  const [activationError, setActivationError] = useState<string | null>(null);

  // Developer modal
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [showDevPassword, setShowDevPassword] = useState(true);
  const [copiedField, setCopiedField] = useState<'phone' | 'password' | 'code' | null>(null);
  const [devEditMode, setDevEditMode] = useState(false);
  const [devJustActivated, setDevJustActivated] = useState(false);
  const [devPhoneInput, setDevPhoneInput] = useState(authState.phone);
  const [devPasswordInput, setDevPasswordInput] = useState(authState.password);
  const [devError, setDevError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const result = loginWithCredentials(authState, phone, password);
    if (!result.ok) {
      setFormError(result.error ?? 'تعذر تسجيل الدخول.');
      return;
    }
    onAuthChange(result.state);
    onLoginSuccess(Boolean(result.isFirstSetup));
  };

  const handleFirebaseGoogleSignIn = async () => {
    setFormError(null);
    setIsGoogleSigningIn(true);
    try {
      await signInWithFirebaseGoogle();
      onNotify('success', 'تم تسجيل الدخول عبر مصادقة Firebase (Google) بنجاح.');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setFormError('تم إغلاق نافذة تسجيل الدخول قبل إكمال العملية.');
      } else if (code === 'auth/popup-blocked') {
        setFormError('تم حظر نافذة تسجيل الدخول من المتصفح. يرجى السماح بالنوافذ المنبثقة.');
      } else {
        setFormError('تعذر تسجيل الدخول بحساب Google. تأكد من الاتصال بالإنترنت وحاول مجدداً.');
      }
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleActivateLifetime = (e: FormEvent) => {
    e.preventDefault();
    setActivationError(null);
    const result = activateLifetimeLicense(authState, activationInput);
    if (!result.ok) {
      setActivationError(result.error ?? 'كود التفعيل غير صحيح.');
      return;
    }
    onAuthChange(result.state);
    setActivationInput('');
    onNotify('success', 'تم تفعيل نسخة مدى الحياة بنجاح!');
  };

  const handleCopyField = async (field: 'phone' | 'password' | 'code', value: string) => {
    if (!value) return;
    const ok = await copyText(value);
    if (ok) {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    }
  };

  const handleOpenDevModal = () => {
    setDevPhoneInput(authState.phone);
    setDevPasswordInput(authState.password);
    setDevError(null);
    setDevJustActivated(false);
    setDevEditMode(!authState.phone || !authState.password);
    setDevModalOpen(true);
  };

  const handleSaveDevCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setDevError(null);
    const result = developerRegisterAndActivate(authState, devPhoneInput, devPasswordInput);
    if (!result.ok) {
      setDevError(result.error ?? 'تعذر حفظ البيانات والتفعيل.');
      return;
    }
    onAuthChange(result.state);
    setPhone(result.state.phone);
    setPassword(result.state.password);
    setDevEditMode(false);
    setDevJustActivated(true);
    const waMessage = buildActivationWhatsAppMessage(result.state, businessName);
    await copyText(waMessage);
    onNotify(
      'success',
      'تم التسجيل وتفعيل نسخة مدى الحياة مباشرةً ونسخ معلومات التفعيل لإرسالها عبر واتساب.',
    );
  };

  const handleEnterFromDevModal = () => {
    setDevError(null);
    const result = enterAppWithStoredCredentials(authState);
    if (!result.ok) {
      setDevError(result.error ?? 'يرجى تسجيل البيانات أولاً.');
      setDevEditMode(true);
      return;
    }
    onAuthChange(result.state);
    setDevModalOpen(false);
    onLoginSuccess(false);
  };

  const handleRegenerateCode = () => {
    const next = regenerateLifetimeCode(authState);
    onAuthChange(next);
    onNotify('info', 'تم إنشاء كود تفعيل جديد.');
  };

  return (
    <div className="min-h-dvh w-full flex flex-col bg-[#f7f5ef] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8] relative overflow-x-clip">
      {/* Subtle atmospheric gold aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-[-140px] left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full bg-gold-500/10 dark:bg-gold-500/12 blur-3xl animate-ambient-glow"
      />

      {/* Top utility bar (theme toggle only) */}
      <div className="relative z-10 w-full flex items-center justify-between px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))]">
        <span className="text-xs font-medium text-slate-500 dark:text-[#8ea0b3]">
          {businessName}
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="تبديل المظهر"
          className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e4decf] dark:border-navy-800 bg-white/80 dark:bg-navy-900/80 text-xs font-medium text-navy-900 dark:text-[#e8e3d5] hover:border-gold-500/40"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-gold-400" />
              فاتح
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-navy-800" />
              داكن
            </>
          )}
        </button>
      </div>

      {/* Main centered login card */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md animate-view-enter">
          <div className="rounded-3xl border border-[#e4decf] dark:border-navy-800 bg-white/95 dark:bg-navy-900/95 backdrop-blur-sm shadow-2xl shadow-navy-950/10 dark:shadow-black/50 p-6 sm:p-8 space-y-6">
            {/* Brand header */}
            <div className="text-center space-y-3">
              <div className="relative inline-flex">
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl bg-gold-500/20 blur-xl animate-ring-glow"
                />
                <BrandLogo size="xl" className="relative animate-float-gentle" />
              </div>

              <div className="space-y-1">
                <h1 className="font-display text-2xl font-bold text-navy-900 dark:text-[#f4f1e8]">
                  تسجيل الدخول
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-[#8ea0b3]">
                  {isFirstSetup
                    ? 'أدخل رقم الهاتف وكلمة المرور لحفظهما داخل التطبيق وبدء الاستخدام'
                    : 'مرحباً بعودتك إلى دفتر الديون الذكي'}
                </p>
              </div>

              {authState.lifetimeActivated && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gold-500/15 border border-gold-500/40 text-gold-700 dark:text-gold-300 text-xs font-semibold">
                  <Crown className="w-3.5 h-3.5" />
                  نسخة مدى الحياة مفعّلة
                </div>
              )}
            </div>

            {/* Login form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-phone"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  رقم الهاتف
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
                  <input
                    id="login-phone"
                    type="tel"
                    dir="ltr"
                    autoComplete="tel"
                    placeholder="07xxxxxxxxx"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-10 pl-4 py-3 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] placeholder:text-slate-400 dark:placeholder:text-[#5d7389] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-10 pl-10 py-3 text-sm text-right text-navy-900 dark:text-[#f4f1e8] placeholder:text-slate-400 dark:placeholder:text-[#5d7389] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-gold-600 dark:hover:text-gold-400 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
                >
                  {formError}
                </div>
              )}

              <button
                type="submit"
                className="btn-press btn-gold-shimmer w-full py-3 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm shadow-md shadow-gold-500/20"
              >
                {isFirstSetup ? 'حفظ والدخول إلى التطبيق' : 'تسجيل الدخول'}
              </button>
            </form>

            {/* Firebase Google Authentication */}
            <div className="space-y-3">
              <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-[#7d92a8]">
                <span className="h-px flex-1 bg-[#e4decf] dark:bg-navy-800" />
                <span>أو عبر مصادقة Firebase</span>
                <span className="h-px flex-1 bg-[#e4decf] dark:bg-navy-800" />
              </div>
              <button
                type="button"
                disabled={isGoogleSigningIn}
                onClick={() => void handleFirebaseGoogleSignIn()}
                className="btn-press w-full inline-flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-850 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 hover:border-gold-500/40 text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {isGoogleSigningIn ? (
                  <Loader2 className="w-4 h-4 animate-spin text-gold-600 dark:text-gold-400" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                {isGoogleSigningIn ? 'جارٍ تسجيل الدخول...' : 'الدخول بحساب Google'}
              </button>
            </div>

            {/* Lifetime activation CTA directly below login */}
            <div className="pt-1 border-t border-[#e4decf]/80 dark:border-navy-800">
              <button
                type="button"
                onClick={() => {
                  setActivationError(null);
                  setLifetimeModalOpen(true);
                }}
                className={`btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold border transition-colors ${
                  authState.lifetimeActivated
                    ? 'border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                    : 'border-gold-500/50 bg-gold-500/10 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300'
                }`}
              >
                {authState.lifetimeActivated ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    نسخة مدى الحياة مفعّلة
                  </>
                ) : (
                  <>
                    <Crown className="w-4 h-4" />
                    تفعيل نسخة مدى الحياة
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Bottom screen Developer button */}
      <footer className="relative z-10 w-full flex items-center justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2">
        <button
          type="button"
          onClick={handleOpenDevModal}
          className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-white/80 dark:bg-navy-900/80 hover:border-gold-500/50 text-xs font-semibold text-slate-600 dark:text-[#9eb0c4] hover:text-gold-700 dark:hover:text-gold-300 transition-colors"
        >
          <Code2 className="w-3.5 h-3.5" />
          المطور
        </button>
      </footer>

      {/* Lifetime Activation Modal */}
      {lifetimeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-backdrop-enter"
          onClick={() => setLifetimeModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="lifetime-modal-title"
        >
          <div
            className="animate-modal-enter w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gold-500/15 border border-gold-500/40 flex items-center justify-center text-gold-700 dark:text-gold-400">
                  <Crown className="w-4 h-4" />
                </div>
                <h2
                  id="lifetime-modal-title"
                  className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
                >
                  تفعيل نسخة مدى الحياة
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLifetimeModalOpen(false)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {authState.lifetimeActivated ? (
                <div className="text-center py-4 space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    تم تفعيل نسخة مدى الحياة على هذا الجهاز
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                    كود التفعيل: <span className="font-mono font-semibold">{authState.lifetimeCode}</span>
                  </p>
                </div>
              ) : (
                <form onSubmit={handleActivateLifetime} className="space-y-4">
                  <p className="text-xs text-slate-600 dark:text-[#9eb0c4] leading-relaxed">
                    أدخل كود التفعيل لتفعيل نسخة مدى الحياة وحفظها بشكل دائم داخل التطبيق.
                  </p>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="lifetime-code-input"
                      className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                    >
                      كود التفعيل
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
                      <input
                        id="lifetime-code-input"
                        type="text"
                        dir="ltr"
                        placeholder="LIFE-XXXX-XXXX"
                        value={activationInput}
                        onChange={(e) => {
                          setActivationInput(e.target.value.toUpperCase());
                          if (activationError) setActivationError(null);
                        }}
                        className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-10 pl-4 py-2.5 text-sm text-center font-mono tracking-wider text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                      />
                    </div>
                  </div>

                  {activationError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                    >
                      {activationError}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      className="btn-press btn-gold-shimmer flex-1 py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm"
                    >
                      تفعيل الآن
                    </button>
                    <button
                      type="button"
                      onClick={() => setLifetimeModalOpen(false)}
                      className="btn-press px-4 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                    >
                      إلغاء
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Developer Modal: shows saved Phone Number & Password + Lifetime Code */}
      {devModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-backdrop-enter"
          onClick={() => setDevModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-modal-title"
        >
          <div
            className="animate-modal-enter w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gold-500/15 border border-gold-500/40 flex items-center justify-center text-gold-700 dark:text-gold-400">
                  <Code2 className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="dev-modal-title"
                    className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
                  >
                    بيانات المطور والدخول
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    عرض بيانات تسجيل الدخول المحفوظة داخل التطبيق
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDevModalOpen(false)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {!devEditMode ? (
                <>
                  {devJustActivated && (
                    <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">تم التفعيل المباشر لنسخة مدى الحياة!</p>
                        <p className="text-[11px] opacity-90">
                          تم نسخ رسالة التفعيل تلقائياً. اضغط «إرسال معلومات التفعيل عبر واتساب» أو ادخل إلى التطبيق الآن.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Phone display */}
                  <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3.5 space-y-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-[#8ea0b3]">
                      رقم الهاتف
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-sm font-mono font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
                      >
                        {authState.phone || 'غير مسجل بعد'}
                      </span>
                      {authState.phone && (
                        <button
                          type="button"
                          onClick={() => handleCopyField('phone', authState.phone)}
                          aria-label="نسخ رقم الهاتف"
                          className="p-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 text-slate-600 dark:text-[#b4c0ce] hover:text-gold-600 dark:hover:text-gold-400"
                        >
                          {copiedField === 'phone' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Password display */}
                  <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3.5 space-y-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-[#8ea0b3]">
                      كلمة المرور
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-sm font-mono font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
                      >
                        {authState.password
                          ? showDevPassword
                            ? authState.password
                            : '•'.repeat(Math.max(6, authState.password.length))
                          : 'غير مسجلة بعد'}
                      </span>
                      {authState.password && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowDevPassword((prev) => !prev)}
                            aria-label={showDevPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            className="p-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 text-slate-600 dark:text-[#b4c0ce] hover:text-gold-600 dark:hover:text-gold-400"
                          >
                            {showDevPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyField('password', authState.password)}
                            aria-label="نسخ كلمة المرور"
                            className="p-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 text-slate-600 dark:text-[#b4c0ce] hover:text-gold-600 dark:hover:text-gold-400"
                          >
                            {copiedField === 'password' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Lifetime code display */}
                  <div className="rounded-xl border border-gold-500/35 bg-gold-500/5 dark:bg-gold-500/10 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-gold-800 dark:text-gold-300">
                        كود تفعيل نسخة مدى الحياة
                      </span>
                      <button
                        type="button"
                        onClick={handleRegenerateCode}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-[#9eb0c4] hover:text-gold-600 dark:hover:text-gold-300"
                      >
                        <RefreshCw className="w-3 h-3" />
                        تجديد
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-sm font-mono font-bold tracking-wider text-navy-900 dark:text-gold-200"
                      >
                        {authState.lifetimeCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyField('code', authState.lifetimeCode)}
                        aria-label="نسخ كود التفعيل"
                        className="p-1.5 rounded-lg border border-gold-500/40 bg-white dark:bg-navy-900 text-gold-700 dark:text-gold-300"
                      >
                        {copiedField === 'code' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    {authState.phone && authState.password && (
                      <>
                        {(() => {
                          const waHref = buildActivationWhatsAppHref(
                            authState.phone,
                            buildActivationWhatsAppMessage(authState, businessName),
                          );
                          return waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-sm"
                            >
                              <MessageCircle className="w-4 h-4" />
                              إرسال معلومات التفعيل عبر واتساب
                            </a>
                          ) : null;
                        })()}
                        <button
                          type="button"
                          onClick={handleEnterFromDevModal}
                          className="btn-press btn-gold-shimmer w-full py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm"
                        >
                          الدخول إلى التطبيق الآن
                        </button>
                      </>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDevPhoneInput(authState.phone);
                          setDevPasswordInput(authState.password);
                          setDevError(null);
                          setDevJustActivated(false);
                          setDevEditMode(true);
                        }}
                        className="btn-press flex-1 py-2.5 px-4 rounded-xl bg-gold-500/15 hover:bg-gold-500/25 border border-gold-500/40 text-xs font-bold text-gold-800 dark:text-gold-300"
                      >
                        تعديل / تفعيل حساب جديد
                      </button>
                      <button
                        type="button"
                        onClick={() => setDevModalOpen(false)}
                        className="btn-press px-4 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                      >
                        إغلاق
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <form onSubmit={handleSaveDevCredentials} className="space-y-3.5">
                  <div className="rounded-xl border border-gold-500/30 bg-gold-500/5 dark:bg-gold-500/10 px-3 py-2.5 text-[11px] text-slate-600 dark:text-[#b4c0ce] leading-relaxed">
                    أدخل رقم الهاتف وكلمة المرور ليتم <span className="font-bold text-navy-900 dark:text-gold-300">التفعيل المباشر لنسخة مدى الحياة</span> وتجهيز رسالة التفعيل لإرسالها عبر واتساب فوراً.
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="dev-phone"
                      className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                    >
                      رقم الهاتف
                    </label>
                    <input
                      id="dev-phone"
                      type="tel"
                      dir="ltr"
                      value={devPhoneInput}
                      onChange={(e) => setDevPhoneInput(e.target.value)}
                      placeholder="07xxxxxxxxx"
                      className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="dev-password"
                      className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                    >
                      كلمة المرور
                    </label>
                    <input
                      id="dev-password"
                      type="text"
                      dir="ltr"
                      value={devPasswordInput}
                      onChange={(e) => setDevPasswordInput(e.target.value)}
                      placeholder="كلمة مرور لا تقل عن 4 أحرف"
                      className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40"
                    />
                  </div>
                  {devError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                    >
                      {devError}
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      className="btn-press btn-gold-shimmer flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      تفعيل مباشر وتجهيز الإرسال
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        authState.phone && authState.password
                          ? setDevEditMode(false)
                          : setDevModalOpen(false)
                      }
                      className="btn-press px-4 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                    >
                      {authState.phone && authState.password ? 'رجوع' : 'إغلاق'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
