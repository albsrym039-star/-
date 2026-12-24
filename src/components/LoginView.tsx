import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  Phone,
  RefreshCw,
  Save,
  Sun,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { InstallAppModal } from './InstallAppModal';
import { WhatsAppChannelButtons } from './WhatsAppChannelButtons';
import {
  getInstallPromptState,
  subscribeInstallPrompt,
  triggerDirectInstall,
  waitForInstallPrompt,
} from '../lib/installPrompt';
import {
  activateLifetimeLicense,
  buildActivationWhatsAppMessage,
  developerRegisterAndActivate,
  enterAppWithStoredCredentials,
  loginWithCredentials,
  regenerateLifetimeCode,
  sanitizeMastercardNumber,
  type AppAuthState,
} from '../lib/appAuth';

interface LoginViewProps {
  authState: AppAuthState;
  businessName: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthChange: (next: AppAuthState) => void;
  onLoginSuccess: (
    isFirstSetup: boolean,
    role?: 'merchant' | 'developer',
    merchantName?: string,
  ) => void;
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
  const isFirstSetup = (!authState.phone || !authState.password) && authState.merchants.length === 0;
  const hasSavedMerchantLogin =
    Boolean(authState.rememberedPhone) && Boolean(authState.rememberedPassword);

  const [phone, setPhone] = useState(authState.rememberedPhone || authState.phone || '');
  const [password, setPassword] = useState(authState.rememberedPassword || '');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (authState.rememberedPhone) {
      setPhone(authState.rememberedPhone);
    }
    if (authState.rememberedPassword) {
      setPassword(authState.rememberedPassword);
    }
  }, [authState.rememberedPhone, authState.rememberedPassword]);
  const [formError, setFormError] = useState<string | null>(null);

  // Lifetime activation modal
  const [lifetimeModalOpen, setLifetimeModalOpen] = useState(false);
  const [activationInput, setActivationInput] = useState('');
  const [activationError, setActivationError] = useState<string | null>(null);

  // Install / Download app on device (direct native install prompt when supported)
  const [installPromptState, setInstallPromptState] = useState(() => getInstallPromptState());
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);

  useEffect(() => {
    return subscribeInstallPrompt((next) => {
      setInstallPromptState(next);
    });
  }, []);

  const handleInstallAppClick = async () => {
    setIsInstalling(true);
    let ready = installPromptState.canPromptDirectly;
    if (!ready && !installPromptState.isInIframe && !installPromptState.isInAppBrowser) {
      ready = await waitForInstallPrompt(1500);
    }
    if (ready) {
      const outcome = await triggerDirectInstall();
      setIsInstalling(false);
      if (outcome === 'accepted') {
        onNotify('success', 'تم تثبيت التطبيق على جهازك بنجاح!');
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }
    setIsInstalling(false);
    setInstallModalOpen(true);
  };

  // Developer modal
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [showDevPassword, setShowDevPassword] = useState(true);
  const [copiedField, setCopiedField] = useState<'phone' | 'password' | 'code' | null>(null);
  const [devEditMode, setDevEditMode] = useState(false);
  const [devJustActivated, setDevJustActivated] = useState(false);
  const [devPhoneInput, setDevPhoneInput] = useState(authState.phone);
  const [devPasswordInput, setDevPasswordInput] = useState(authState.password);
  const [devMastercardInput, setDevMastercardInput] = useState(authState.mastercardNumber);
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
    const loggedInMerchant = result.state.activeMerchantId
      ? result.state.merchants.find((m) => m.id === result.state.activeMerchantId)
      : null;
    onLoginSuccess(Boolean(result.isFirstSetup), 'merchant', loggedInMerchant?.name);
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
    setDevMastercardInput(authState.mastercardNumber);
    setDevError(null);
    setDevJustActivated(false);
    setDevEditMode(!authState.phone || !authState.password);
    setDevModalOpen(true);
  };

  const handleSaveDevCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setDevError(null);
    const result = developerRegisterAndActivate(
      authState,
      devPhoneInput,
      devPasswordInput,
      devMastercardInput,
    );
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
    onLoginSuccess(false, 'developer');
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
      <div className="relative z-10 w-full flex items-center justify-end px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))]">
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
                {hasSavedMerchantLogin && (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 pt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    بيانات تسجيل الدخول محفوظة تلقائياً داخل التطبيق
                  </p>
                )}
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

            {/* Lifetime activation & Install app CTAs directly below login */}
            <div className="pt-2 border-t border-[#e4decf]/80 dark:border-navy-800 space-y-2.5">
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

              {installPromptState.isInstalled ? (
                <div className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  التطبيق مثبّت على جهازك
                </div>
              ) : installPromptState.canPromptDirectly ? (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => void handleInstallAppClick()}
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-bold border border-emerald-500/60 bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  {isInstalling ? 'جاري التثبيت...' : 'تثبيت التطبيق مباشرة على الجهاز'}
                </button>
              ) : authState.apkDownloadUrl ? (
                <a
                  href={authState.apkDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold border border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/55 text-emerald-800 dark:text-emerald-300 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  تحميل التطبيق على الجهاز (APK)
                </a>
              ) : (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => void handleInstallAppClick()}
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold border border-[#d6cfc0] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-850 hover:border-emerald-500/60 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 text-navy-900 dark:text-[#e8e3d5] transition-colors disabled:opacity-60"
                >
                  <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  {isInstalling ? 'جاري تجهيز التثبيت...' : 'تحميل التطبيق على الجهاز'}
                </button>
              )}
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
          المطور للبرمجيات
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
                    المطور للبرمجيات
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    إدارة التفعيل وبيانات تسجيل الدخول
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
                  {authState.mastercardNumber && (
                    <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3.5 space-y-1">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-[#8ea0b3]">
                        رقم الماستر كارد المرتبط بالإشعارات
                      </span>
                      <p
                        dir="ltr"
                        className="text-sm font-mono font-bold tracking-wider text-emerald-700 dark:text-emerald-300 text-right"
                      >
                        {authState.mastercardNumber}
                      </p>
                    </div>
                  )}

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
                        <WhatsAppChannelButtons
                          phone={authState.phone}
                          message={buildActivationWhatsAppMessage(authState, businessName)}
                          channels={authState.whatsappChannels}
                          fullWidth
                        />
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
                          setDevMastercardInput(authState.mastercardNumber);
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
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="dev-mastercard"
                        className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                      >
                        رقم الماستر كارد (10 أرقام)
                      </label>
                      <span
                        className={`text-[10px] font-mono tabular-nums font-semibold ${
                          devMastercardInput.length === 10
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-[#8ea0b3]'
                        }`}
                      >
                        {devMastercardInput.length}/10
                      </span>
                    </div>
                    <input
                      id="dev-mastercard"
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      maxLength={10}
                      value={devMastercardInput}
                      onChange={(e) => setDevMastercardInput(sanitizeMastercardNumber(e.target.value))}
                      placeholder="0000000000"
                      className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right font-mono tracking-wider text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40"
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
      <InstallAppModal
        open={installModalOpen}
        apkDownloadUrl={authState.apkDownloadUrl}
        onClose={() => setInstallModalOpen(false)}
        onCopied={() => onNotify('success', 'تم نسخ رابط التطبيق بنجاح.')}
        onInstalled={() => onNotify('success', 'تم تثبيت التطبيق على جهازك بنجاح!')}
      />
    </div>
  );
}
