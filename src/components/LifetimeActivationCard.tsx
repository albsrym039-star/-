import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  Lock,
  MessageCircle,
  PauseCircle,
  Phone,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  activateMerchantAccount,
  addWhatsAppChannel,
  buildActivationWhatsAppMessage,
  buildMerchantWhatsAppMessage,
  deleteMerchantAccount,
  deleteWhatsAppChannel,
  hasDeveloperAuth,
  regenerateMerchantCode,
  sanitizeMastercardNumber,
  toggleMerchantAccountActive,
  toggleWhatsAppChannel,
  unlockDeveloperSessionByPassword,
  updateApkDownloadUrl,
  type AppAuthState,
  type DeveloperSecretPayload,
  type MerchantAccount,
  type WhatsAppChannelKind,
} from '../lib/appAuth';
import { WhatsAppChannelButtons } from './WhatsAppChannelButtons';
import { QrCodeModal } from './QrCodeModal';

interface LifetimeActivationCardProps {
  authState: AppAuthState;
  businessName: string;
  devSession?: DeveloperSecretPayload | null;
  onDevSessionChange?: (next: DeveloperSecretPayload | null) => void;
  onAuthChange: (next: AppAuthState) => void;
  onNotify: (type: 'success' | 'info', message: string) => void;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'لم يسجل دخول بعد';
  try {
    return new Date(iso).toLocaleDateString('ar-IQ', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

async function writeClipboard(text: string): Promise<void> {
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
}

export function LifetimeActivationCard({
  authState,
  businessName,
  devSession,
  onDevSessionChange,
  onAuthChange,
  onNotify,
}: LifetimeActivationCardProps) {
  // Merchant activation form state
  const [merchantName, setMerchantName] = useState('');
  const [merchantPhone, setMerchantPhone] = useState('');
  const [merchantPassword, setMerchantPassword] = useState('');
  const [merchantMastercard, setMerchantMastercard] = useState('');
  const [showMerchantPassword, setShowMerchantPassword] = useState(false);
  const [merchantError, setMerchantError] = useState<string | null>(null);
  const [lastActivatedMerchant, setLastActivatedMerchant] = useState<MerchantAccount | null>(null);
  const [merchantSearch, setMerchantSearch] = useState('');
  const [revealedMerchantIds, setRevealedMerchantIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Developer WhatsApp / WhatsApp Business channels state
  const [showAddChannelForm, setShowAddChannelForm] = useState(false);
  const [channelLabel, setChannelLabel] = useState('');
  const [channelKind, setChannelKind] = useState<WhatsAppChannelKind>('whatsapp_business');
  const [channelSenderPhone, setChannelSenderPhone] = useState('');
  const [channelPackage, setChannelPackage] = useState('');
  const [channelError, setChannelError] = useState<string | null>(null);

  // Direct APK download link state (shown on LoginView)
  const [apkUrlInput, setApkUrlInput] = useState(authState.apkDownloadUrl || '');
  const [apkUrlError, setApkUrlError] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [devUnlockPwd, setDevUnlockPwd] = useState('');
  const [devUnlockError, setDevUnlockError] = useState<string | null>(null);
  const [isUnlockingDev, setIsUnlockingDev] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const markCopied = (key: string) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleCopy = async (text: string, key: string) => {
    await writeClipboard(text);
    markCopied(key);
  };

  const activeMerchantsCount = useMemo(
    () => authState.merchants.filter((m) => m.active).length,
    [authState.merchants],
  );

  const filteredMerchants = useMemo(() => {
    const q = merchantSearch.trim().toLowerCase();
    if (!q) return authState.merchants;
    return authState.merchants.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        m.activationCode.toLowerCase().includes(q),
    );
  }, [authState.merchants, merchantSearch]);

  const handleActivateMerchant = (e: FormEvent) => {
    e.preventDefault();
    setMerchantError(null);
    const result = activateMerchantAccount(
      authState,
      merchantName,
      merchantPhone,
      merchantPassword,
      merchantMastercard,
    );
    if (!result.ok || !result.merchant) {
      setMerchantError(result.error ?? 'تعذر تفعيل حساب التاجر.');
      return;
    }
    onAuthChange(result.state);
    setLastActivatedMerchant(result.merchant);
    setMerchantName('');
    setMerchantPhone('');
    setMerchantPassword('');
    setMerchantMastercard('');
    setShowMerchantPassword(false);

    const msg = buildMerchantWhatsAppMessage(result.merchant, businessName);
    void writeClipboard(msg);
    onNotify(
      'success',
      result.isUpdate
        ? `تم تحديث حساب التاجر (${result.merchant.phone}) وربط الماستر كارد بالإشعارات.`
        : `تم تفعيل حساب التاجر (${result.merchant.phone}) وربط الماستر كارد بالإشعارات مباشرة.`,
    );
  };

  const handleToggleMerchantActive = (merchant: MerchantAccount) => {
    const next = toggleMerchantAccountActive(authState, merchant.id);
    onAuthChange(next);
    if (lastActivatedMerchant?.id === merchant.id) {
      setLastActivatedMerchant({ ...merchant, active: !merchant.active });
    }
    onNotify(
      'info',
      merchant.active
        ? `تم إيقاف حساب التاجر (${merchant.phone}) مؤقتاً.`
        : `تم إعادة تفعيل حساب التاجر (${merchant.phone}) بنجاح.`,
    );
  };

  const handleDeleteMerchant = (merchant: MerchantAccount) => {
    const next = deleteMerchantAccount(authState, merchant.id);
    onAuthChange(next);
    setConfirmDeleteId(null);
    if (lastActivatedMerchant?.id === merchant.id) {
      setLastActivatedMerchant(null);
    }
    onNotify('info', `تم حذف حساب التاجر (${merchant.phone}).`);
  };

  const handleRegenerateMerchantCode = (merchant: MerchantAccount) => {
    const next = regenerateMerchantCode(authState, merchant.id);
    onAuthChange(next);
    const updated = next.merchants.find((m) => m.id === merchant.id);
    if (updated && lastActivatedMerchant?.id === merchant.id) {
      setLastActivatedMerchant(updated);
    }
    onNotify('info', `تم توليد كود تفعيل جديد لحساب (${merchant.phone}).`);
  };

  const handleAddChannel = (e: FormEvent) => {
    e.preventDefault();
    setChannelError(null);
    const result = addWhatsAppChannel(authState, {
      label: channelLabel,
      kind: channelKind,
      senderPhone: channelSenderPhone,
      packageName: channelPackage,
    });
    if (!result.ok) {
      setChannelError(result.error ?? 'تعذر إضافة قناة الواتساب.');
      return;
    }
    onAuthChange(result.state);
    setChannelLabel('');
    setChannelSenderPhone('');
    setChannelPackage('');
    setShowAddChannelForm(false);
    onNotify('success', 'تمت إضافة حساب الواتساب بنجاح وأصبح جاهزاً لإرسال إشعارات التفعيل.');
  };

  const handleToggleChannel = (id: string) => {
    const next = toggleWhatsAppChannel(authState, id);
    onAuthChange(next);
  };

  const handleDeleteChannel = (id: string) => {
    const next = deleteWhatsAppChannel(authState, id);
    onAuthChange(next);
    onNotify('info', 'تم حذف قناة الواتساب الإضافية.');
  };

  const handleSaveApkUrl = (e: FormEvent) => {
    e.preventDefault();
    setApkUrlError(null);
    const res = updateApkDownloadUrl(authState, apkUrlInput);
    if (!res.ok) {
      setApkUrlError(res.error ?? 'الرابط غير صالح.');
      return;
    }
    onAuthChange(res.state);
    setApkUrlInput(res.state.apkDownloadUrl);
    onNotify(
      res.state.apkDownloadUrl ? 'success' : 'info',
      res.state.apkDownloadUrl
        ? 'تم حفظ رابط ملف APK المباشر وربطه بزر التحميل في شاشة الدخول.'
        : 'تمت إزالة رابط ملف APK.',
    );
  };

  const lastActivatedMsg = lastActivatedMerchant
    ? buildMerchantWhatsAppMessage(lastActivatedMerchant, businessName)
    : '';
  const standaloneInstallUrl = useMemo(() => {
    if (typeof window === 'undefined') return `${import.meta.env.BASE_URL}install.html`;
    const base = `${window.location.origin}${import.meta.env.BASE_URL}install.html`;
    if (authState.apkDownloadUrl) {
      return `${base}?apk=${encodeURIComponent(authState.apkDownloadUrl)}`;
    }
    return base;
  }, [authState.apkDownloadUrl]);
  const enabledChannelsCount = useMemo(
    () => authState.whatsappChannels.filter((c) => c.enabled).length,
    [authState.whatsappChannels],
  );
  const hasDevCreds = hasDeveloperAuth(authState);
  const activeDevPhone = devSession?.phone || authState.phone || '';
  const activeDevCode = devSession?.lifetimeCode || authState.lifetimeCode;
  const devActivationMsg = useMemo(
    () =>
      activeDevPhone
        ? buildActivationWhatsAppMessage(authState, businessName, devSession)
        : '',
    [authState, businessName, devSession, activeDevPhone],
  );

  const handleUnlockDevForWhatsApp = async (e: FormEvent) => {
    e.preventDefault();
    if (isUnlockingDev) return;
    setDevUnlockError(null);
    setIsUnlockingDev(true);
    try {
      const res = await unlockDeveloperSessionByPassword(authState, devUnlockPwd);
      if (!res.ok || !res.devSession) {
        setDevUnlockError(res.error ?? 'كلمة مرور المطور غير صحيحة.');
        return;
      }
      if (res.state !== authState) {
        onAuthChange(res.state);
      }
      onDevSessionChange?.(res.devSession);
      setDevUnlockPwd('');
      onNotify('success', 'تم فك تشفير بيانات المطور للجلسة الحالية بنجاح.');
    } finally {
      setIsUnlockingDev(false);
    }
  };

  return (
    <>
      <section className="bg-white dark:bg-navy-900 border border-gold-500/35 dark:border-gold-500/30 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/40 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                تفعيل حسابات التجار (برقم الهاتف وكلمة المرور)
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                فعّل حسابات التجار من هنا وأرسل بيانات الدخول عبر واتساب — لا تظهر واجهة الإعدادات للتجار
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gold-500/35 bg-gold-500/10 text-gold-800 dark:text-gold-300 whitespace-nowrap self-start sm:self-center">
            <ShieldCheck className="w-3.5 h-3.5" />
            {authState.merchants.length > 0
              ? `${activeMerchantsCount} مفعّل من ${authState.merchants.length}`
              : 'خاص بـ المطور للبرمجيات'}
          </span>
        </div>

        <form
          onSubmit={handleActivateMerchant}
          className="space-y-4 pt-3 border-t border-[#ece7da] dark:border-navy-800"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="merchant-name-input"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                اسم التاجر / المحل (اختياري)
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
                <input
                  id="merchant-name-input"
                  type="text"
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="مثال: المطور للبرمجيات"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-3 py-2.5 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="merchant-phone-input"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                رقم هاتف التاجر
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
                <input
                  id="merchant-phone-input"
                  type="tel"
                  dir="ltr"
                  value={merchantPhone}
                  onChange={(e) => {
                    setMerchantPhone(e.target.value);
                    if (merchantError) setMerchantError(null);
                  }}
                  placeholder="07xxxxxxxxx"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-3 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="merchant-password-input"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                كلمة مرور التاجر
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-[#7d92a8]" />
                <input
                  id="merchant-password-input"
                  type={showMerchantPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={merchantPassword}
                  onChange={(e) => {
                    setMerchantPassword(e.target.value);
                    if (merchantError) setMerchantError(null);
                  }}
                  placeholder="4 أحرف أو أرقام على الأقل"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-9 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
                <button
                  type="button"
                  onClick={() => setShowMerchantPassword((prev) => !prev)}
                  aria-label={showMerchantPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-gold-600 dark:hover:text-gold-400"
                >
                  {showMerchantPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="merchant-mastercard-input"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  رقم الماستر كارد (10 أرقام)
                </label>
                <span
                  className={`text-[10px] font-mono tabular-nums font-semibold ${
                    merchantMastercard.length === 10
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-[#8ea0b3]'
                  }`}
                >
                  {merchantMastercard.length}/10
                </span>
              </div>
              <div className="relative">
                <CreditCard className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gold-600 dark:text-gold-400" />
                <input
                  id="merchant-mastercard-input"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={10}
                  value={merchantMastercard}
                  onChange={(e) => {
                    setMerchantMastercard(sanitizeMastercardNumber(e.target.value));
                    if (merchantError) setMerchantError(null);
                  }}
                  placeholder="0000000000"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-9 pl-3 py-2.5 text-sm text-right font-mono tracking-wider text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                يُربط تلقائياً داخل كل إشعار يرسله التاجر عبر واتساب و SMS.
              </p>
            </div>
          </div>

          {merchantError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {merchantError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              className="btn-press btn-gold-shimmer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm shadow-sm whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              تفعيل حساب التاجر
            </button>
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
              إذا كان رقم الهاتف مسجلاً مسبقاً، سيتم تحديث كلمة المرور وإعادة تفعيل الحساب مباشرة.
            </p>
          </div>
        </form>

        {/* Instant confirmation banner after activating a merchant */}
        {lastActivatedMerchant && (
          <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50/80 dark:bg-emerald-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  تم تفعيل حساب {lastActivatedMerchant.name || 'التاجر'} بقاعدة بيانات مستقلة ومعزولة تماماً
                </span>
              </div>
              <p className="text-xs text-emerald-900/80 dark:text-emerald-200/85 font-mono" dir="ltr">
                {lastActivatedMerchant.phone}
                {lastActivatedMerchant.mastercardNumber
                  ? ` · 💳 ${lastActivatedMerchant.mastercardNumber}`
                  : ''}
                {` · ${lastActivatedMerchant.activationCode}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <WhatsAppChannelButtons
                phone={lastActivatedMerchant.phone}
                message={lastActivatedMsg}
                channels={authState.whatsappChannels}
              />
              <button
                type="button"
                onClick={() => void handleCopy(lastActivatedMsg, 'last-merchant-msg')}
                className="btn-press inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-navy-900 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap"
              >
                {copiedKey === 'last-merchant-msg' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    تم النسخ
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    نسخ الرسالة
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Activated Merchant Accounts List */}
        <div className="pt-3 border-t border-[#ece7da] dark:border-navy-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h3 className="text-xs font-bold text-navy-900 dark:text-[#e8e3d5]">
              حسابات التجار المسجلة ({authState.merchants.length})
            </h3>
            {authState.merchants.length >= 3 && (
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="search"
                  value={merchantSearch}
                  onChange={(e) => setMerchantSearch(e.target.value)}
                  placeholder="بحث بالاسم أو الهاتف..."
                  className="w-full rounded-lg border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-8 pl-3 py-1.5 text-xs text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                />
              </div>
            )}
          </div>

          {authState.merchants.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dfd8c5] dark:border-navy-700 bg-[#faf8f2]/70 dark:bg-navy-950/50 px-4 py-6 text-center space-y-1.5">
              <Users className="w-6 h-6 mx-auto text-slate-400 dark:text-[#7d92a8]" />
              <p className="text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]">
                لا توجد حسابات تجار مفعّلة بعد
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                أدخل رقم الهاتف وكلمة المرور أعلاه لتفعيل أول حساب تاجر.
              </p>
            </div>
          ) : filteredMerchants.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] py-4 text-center">
              لا توجد نتائج مطابقة للبحث.
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredMerchants.map((merchant) => {
                const isRevealed = Boolean(revealedMerchantIds[merchant.id]);
                const isHighlighted = lastActivatedMerchant?.id === merchant.id;
                const msg = buildMerchantWhatsAppMessage(merchant, businessName);
                const isConfirmingDelete = confirmDeleteId === merchant.id;

                return (
                  <div
                    key={merchant.id}
                    className={`rounded-xl border p-4 transition-colors space-y-3 ${
                      isHighlighted
                        ? 'border-emerald-400/70 dark:border-emerald-600/60 bg-emerald-50/30 dark:bg-emerald-950/15'
                        : merchant.active
                          ? 'border-[#e4decf] dark:border-navy-800 bg-[#faf8f2]/60 dark:bg-navy-950/60'
                          : 'border-amber-300/70 dark:border-amber-700/50 bg-amber-50/35 dark:bg-amber-950/15'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                            merchant.active
                              ? 'bg-gold-500/10 border-gold-500/35 text-gold-700 dark:text-gold-300'
                              : 'bg-amber-100/70 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/60 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          <User className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8] truncate">
                              {merchant.name || 'حساب تاجر'}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                merchant.active
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-700/60 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {merchant.active ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  مفعّل
                                </>
                              ) : (
                                <>
                                  <PauseCircle className="w-3 h-3" />
                                  موقوف
                                </>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-sky-200 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300">
                              <Database className="w-3 h-3" />
                              قاعدة بيانات مستقلة
                            </span>
                          </div>
                          <p className="text-xs font-mono text-slate-600 dark:text-[#96a7b9] mt-0.5" dir="ltr">
                            {merchant.phone}
                          </p>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-[#8ea0b3] sm:text-left">
                        <p>التفعيل: {formatShortDate(merchant.createdAt)}</p>
                        <p>آخر دخول: {formatShortDate(merchant.lastLoginAt)}</p>
                      </div>
                    </div>

                    {/* Credentials mini-grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="rounded-lg border border-[#e4decf] dark:border-navy-800 bg-white dark:bg-navy-900 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] text-slate-500 dark:text-[#8ea0b3]">
                            كلمة المرور
                          </span>
                          <span
                            dir="ltr"
                            className="font-mono font-semibold text-navy-900 dark:text-[#f4f1e8] truncate block"
                          >
                            {isRevealed ? merchant.password : '••••••••'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedMerchantIds((prev) => ({
                                ...prev,
                                [merchant.id]: !prev[merchant.id],
                              }))
                            }
                            aria-label={isRevealed ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            className="p-1.5 rounded-md text-slate-500 hover:text-gold-600 dark:hover:text-gold-300 hover:bg-slate-100 dark:hover:bg-navy-800"
                          >
                            {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopy(merchant.password, `pw-${merchant.id}`)}
                            aria-label="نسخ كلمة المرور"
                            className="p-1.5 rounded-md text-slate-500 hover:text-gold-600 dark:hover:text-gold-300 hover:bg-slate-100 dark:hover:bg-navy-800"
                          >
                            {copiedKey === `pw-${merchant.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[#e4decf] dark:border-navy-800 bg-white dark:bg-navy-900 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] text-slate-500 dark:text-[#8ea0b3]">
                            رقم الماستر كارد (للإشعارات)
                          </span>
                          <span
                            dir="ltr"
                            className={`font-mono font-semibold truncate block ${
                              merchant.mastercardNumber
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {merchant.mastercardNumber || 'غير مضاف'}
                          </span>
                        </div>
                        {merchant.mastercardNumber && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(merchant.mastercardNumber, `mc-${merchant.id}`)
                            }
                            aria-label="نسخ رقم الماستر كارد"
                            className="p-1.5 rounded-md text-slate-500 hover:text-gold-600 dark:hover:text-gold-300 hover:bg-slate-100 dark:hover:bg-navy-800 shrink-0"
                          >
                            {copiedKey === `mc-${merchant.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>

                      <div className="rounded-lg border border-[#e4decf] dark:border-navy-800 bg-white dark:bg-navy-900 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] text-slate-500 dark:text-[#8ea0b3]">
                            كود التفعيل
                          </span>
                          <span
                            dir="ltr"
                            className="font-mono font-semibold text-gold-700 dark:text-gold-300 truncate block"
                          >
                            {merchant.activationCode}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(merchant.activationCode, `code-${merchant.id}`)
                            }
                            aria-label="نسخ كود التفعيل"
                            className="p-1.5 rounded-md text-slate-500 hover:text-gold-600 dark:hover:text-gold-300 hover:bg-slate-100 dark:hover:bg-navy-800"
                          >
                            {copiedKey === `code-${merchant.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegenerateMerchantCode(merchant)}
                            title="توليد كود جديد"
                            aria-label="توليد كود تفعيل جديد"
                            className="p-1.5 rounded-md text-slate-500 hover:text-gold-600 dark:hover:text-gold-300 hover:bg-slate-100 dark:hover:bg-navy-800"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Actions row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <WhatsAppChannelButtons
                          phone={merchant.phone}
                          message={msg}
                          channels={authState.whatsappChannels}
                          compact
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg, `msg-${merchant.id}`)}
                          className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:border-gold-500/40 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5] whitespace-nowrap"
                        >
                          {copiedKey === `msg-${merchant.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              تم نسخ الرسالة
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              نسخ البيانات
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleMerchantActive(merchant)}
                          className={`btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                            merchant.active
                              ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/50'
                              : 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          {merchant.active ? 'إيقاف الحساب' : 'إعادة تفعيل'}
                        </button>

                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteMerchant(merchant)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold whitespace-nowrap"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 text-xs font-medium text-slate-600 dark:text-[#96a7b9] whitespace-nowrap"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(merchant.id)}
                            aria-label="حذف حساب التاجر"
                            className="p-1.5 rounded-lg border border-rose-200/80 dark:border-rose-800/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Developer WhatsApp & WhatsApp Business Channels Manager */}
      <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 flex items-center justify-center shrink-0">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                قنوات واتساب المطور للبرمجيات (واتساب وواتساب الأعمال)
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                أضف أكثر من حساب واتساب أو واتساب الأعمال لاختيار التطبيق المناسب عند إرسال إشعار التفعيل للتجار
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
              {enabledChannelsCount} نشط
            </span>
            <button
              type="button"
              onClick={() => {
                setShowAddChannelForm((prev) => !prev);
                setChannelError(null);
              }}
              className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showAddChannelForm ? 'إلغاء' : 'إضافة حساب واتساب'}
            </button>
          </div>
        </div>

        {showAddChannelForm && (
          <form
            onSubmit={handleAddChannel}
            className="rounded-xl border border-gold-500/35 bg-[#faf8f2] dark:bg-navy-950/70 p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="wa-channel-label"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  اسم الحساب / القناة
                </label>
                <input
                  id="wa-channel-label"
                  type="text"
                  value={channelLabel}
                  onChange={(e) => {
                    setChannelLabel(e.target.value);
                    if (channelError) setChannelError(null);
                  }}
                  placeholder="مثال: واتساب الأعمال 2 أو الدعم الفني"
                  className="w-full rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2 text-xs text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="wa-channel-kind"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  نوع التطبيق
                </label>
                <select
                  id="wa-channel-kind"
                  value={channelKind}
                  onChange={(e) => setChannelKind(e.target.value as WhatsAppChannelKind)}
                  className="w-full rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2 text-xs text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                >
                  <option value="whatsapp_business">واتساب الأعمال (WhatsApp Business)</option>
                  <option value="whatsapp">واتساب العادي (WhatsApp)</option>
                  <option value="whatsapp_web">واتساب ويب (متصفح)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="wa-channel-phone"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  رقم واتساب المطور للبرمجيات (اختياري)
                </label>
                <input
                  id="wa-channel-phone"
                  type="tel"
                  dir="ltr"
                  value={channelSenderPhone}
                  onChange={(e) => setChannelSenderPhone(e.target.value)}
                  placeholder="07xxxxxxxxx"
                  className="w-full rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2 text-xs text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="wa-channel-package"
                  className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  حزمة التطبيق لأندرويد (اختياري للنسخ المستنسخة)
                </label>
                <input
                  id="wa-channel-package"
                  type="text"
                  dir="ltr"
                  value={channelPackage}
                  onChange={(e) => setChannelPackage(e.target.value)}
                  placeholder={
                    channelKind === 'whatsapp_business'
                      ? 'com.whatsapp.w4b'
                      : channelKind === 'whatsapp'
                        ? 'com.whatsapp'
                        : 'اتركه فارغاً للويب'
                  }
                  className="w-full rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2 text-xs text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                />
              </div>
            </div>

            {channelError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{channelError}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                إذا أضفت رقم المطور للبرمجيات، سيظهر تلقائياً أسفل رسالة التفعيل كرقم دعم للمتجر.
              </p>
              <button
                type="submit"
                className="btn-press inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                حفظ الحساب
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#ece7da] dark:border-navy-800">
          {authState.whatsappChannels.map((channel) => {
            const isBusiness = channel.kind === 'whatsapp_business';
            const isWeb = channel.kind === 'whatsapp_web';
            const Icon = isBusiness ? Briefcase : isWeb ? Globe : MessageCircle;
            const kindLabel = isBusiness
              ? 'واتساب الأعمال'
              : isWeb
                ? 'واتساب ويب'
                : 'واتساب عادي';

            return (
              <div
                key={channel.id}
                className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                  channel.enabled
                    ? 'border-[#e4decf] dark:border-navy-800 bg-[#faf8f2]/70 dark:bg-navy-950/60'
                    : 'border-dashed border-slate-300 dark:border-navy-700 bg-slate-50/60 dark:bg-navy-950/30 opacity-75'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isBusiness
                        ? 'bg-teal-600/15 text-teal-700 dark:text-teal-300'
                        : isWeb
                          ? 'bg-navy-800/10 dark:bg-navy-700/60 text-navy-800 dark:text-slate-200'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] truncate">
                      {channel.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] truncate">
                      {kindLabel}
                      {channel.senderPhone ? ` · ${channel.senderPhone}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleChannel(channel.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${
                      channel.enabled
                        ? 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-navy-700 text-slate-500 dark:text-[#8ea0b3]'
                    }`}
                  >
                    {channel.enabled ? 'مفعّل' : 'متوقف'}
                  </button>
                  {!channel.isDefault && (
                    <button
                      type="button"
                      onClick={() => handleDeleteChannel(channel.id)}
                      aria-label="حذف حساب الواتساب"
                      className="p-1.5 rounded-lg border border-rose-200/80 dark:border-rose-800/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {hasDevCreds && (
          <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  إرسال بيانات التفعيل عبر واتساب / واتساب الأعمال
                </p>
                <p className="text-[11px] font-mono text-emerald-800/80 dark:text-emerald-300/85 truncate" dir="ltr">
                  {activeDevPhone || authState.devAuth?.phoneMasked || '••••••'} · {activeDevCode}
                </p>
              </div>
              {activeDevPhone && (
                <button
                  type="button"
                  onClick={() => void handleCopy(devActivationMsg, 'dev-activation-msg')}
                  className="btn-press inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-navy-900 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap self-start sm:self-center"
                >
                  {copiedKey === 'dev-activation-msg' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      تم نسخ الرسالة
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      نسخ رسالة التفعيل
                    </>
                  )}
                </button>
              )}
            </div>
            {activeDevPhone ? (
              <WhatsAppChannelButtons
                phone={activeDevPhone}
                message={devActivationMsg}
                channels={authState.whatsappChannels}
                fullWidth
              />
            ) : (
              <form
                onSubmit={(e) => void handleUnlockDevForWhatsApp(e)}
                className="flex flex-col sm:flex-row gap-2 pt-1"
              >
                <input
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  value={devUnlockPwd}
                  onChange={(e) => {
                    setDevUnlockPwd(e.target.value);
                    if (devUnlockError) setDevUnlockError(null);
                  }}
                  placeholder="أدخل كلمة مرور المطور لفك التشفير والإرسال"
                  className="flex-1 rounded-lg border border-emerald-300/80 dark:border-emerald-700/60 bg-white dark:bg-navy-900 px-3 py-2 text-xs text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <button
                  type="submit"
                  disabled={isUnlockingDev}
                  className="btn-press px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap disabled:opacity-60"
                >
                  {isUnlockingDev ? 'جاري التحقق...' : 'فك التشفير للإرسال'}
                </button>
              </form>
            )}
            {devUnlockError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{devUnlockError}</p>
            )}
          </div>
        )}
      </section>

      {/* Direct Android APK Download Link Configuration */}
      <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                رابط تحميل ملف التطبيق (APK) المباشر
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                ضع رابط ملف APK المرفوع (من GitHub Releases أو Google Drive) ليعمل زر التحميل في شاشة الدخول مباشرةً
              </p>
            </div>
          </div>

          {authState.apkDownloadUrl && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 whitespace-nowrap self-start sm:self-center">
              <CheckCircle2 className="w-3.5 h-3.5" />
              مرتبط بشاشة الدخول
            </span>
          )}
        </div>

        <form onSubmit={handleSaveApkUrl} className="space-y-3 pt-2 border-t border-[#ece7da] dark:border-navy-800">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="url"
              dir="ltr"
              value={apkUrlInput}
              onChange={(e) => {
                setApkUrlInput(e.target.value);
                if (apkUrlError) setApkUrlError(null);
              }}
              placeholder="https://example.com/smart-debt-ledger.apk"
              className="flex-1 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
            />
            <button
              type="submit"
              className="btn-press inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              حفظ الرابط
            </button>
          </div>
          {apkUrlError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{apkUrlError}</p>
          )}
        </form>

        <div className="pt-3 border-t border-[#ece7da] dark:border-navy-800 space-y-2">
          <p className="text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]">
            رابط التحميل المستقل للمشاركة مع التجار والعملاء
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950 p-2.5">
            <span
              dir="ltr"
              className="flex-1 text-xs font-mono text-slate-600 dark:text-[#9eb0c4] truncate px-1"
            >
              {standaloneInstallUrl}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy(standaloneInstallUrl, 'install_link')}
              className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#f4f1e8] hover:border-gold-500/50 shrink-0"
            >
              {copiedKey === 'install_link' ? (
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
          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gold-500/45 bg-gold-500/10 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 text-xs font-bold transition-colors"
          >
            <QrCode className="w-4 h-4" />
            عرض وتحميل رمز QR للدخول المباشر إلى واجهة تسجيل الدخول
          </button>
        </div>
      </section>
      <QrCodeModal
        open={qrModalOpen}
        businessName={businessName}
        onClose={() => setQrModalOpen(false)}
        onCopied={() => onNotify('success', 'تم نسخ رابط تسجيل الدخول بنجاح.')}
      />
    </>
  );
}
