import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  getActiveAuthFactors,
  verifyBiometricCredential,
  verifyProtectionPassword,
  type SecurityConfig,
} from '../lib/securityLock';

interface SecurityPromptModalProps {
  open: boolean;
  mode: 'lock' | 'modal';
  config: SecurityConfig;
  title: string;
  description?: string;
  merchantName?: string;
  onSuccess: () => void;
  onCancel?: () => void;
  onLogout?: () => void;
}

export function SecurityPromptModal({
  open,
  mode,
  config,
  title,
  description,
  merchantName,
  onSuccess,
  onCancel,
  onLogout,
}: SecurityPromptModalProps) {
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyingPwd, setVerifyingPwd] = useState(false);
  const [verifyingBio, setVerifyingBio] = useState(false);
  const sessionSeqRef = useRef(0);

  const factors = getActiveAuthFactors(config);

  useEffect(() => {
    sessionSeqRef.current += 1;
    if (open) {
      setPasswordInput('');
      setShowPassword(false);
      setError(null);
      setVerifyingPwd(false);
      setVerifyingBio(false);
    }
  }, [open, title]);

  useEffect(() => {
    if (!open || mode !== 'modal' || !onCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mode, onCancel]);

  if (!open) return null;

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordInput) {
      setError('يرجى إدخال كلمة مرور الحماية.');
      return;
    }
    const seq = sessionSeqRef.current;
    setVerifyingPwd(true);
    setError(null);
    const ok = await verifyProtectionPassword(config, passwordInput);
    if (sessionSeqRef.current !== seq) return;
    setVerifyingPwd(false);
    if (!ok) {
      setError('كلمة مرور الحماية غير صحيحة. حاول مرة أخرى.');
      return;
    }
    setPasswordInput('');
    onSuccess();
  };

  const handleFingerprintVerify = async () => {
    if (!config.biometricCredentialId) {
      setError('لم يتم ربط بصمة الإصبع بعد.');
      return;
    }
    const seq = sessionSeqRef.current;
    setVerifyingBio(true);
    setError(null);
    const res = await verifyBiometricCredential(config.biometricCredentialId);
    if (sessionSeqRef.current !== seq) return;
    setVerifyingBio(false);
    if (!res.ok) {
      setError(res.error ?? 'تعذّر التحقق ببصمة الإصبع.');
      return;
    }
    onSuccess();
  };

  const cardBody = (
    <div className="space-y-5">
      {factors.fingerprint && (
        <button
          type="button"
          onClick={() => void handleFingerprintVerify()}
          disabled={verifyingBio || verifyingPwd}
          className="btn-press w-full flex flex-col items-center justify-center gap-2.5 py-5 px-4 rounded-2xl border border-gold-500/45 bg-gold-500/10 hover:bg-gold-500/18 text-navy-900 dark:text-gold-200 transition-colors disabled:opacity-60"
        >
          <span className="w-14 h-14 rounded-2xl bg-gold-500/20 border border-gold-500/50 flex items-center justify-center text-gold-700 dark:text-gold-300">
            <Fingerprint className="w-8 h-8" />
          </span>
          <span className="text-sm font-bold">
            {verifyingBio ? 'جاري التحقق من البصمة...' : 'التحقق ببصمة الإصبع'}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-[#96a7b9]">
            اضغط لفتح التحقق الحيوي عبر جهازك
          </span>
        </button>
      )}

      {factors.fingerprint && factors.password && (
        <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-[#6f8399]">
          <span className="h-px flex-1 bg-[#e4decf] dark:bg-navy-800" />
          <span>أو عبر كلمة مرور الحماية</span>
          <span className="h-px flex-1 bg-[#e4decf] dark:bg-navy-800" />
        </div>
      )}

      {factors.password && (
        <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor={mode === 'lock' ? 'lock-screen-password' : 'verify-modal-password'}
              className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
            >
              كلمة مرور الحماية
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
              <input
                id={mode === 'lock' ? 'lock-screen-password' : 'verify-modal-password'}
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                autoFocus={!factors.fingerprint}
                autoComplete="off"
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="أدخل كلمة مرور الحماية"
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-10 pl-10 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-900 dark:hover:text-gold-300"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={verifyingPwd || verifyingBio}
            className="btn-press btn-gold-shimmer w-full py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm disabled:opacity-60"
          >
            {verifyingPwd ? 'جاري التحقق...' : mode === 'lock' ? 'فتح التطبيق' : 'تأكيد والمتابعة'}
          </button>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );

  if (mode === 'lock') {
    return (
      <div
        className="fixed inset-0 z-[70] flex flex-col items-center justify-center p-4 sm:p-6 bg-[#f7f5ef] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-lock-title"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-[-140px] left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full bg-gold-500/12 blur-3xl animate-ambient-glow"
        />

        <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#e4decf] dark:border-navy-800 bg-white/95 dark:bg-navy-900/95 backdrop-blur-sm shadow-2xl shadow-navy-950/15 dark:shadow-black/50 p-6 sm:p-8 space-y-6 animate-view-enter">
          <div className="text-center space-y-3">
            <div className="relative inline-flex">
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-2xl bg-gold-500/20 blur-xl animate-ring-glow"
              />
              <BrandLogo size="lg" className="relative" />
            </div>

            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gold-500/12 border border-gold-500/35 text-[11px] font-bold text-gold-800 dark:text-gold-300">
                <Lock className="w-3 h-3" />
                التطبيق مقفل بالحماية
              </div>
              <h2
                id="app-lock-title"
                className="font-display text-xl font-bold text-navy-900 dark:text-[#f4f1e8]"
              >
                {title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                {merchantName?.trim()
                  ? `مرحباً ${merchantName.trim()} — ${description ?? 'تحقق من هويتك للمتابعة'}`
                  : (description ?? 'يرجى التحقق من هويتك لفتح دفتر الديون الذكي')}
              </p>
            </div>
          </div>

          {cardBody}

          {onLogout && (
            <div className="pt-2 border-t border-[#e4decf] dark:border-navy-800 text-center">
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
              >
                <LogOut className="w-3.5 h-3.5" />
                تسجيل الخروج والعودة لشاشة الدخول
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-backdrop-enter"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-verify-title"
    >
      <div
        className="animate-modal-enter w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gold-500/15 border border-gold-500/40 flex items-center justify-center text-gold-700 dark:text-gold-300 shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="security-verify-title"
                className="text-sm sm:text-base font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
              >
                {title}
              </h2>
              {description && (
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] truncate">
                  {description}
                </p>
              )}
            </div>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="إغلاق"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {cardBody}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="btn-press w-full py-2 px-4 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
            >
              إلغاء العملية
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
