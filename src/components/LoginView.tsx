import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Moon,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  developerRegisterAndActivateEncrypted,
  enterAppWithStoredCredentials,
  loginWithCredentials,
  regenerateLifetimeCode,
  sanitizeMastercardNumber,
  upsertMerchantFromCloudLogin,
  verifyDeveloperLogin,
  type AppAuthState,
  type DeveloperSecretPayload,
} from '../lib/appAuth';
import {
  getMaskedDeveloperEmail,
  merchantDb,
  signInDeveloperWithFirebase,
  signInMerchantWithFirebase,
  signOutMerchantFirebase,
} from '../lib/firebase';
import { findMerchantByAuthUid, touchMerchantLogin } from '../lib/merchantCloudDb';

interface LoginViewProps {
  authState: AppAuthState;
  businessName: string;
  supportWhatsApp?: string;
  announcementText?: string;
  announcementLevel?: 'info' | 'warning' | 'success';
  appVersionLabel?: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthChange: (next: AppAuthState) => void;
  onLoginSuccess: (
    isFirstSetup: boolean,
    role?: 'merchant' | 'developer',
    merchantName?: string,
    devSession?: DeveloperSecretPayload,
  ) => void;
  onEnterDemo?: () => void;
  onNotify: (type: 'success' | 'info', message: string) => void;
}

const MAX_DEV_ATTEMPTS = 5;
const DEV_LOCKOUT_MS = 30_000;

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
  supportWhatsApp,
  announcementText,
  announcementLevel = 'info',
  appVersionLabel,
  theme,
  onToggleTheme,
  onAuthChange,
  onLoginSuccess,
  onEnterDemo,
  onNotify,
}: LoginViewProps) {
  const isFirstSetup = authState.merchants.length === 0;
  const hasSavedMerchantLogin =
    Boolean(authState.rememberedPhone) && Boolean(authState.rememberedPassword);
  const supportDigits = (supportWhatsApp || '9647806781156').replace(/[^\d]/g, '') || '9647806781156';
  const lifetimeActivationWhatsAppUrl =
    `https://wa.me/${supportDigits}?text=` +
    encodeURIComponent('مرحباً، أريد تفعيل نسخة مدى الحياة للتطبيق.');

  const [phone, setPhone] = useState(authState.rememberedPhone || '');
  const [password, setPassword] = useState(authState.rememberedPassword || '');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (authState.rememberedPhone) {
      setPhone(authState.rememberedPhone);
    }
    if (authState.rememberedPassword) {
      setPassword(authState.rememberedPassword);
    }
  }, [authState.rememberedPhone, authState.rememberedPassword]);
  const [formError, setFormError] = useState<string | null>(null);

  // Developer modal (locked & encrypted by default when developer credentials exist)
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [devStage, setDevStage] = useState<'unlock' | 'unlocked' | 'edit'>('unlock');
  const [unlockedDevSession, setUnlockedDevSession] = useState<DeveloperSecretPayload | null>(null);
  const [unlockPasswordInput, setUnlockPasswordInput] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [devBusy, setDevBusy] = useState(false);
  const [devAttempts, setDevAttempts] = useState(0);
  const [devLockoutUntil, setDevLockoutUntil] = useState<number | null>(null);
  const [devLockRemainingSec, setDevLockRemainingSec] = useState(0);

  const [copiedField, setCopiedField] = useState<'phone' | 'code' | null>(null);
  const [devJustActivated, setDevJustActivated] = useState(false);
  const [devPhoneInput, setDevPhoneInput] = useState('');
  const [devPasswordInput, setDevPasswordInput] = useState('');
  const [showDevEditPassword, setShowDevEditPassword] = useState(false);
  const [devMastercardInput, setDevMastercardInput] = useState('');
  const [devError, setDevError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!devLockoutUntil) {
      setDevLockRemainingSec(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((devLockoutUntil - Date.now()) / 1000));
      setDevLockRemainingSec(left);
      if (left === 0) {
        setDevLockoutUntil(null);
        setDevAttempts(0);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [devLockoutUntil]);

  useEffect(() => {
    if (!devModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDevModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [devModalOpen]);

  const closeDevModal = () => {
    setDevModalOpen(false);
    setUnlockedDevSession(null);
    setUnlockPasswordInput('');
    setDevPasswordInput('');
    setDevError(null);
    setDevJustActivated(false);
    setShowUnlockPassword(false);
    setShowDevEditPassword(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const trimmedPhone = phone.trim();
    if (!trimmedPhone) {
      setFormError('يرجى إدخال رقم الهاتف.');
      return;
    }
    if (!password || password.trim().length < 4) {
      setFormError('يرجى إدخال كلمة مرور مكونة من 4 أحرف أو أرقام على الأقل.');
      return;
    }

    const result = loginWithCredentials(authState, trimmedPhone, password);
    if (result.ok) {
      onAuthChange(result.state);
      const loggedInMerchant = result.state.activeMerchantId
        ? result.state.merchants.find((m) => m.id === result.state.activeMerchantId)
        : null;
      // Silently establish merchant Firebase Auth session for scalable Firestore sync
      if (password.length >= 6 && loggedInMerchant) {
        void signInMerchantWithFirebase(trimmedPhone, password)
          .then(() => touchMerchantLogin(loggedInMerchant.id, merchantDb))
          .catch(() => {
            // Merchant may be local-only or offline; local session still works immediately.
          });
      }
      onLoginSuccess(Boolean(result.isFirstSetup), 'merchant', loggedInMerchant?.name);
      return;
    }

    // Fallback: remote merchant account created by the developer on another device
    if (password.length >= 6) {
      setIsSubmitting(true);
      try {
        const fbUser = await signInMerchantWithFirebase(trimmedPhone, password);
        const cloudMerchant = await findMerchantByAuthUid(fbUser.uid, merchantDb);
        if (!cloudMerchant) {
          await signOutMerchantFirebase().catch(() => {});
          setFormError('لم يتم العثور على قاعدة بيانات مرتبطة بهذا الحساب.');
          return;
        }
        if (!cloudMerchant.active) {
          await signOutMerchantFirebase().catch(() => {});
          setFormError('هذا الحساب موقوف مؤقتاً. يرجى التواصل مع المطور للبرمجيات لإعادة التفعيل.');
          return;
        }
        const upserted = upsertMerchantFromCloudLogin(authState, cloudMerchant, password);
        onAuthChange(upserted.state);
        void touchMerchantLogin(cloudMerchant.id, merchantDb).catch(() => {});
        onLoginSuccess(false, 'merchant', cloudMerchant.name);
        return;
      } catch (cloudError) {
        const msg = cloudError instanceof Error ? cloudError.message : '';
        if (msg.includes('لا يوجد اتصال')) {
          setFormError(msg);
          return;
        }
        setFormError(result.error ?? msg ?? 'تعذر تسجيل الدخول.');
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    setFormError(result.error ?? 'تعذر تسجيل الدخول.');
  };

  const handleCopyField = async (field: 'phone' | 'code', value: string) => {
    if (!value) return;
    const ok = await copyText(value);
    if (ok) {
      setCopiedField(field);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedField(null);
      }, 1800);
    }
  };

  const handleOpenDevModal = () => {
    setDevError(null);
    setDevJustActivated(false);
    setUnlockedDevSession(null);
    setUnlockPasswordInput('');
    setShowUnlockPassword(false);
    setShowDevEditPassword(false);
    setDevStage('unlock');
    setDevModalOpen(true);
  };

  const verifyDevAndProceed = async () => {
    if (devBusy) return;
    if (devLockoutUntil && Date.now() < devLockoutUntil) {
      setDevError(`تم إيقاف المحاولات مؤقتاً لحماية الحساب. انتظر ${devLockRemainingSec} ثانية.`);
      return;
    }
    setDevError(null);
    setDevBusy(true);
    try {
      try {
        await signInDeveloperWithFirebase(unlockPasswordInput);
      } catch (error) {
        const nextAttempts = devAttempts + 1;
        setDevAttempts(nextAttempts);
        if (nextAttempts >= MAX_DEV_ATTEMPTS) {
          setDevLockoutUntil(Date.now() + DEV_LOCKOUT_MS);
          setDevError('تم تجاوز عدد المحاولات المسموح بها. يرجى الانتظار 30 ثانية ثم المحاولة.');
        } else {
          setDevError(error instanceof Error ? error.message : 'تعذر تسجيل الدخول بحساب المطور.');
        }
        return;
      }

      setDevAttempts(0);
      setDevLockoutUntil(null);
      closeDevModal();
      onLoginSuccess(false, 'developer');
    } finally {
      setDevBusy(false);
    }
  };

  const handleSaveDevCredentials = async (e: FormEvent) => {
    e.preventDefault();
    if (devBusy) return;
    setDevError(null);
    setDevBusy(true);
    try {
      const result = await developerRegisterAndActivateEncrypted(
        authState,
        devPhoneInput,
        devPasswordInput,
        devMastercardInput,
        unlockedDevSession?.lifetimeCode || authState.lifetimeCode,
      );
      if (!result.ok || !result.devSession) {
        setDevError(result.error ?? 'تعذر تشفير وحفظ البيانات.');
        return;
      }
      onAuthChange(result.state);
      setUnlockedDevSession(result.devSession);
      setPhone(result.devSession.phone);
      setPassword('');
      setDevPasswordInput('');
      setDevStage('unlocked');
      setDevJustActivated(true);
      onNotify(
        'success',
        'تم تشفير بيانات المطور وحفظها بأمان وتفعيل نسخة مدى الحياة مباشرةً.',
      );
    } finally {
      setDevBusy(false);
    }
  };

  const handleEnterFromUnlockedDev = () => {
    const res = enterAppWithStoredCredentials(authState);
    if (!res.ok) {
      setDevError(res.error ?? 'تعذر الدخول بحساب المطور.');
      return;
    }
    const sanitized: AppAuthState = {
      ...res.state,
      rememberedPassword: '',
    };
    onAuthChange(sanitized);
    const session = unlockedDevSession ?? undefined;
    closeDevModal();
    onLoginSuccess(false, 'developer', undefined, session);
  };

  const handleRegenerateCode = () => {
    const next = regenerateLifetimeCode(authState);
    onAuthChange(next);
    if (unlockedDevSession) {
      setUnlockedDevSession({ ...unlockedDevSession, lifetimeCode: next.lifetimeCode });
    }
    onNotify('info', 'تم إنشاء كود تفعيل جديد.');
  };

  const maskedDevPhone = authState.devAuth?.phoneMasked || '';
  const isDevLockedOut = devLockRemainingSec > 0;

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
                    ? 'أدخل رقم الهاتف وكلمة المرور لبدء الاستخدام'
                    : businessName || 'دفتر الديون الذكي'}
                  {appVersionLabel ? ` · v${appVersionLabel}` : ''}
                </p>
              </div>
            </div>

            {announcementText && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-relaxed ${
                  announcementLevel === 'warning'
                    ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
                    : announcementLevel === 'success'
                      ? 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                      : 'border-sky-300/80 dark:border-sky-700/60 bg-sky-50 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200'
                }`}
              >
                {announcementText}
              </div>
            )}

            {/* Login form */}
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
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
                disabled={isSubmitting}
                className="btn-press btn-gold-shimmer w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm shadow-md shadow-gold-500/20 disabled:opacity-65"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {isFirstSetup ? 'حفظ والدخول إلى التطبيق' : 'تسجيل الدخول'}
              </button>
            </form>

            {/* Demo trial & activation buttons */}
            <div className="pt-3 border-t border-[#e4decf]/80 dark:border-navy-800 space-y-2.5">
              {onEnterDemo && (
                <button
                  type="button"
                  onClick={onEnterDemo}
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gold-500/50 bg-gold-500/12 hover:bg-gold-500/20 text-sm font-bold text-gold-800 dark:text-gold-300 transition-colors"
                >
                  <FlaskConical className="w-4 h-4 shrink-0" />
                  <span>الدخول التجريبي (تسجيل 2 عملاء مجاناً)</span>
                </button>
              )}
              <a
                href={lifetimeActivationWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-sm font-bold text-emerald-800 dark:text-emerald-300 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                تفعيل نسخة مدى الحياة
              </a>
              <button
                type="button"
                onClick={handleOpenDevModal}
                className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-850 hover:border-gold-500/50 hover:bg-gold-500/10 text-sm font-semibold text-navy-900 dark:text-gold-300 transition-colors"
              >
                <Code2 className="w-4 h-4 text-gold-600 dark:text-gold-400" />
                المطور
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Developer Modal (Encrypted verification required before access or editing) */}
      {devModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-backdrop-enter"
          onClick={closeDevModal}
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
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="dev-modal-title"
                    className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
                  >
                    المطور للبرمجيات
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                    مصادقة Firebase لحساب المطور الثابت
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDevModal}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {devStage === 'unlock' ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void verifyDevAndProceed();
                  }}
                  className="space-y-3.5"
                >
                  <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50/70 dark:bg-emerald-950/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold">الحساب الثابت محمي عبر Firebase</p>
                      <p className="text-[11px] opacity-90">
                        أدخل كلمة مرور حساب المطور. تتحقق منها Firebase ولا تُحفظ في التطبيق.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="dev-unlock-email"
                      className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                    >
                      البريد الإلكتروني للمطور
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        id="dev-unlock-email"
                        type="email"
                        dir="ltr"
                        autoComplete="username"
                        placeholder="developer@example.com"
                        value={getMaskedDeveloperEmail()}
                        readOnly
                        className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-10 pl-3.5 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="dev-unlock-password"
                      className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                    >
                      كلمة مرور المطور
                    </label>
                    <div className="relative">
                      <input
                        id="dev-unlock-password"
                        type={showUnlockPassword ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={unlockPasswordInput}
                        onChange={(e) => {
                          setUnlockPasswordInput(e.target.value);
                          if (devError) setDevError(null);
                        }}
                        className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-3.5 pl-10 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowUnlockPassword((prev) => !prev)}
                        aria-label={showUnlockPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-gold-600 dark:hover:text-gold-400"
                      >
                        {showUnlockPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {devError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                    >
                      {devError}
                    </div>
                  )}

                  <div className="space-y-2 pt-1">
                    <button
                      type="submit"
                      disabled={devBusy || isDevLockedOut}
                      className="btn-press btn-gold-shimmer w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm disabled:opacity-60"
                    >
                      {devBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      {isDevLockedOut
                        ? `انتظر ${devLockRemainingSec} ثانية`
                        : 'التحقق والدخول إلى التطبيق'}
                    </button>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={closeDevModal}
                        className="btn-press px-4 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                      >
                        إغلاق
                      </button>
                    </div>
                  </div>
                </form>
              ) : devStage === 'unlocked' ? (
                <>
                  {devJustActivated && (
                    <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">تم التشفير والتفعيل المباشر بنجاح!</p>
                        <p className="text-[11px] opacity-90">
                          بيانات الدخول محفوظة بشكل مشفّر بالكامل دون تخزين كلمة المرور كنص واضح. لإرسال التفعيل عبر واتساب انتقل إلى واجهة الإعدادات.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Phone display (decrypted in memory only) */}
                  <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3.5 space-y-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-[#8ea0b3]">
                      رقم الهاتف
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-sm font-mono font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
                      >
                        {unlockedDevSession?.phone || maskedDevPhone || 'غير مسجل'}
                      </span>
                      {unlockedDevSession?.phone && (
                        <button
                          type="button"
                          onClick={() => void handleCopyField('phone', unlockedDevSession.phone)}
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

                  {/* Password encryption status (never stored or displayed in plaintext) */}
                  <div className="rounded-xl border border-emerald-300/60 dark:border-emerald-700/50 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 flex items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="block text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                        كلمة المرور
                      </span>
                      <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        مشفّرة ومحميّة بالكامل (غير مخزّنة كنص واضح)
                      </span>
                    </div>
                    <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  </div>

                  {/* Mastercard display */}
                  {unlockedDevSession?.mastercardNumber && (
                    <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/70 p-3.5 space-y-1">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-[#8ea0b3]">
                        رقم الماستر كارد المرتبط بالإشعارات
                      </span>
                      <p
                        dir="ltr"
                        className="text-sm font-mono font-bold tracking-wider text-emerald-700 dark:text-emerald-300 text-right"
                      >
                        {unlockedDevSession.mastercardNumber}
                      </p>
                    </div>
                  )}

                  {/* Lifetime code */}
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
                        {unlockedDevSession?.lifetimeCode || authState.lifetimeCode}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyField(
                            'code',
                            unlockedDevSession?.lifetimeCode || authState.lifetimeCode,
                          )
                        }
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
                    <button
                      type="button"
                      onClick={handleEnterFromUnlockedDev}
                      className="btn-press btn-gold-shimmer w-full py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm"
                    >
                      الدخول إلى التطبيق الآن
                    </button>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDevPhoneInput(unlockedDevSession?.phone || '');
                          setDevPasswordInput('');
                          setDevMastercardInput(unlockedDevSession?.mastercardNumber || '');
                          setDevError(null);
                          setDevJustActivated(false);
                          setDevStage('edit');
                        }}
                        className="btn-press flex-1 py-2.5 px-4 rounded-xl bg-gold-500/15 hover:bg-gold-500/25 border border-gold-500/40 text-xs font-bold text-gold-800 dark:text-gold-300"
                      >
                        تعديل بيانات المطور
                      </button>
                      <button
                        type="button"
                        onClick={closeDevModal}
                        className="btn-press px-4 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                      >
                        إغلاق
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <form onSubmit={(e) => void handleSaveDevCredentials(e)} className="space-y-3.5">
                  <div className="rounded-xl border border-gold-500/30 bg-gold-500/5 dark:bg-gold-500/10 px-3 py-2.5 text-[11px] text-slate-600 dark:text-[#b4c0ce] leading-relaxed">
                    أدخل رقم الهاتف وكلمة مرور جديدة ليتم{' '}
                    <span className="font-bold text-navy-900 dark:text-gold-300">
                      تشفيرها وحفظها بأمان
                    </span>{' '}
                    مع التفعيل المباشر لنسخة مدى الحياة.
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
                      autoComplete="off"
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
                    <div className="relative">
                      <input
                        id="dev-password"
                        type={showDevEditPassword ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="new-password"
                        value={devPasswordInput}
                        onChange={(e) => setDevPasswordInput(e.target.value)}
                        placeholder="كلمة مرور لا تقل عن 4 أحرف"
                        className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-3.5 pl-10 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowDevEditPassword((prev) => !prev)}
                        aria-label={showDevEditPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-gold-600 dark:hover:text-gold-400"
                      >
                        {showDevEditPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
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
                      disabled={devBusy}
                      className="btn-press btn-gold-shimmer flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs disabled:opacity-60"
                    >
                      {devBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      تشفير وحفظ وتفعيل
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        unlockedDevSession ? setDevStage('unlocked') : closeDevModal()
                      }
                      className="btn-press px-4 py-2.5 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                    >
                      {unlockedDevSession ? 'رجوع' : 'إغلاق'}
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
