import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Briefcase,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  PencilLine,
  Phone,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserX,
} from 'lucide-react';
import {
  canUseBiometric,
  canUsePassword,
  getActiveAuthFactors,
  hasAnyReadyFactor,
  isBiometricSupported,
  registerBiometricCredential,
  setProtectionPassword,
  verifyBiometricCredential,
  type SecurityConfig,
  type SecurityMethod,
} from '../lib/securityLock';

import { toAsciiDigits } from '../lib/firebase';
import { buildDraftKey, clearDraft, loadDraft, saveDraft } from '../lib/autoSaveDraft';
import {
  loadPreferredWhatsAppType,
  savePreferredWhatsAppType,
  type MerchantWhatsAppType,
} from '../lib/format';
import {
  downloadFullJsonBackup,
  downloadLedgerBackupPdf,
  parseBackupFile,
} from '../lib/pdfBackup';
import { EmbeddedMemoryCard } from './EmbeddedMemoryCard';
import { TelegramBackupCard } from './TelegramBackupCard';
import type { LedgerDatabase, RecoverySnapshot, StorageDiagnostics } from '../types';

export interface MerchantProfileFields {
  businessName: string;
  businessPhone: string;
  mastercardNumber: string;
}

interface SecurityViewProps {
  config: SecurityConfig;
  scopeKey?: string;
  merchantName?: string;
  merchantProfile?: MerchantProfileFields;
  database?: LedgerDatabase;
  diagnostics?: StorageDiagnostics | null;
  snapshots?: RecoverySnapshot[];
  onImportDatabase?: (imported: LedgerDatabase, mode: 'replace' | 'merge') => void;
  onSyncEmbeddedVault?: () => Promise<void> | void;
  onRestoreEmbeddedVault?: () => void;
  onRunIntegrityCheck?: () => void;
  onRequestPersistentStorage?: () => void;
  onCreateSnapshot?: (reason: string) => void;
  onRestoreSnapshot?: (snap: RecoverySnapshot) => void;
  onDeleteSnapshot?: (id: string) => void;
  onSaveMerchantProfile?: (
    profile: MerchantProfileFields,
    options?: { silent?: boolean },
  ) => void;
  onUpdateConfig: (next: SecurityConfig) => void;
  onRequireVerification: (description: string, onVerified: () => void) => void;
  onLockNow: () => void;
  onNotify: (type: 'success' | 'info' | 'error', message: string) => void;
}

export function SecurityView({
  config,
  scopeKey,
  merchantName,
  merchantProfile,
  database,
  diagnostics = null,
  snapshots = [],
  onImportDatabase,
  onSyncEmbeddedVault,
  onRestoreEmbeddedVault,
  onRunIntegrityCheck,
  onRequestPersistentStorage,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onSaveMerchantProfile,
  onUpdateConfig,
  onRequireVerification,
  onLockNow,
  onNotify,
}: SecurityViewProps) {
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);
  const [bioBusy, setBioBusy] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  const profileDraftKey = buildDraftKey('merchant_profile', scopeKey);
  const initialDraft = loadDraft<MerchantProfileFields>(profileDraftKey);

  const [businessNameInput, setBusinessNameInput] = useState(
    initialDraft?.businessName ?? merchantProfile?.businessName ?? '',
  );
  const [businessPhoneInput, setBusinessPhoneInput] = useState(
    initialDraft?.businessPhone ?? merchantProfile?.businessPhone ?? '',
  );
  const [mastercardInput, setMastercardInput] = useState(
    initialDraft?.mastercardNumber ?? merchantProfile?.mastercardNumber ?? '',
  );
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileAutoSaved, setProfileAutoSaved] = useState(false);
  const [preferredWhatsApp, setPreferredWhatsApp] = useState<MerchantWhatsAppType>(() =>
    loadPreferredWhatsAppType(scopeKey),
  );

  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<LedgerDatabase | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isParsingImport, setIsParsingImport] = useState(false);

  useEffect(() => {
    setPreferredWhatsApp(loadPreferredWhatsAppType(scopeKey));
  }, [scopeKey]);

  useEffect(() => {
    if (!merchantProfile) return;
    if (loadDraft<MerchantProfileFields>(profileDraftKey)) return;
    setBusinessNameInput(merchantProfile.businessName);
    setBusinessPhoneInput(merchantProfile.businessPhone);
    setMastercardInput(merchantProfile.mastercardNumber);
  }, [
    profileDraftKey,
    merchantProfile?.businessName,
    merchantProfile?.businessPhone,
    merchantProfile?.mastercardNumber,
  ]);

  useEffect(() => {
    let active = true;
    void isBiometricSupported().then((supported) => {
      if (active) setBioSupported(supported);
    });
    return () => {
      active = false;
    };
  }, []);

  const hasPwd = canUsePassword(config);
  const hasBio = canUseBiometric(config);
  const activeFactors = getActiveAuthFactors(config);
  const ready = hasAnyReadyFactor(config);

  const enabledScopesCount = [
    config.protectAppOpen,
    config.protectEditContact,
    config.protectDeleteContact,
  ].filter(Boolean).length;

  const isFullyActive = config.enabled && ready && enabledScopesCount > 0;

  const withGuardIfProtected = (description: string, action: () => void) => {
    if (config.enabled && ready) {
      onRequireVerification(description, action);
    } else {
      action();
    }
  };

  const handleToggleMaster = () => {
    if (config.enabled) {
      withGuardIfProtected('إيقاف نظام الحماية والأمان', () => {
        onUpdateConfig({ ...config, enabled: false });
        onNotify('info', 'تم إيقاف الحماية والأمان مؤقتاً.');
      });
      return;
    }

    if (!ready) {
      onNotify(
        'error',
        config.method === 'fingerprint'
          ? 'يرجى ربط بصمة الإصبع أولاً قبل تفعيل الحماية.'
          : 'يرجى تعيين كلمة مرور الحماية أو ربط بصمة الإصبع أولاً لتفعيل الحماية.',
      );
      return;
    }

    onUpdateConfig({ ...config, enabled: true });
    onNotify('success', 'تم تفعيل نظام الحماية والأمان لحسابك.');
  };

  const handleSelectMethod = (method: SecurityMethod) => {
    if (method === config.method) return;
    withGuardIfProtected('تغيير طريقة التحقق الأمني', () => {
      onUpdateConfig({ ...config, method });
      const label =
        method === 'both'
          ? 'بصمة الإصبع أو كلمة المرور'
          : method === 'fingerprint'
            ? 'بصمة الإصبع فقط'
            : 'كلمة المرور فقط';
      onNotify('success', `تم اختيار طريقة الحماية: ${label}.`);
    });
  };

  const handleToggleScope = (
    key: 'protectAppOpen' | 'protectEditContact' | 'protectDeleteContact',
    label: string,
  ) => {
    const turningOff = config[key];
    const apply = () => {
      onUpdateConfig({ ...config, [key]: !turningOff });
      onNotify('info', !turningOff ? `تم تفعيل ${label}.` : `تم إيقاف ${label}.`);
    };
    if (turningOff) {
      withGuardIfProtected(`إيقاف ${label}`, apply);
    } else {
      apply();
    }
  };

  const handleSavePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError(null);

    if (newPassword.trim().length < 4) {
      setPwdError('كلمة مرور الحماية يجب أن تتكون من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('كلمتا المرور غير متطابقتين. يرجى إعادة التأكد.');
      return;
    }

    const doSave = async () => {
      setSavingPwd(true);
      const res = await setProtectionPassword(config, newPassword);
      setSavingPwd(false);
      if (!res.ok) {
        setPwdError(res.error ?? 'تعذّر حفظ كلمة مرور الحماية.');
        return;
      }
      const nextMethod: SecurityMethod =
        res.config.method === 'fingerprint' ? 'both' : res.config.method;
      onUpdateConfig({
        ...res.config,
        method: nextMethod,
      });
      setNewPassword('');
      setConfirmPassword('');
      onNotify('success', hasPwd ? 'تم تحديث كلمة مرور الحماية بنجاح.' : 'تم تعيين كلمة مرور الحماية بنجاح.');
    };

    if (hasPwd) {
      withGuardIfProtected('تغيير كلمة مرور الحماية', () => {
        void doSave();
      });
    } else {
      await doSave();
    }
  };

  const handleRegisterFingerprint = async () => {
    setBioBusy(true);
    const res = await registerBiometricCredential(merchantName?.trim() || 'حساب التاجر');
    setBioBusy(false);
    if (!res.ok || !res.credentialId) {
      onNotify('error', res.error ?? 'تعذّر تفعيل بصمة الإصبع.');
      return;
    }
    const nextMethod: SecurityMethod =
      config.method === 'password' && hasPwd ? 'both' : config.method === 'password' ? 'fingerprint' : config.method;
    onUpdateConfig({
      ...config,
      biometricCredentialId: res.credentialId,
      biometricLabel: res.label ?? 'بصمة الجهاز',
      method: nextMethod,
    });
    onNotify('success', 'تم ربط بصمة الإصبع بنجاح وتجهيزها للحماية.');
  };

  const handleTestFingerprint = async () => {
    if (!config.biometricCredentialId) return;
    setBioBusy(true);
    const res = await verifyBiometricCredential(config.biometricCredentialId);
    setBioBusy(false);
    if (res.ok) {
      onNotify('success', 'تم التحقق من بصمة الإصبع بنجاح!');
    } else {
      onNotify('error', res.error ?? 'فشل اختبار بصمة الإصبع.');
    }
  };

  const handleRemoveFingerprint = () => {
    withGuardIfProtected('إلغاء ربط بصمة الإصبع', () => {
      const nextMethod: SecurityMethod =
        hasPwd ? 'password' : config.method;
      const shouldDisable = config.enabled && !hasPwd;
      onUpdateConfig({
        ...config,
        biometricCredentialId: null,
        biometricLabel: null,
        method: nextMethod,
        enabled: shouldDisable ? false : config.enabled,
      });
      onNotify('info', 'تم إلغاء ربط بصمة الإصبع.');
    });
  };

  useEffect(() => {
    if (!merchantProfile || !onSaveMerchantProfile) return;
    const cleanName = businessNameInput.trim().slice(0, 100);
    const cleanPhone = toAsciiDigits(businessPhoneInput).trim().slice(0, 30);
    const cleanCard = toAsciiDigits(mastercardInput).replace(/[^\d]/g, '').slice(0, 10);
    const unchanged =
      cleanName === (merchantProfile.businessName ?? '').trim() &&
      cleanPhone === (merchantProfile.businessPhone ?? '').trim() &&
      cleanCard === (merchantProfile.mastercardNumber ?? '').trim();

    if (unchanged) {
      clearDraft(profileDraftKey);
      return;
    }

    saveDraft<MerchantProfileFields>(profileDraftKey, {
      businessName: businessNameInput,
      businessPhone: businessPhoneInput,
      mastercardNumber: mastercardInput,
    });
    setProfileAutoSaved(false);

    // If security lock is enabled, keep draft saved locally until verified via submit button.
    if (config.enabled && ready) return;
    if (cleanPhone && cleanPhone.replace(/[^\d]/g, '').length < 6) return;
    if (cleanCard && cleanCard.length !== 10) return;

    const timer = window.setTimeout(() => {
      onSaveMerchantProfile(
        {
          businessName: cleanName,
          businessPhone: cleanPhone,
          mastercardNumber: cleanCard,
        },
        { silent: true },
      );
      clearDraft(profileDraftKey);
      setProfileAutoSaved(true);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [
    businessNameInput,
    businessPhoneInput,
    mastercardInput,
    merchantProfile,
    onSaveMerchantProfile,
    profileDraftKey,
    config.enabled,
    ready,
  ]);

  const handleSaveMerchantProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!onSaveMerchantProfile) return;
    setProfileError(null);

    const cleanName = businessNameInput.trim().slice(0, 100);
    const cleanPhone = toAsciiDigits(businessPhoneInput).trim().slice(0, 30);
    const cleanCard = toAsciiDigits(mastercardInput).replace(/[^\d]/g, '').slice(0, 10);

    if (cleanPhone && cleanPhone.replace(/[^\d]/g, '').length < 6) {
      setProfileError('يرجى إدخال رقم هاتف صحيح (6 أرقام على الأقل).');
      return;
    }
    if (cleanCard && cleanCard.length !== 10) {
      setProfileError('رقم حساب ماستر كارد يجب أن يتكون من 10 أرقام بالضبط.');
      return;
    }

    withGuardIfProtected('تعديل معلومات حساب التاجر', () => {
      onSaveMerchantProfile({
        businessName: cleanName,
        businessPhone: cleanPhone,
        mastercardNumber: cleanCard,
      });
      clearDraft(profileDraftKey);
      setProfileAutoSaved(true);
    });
  };

  const handleExportFullJson = () => {
    if (!database) return;
    try {
      downloadFullJsonBackup(database);
      onNotify(
        'success',
        `تم تصدير نسخة احتياطية كاملة (${database.contacts.length} حساب · ${database.transactions.length} عملية).`,
      );
    } catch {
      onNotify('error', 'تعذر تصدير النسخة الاحتياطية حالياً.');
    }
  };

  const handleExportBackupPdf = async () => {
    if (!database || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await downloadLedgerBackupPdf(database);
      onNotify('success', 'تم تصدير نسخة احتياطية PDF قابلة للاستعادة بنجاح.');
    } catch {
      onNotify('error', 'تعذر إنشاء ملف PDF للنسخة الاحتياطية.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleBackupFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setPendingImport(null);
    setIsParsingImport(true);
    try {
      const parsed = await parseBackupFile(file);
      if (!parsed) {
        setImportError(
          'الملف المحدد غير صالح أو لا يحتوي على نسخة احتياطية من دفتر الديون الذكي (يدعم ملفات JSON أو PDF المصدرة من التطبيق).',
        );
        return;
      }
      setPendingImport(parsed);
    } catch {
      setImportError('تعذر قراءة ملف النسخة الاحتياطية. يرجى المحاولة بملف آخر.');
    } finally {
      setIsParsingImport(false);
    }
  };

  const handleConfirmImport = (mode: 'replace' | 'merge') => {
    if (!pendingImport || !onImportDatabase) return;
    const actionLabel =
      mode === 'replace'
        ? 'استبدال كافة البيانات بالنسخة الاحتياطية'
        : 'دمج النسخة الاحتياطية مع البيانات الحالية';
    withGuardIfProtected(actionLabel, () => {
      onImportDatabase(pendingImport, mode);
      setPendingImport(null);
      setImportError(null);
    });
  };

  const methodOptions: {
    id: SecurityMethod;
    title: string;
    subtitle: string;
    icon: typeof KeyRound;
    configured: boolean;
  }[] = [
    {
      id: 'password',
      title: 'كلمة مرور فقط',
      subtitle: 'طلب كلمة مرور الحماية الخاصة بك',
      icon: KeyRound,
      configured: hasPwd,
    },
    {
      id: 'fingerprint',
      title: 'بصمة الإصبع فقط',
      subtitle: 'التحقق السريع عبر مستشعر الجهاز',
      icon: Fingerprint,
      configured: hasBio,
    },
    {
      id: 'both',
      title: 'البصمة أو كلمة المرور',
      subtitle: 'الأكثر مرونة وأماناً عند فتح التطبيق أو التعديل',
      icon: ShieldCheck,
      configured: hasPwd || hasBio,
    },
  ];

  const scopeItems: {
    key: 'protectAppOpen' | 'protectEditContact' | 'protectDeleteContact';
    title: string;
    desc: string;
    icon: typeof Smartphone;
  }[] = [
    {
      key: 'protectAppOpen',
      title: 'حماية فتح التطبيق',
      desc: 'إظهار شاشة قفل تطلب البصمة أو كلمة المرور عند الدخول إلى التطبيق أو إعادة فتحه.',
      icon: Smartphone,
    },
    {
      key: 'protectEditContact',
      title: 'حماية تعديل الحساب والعمليات',
      desc: 'التحقق من هويتك بالبصمة أو كلمة المرور قبل تعديل بيانات العميل أو عملياته المالية أو معلومات حساب التاجر.',
      icon: PencilLine,
    },
    {
      key: 'protectDeleteContact',
      title: 'حماية حذف الحساب والعمليات',
      desc: 'طبقة أمان تمنع حذف أي حساب عميل أو عملية مالية بدون تحقق أمني، مع تأكيد إضافي بكتابة «حذف».',
      icon: UserX,
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-navy-900 dark:text-[#f4f1e8]">
            الحماية والأمان
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mt-1">
            تحكّم بحماية التطبيق والعمليات الحساسة عبر بصمة الإصبع أو كلمة مرور الحماية
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-end">
          {config.enabled && ready && config.protectAppOpen && (
            <button
              type="button"
              onClick={onLockNow}
              className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gold-500/45 bg-gold-500/12 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 text-xs font-bold whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              قفل التطبيق الآن
            </button>
          )}
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border whitespace-nowrap ${
              isFullyActive
                ? 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                : 'border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 text-slate-600 dark:text-[#96a7b9]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {isFullyActive ? `الحماية مفعّلة (${enabledScopesCount}/3)` : 'الحماية غير مفعّلة'}
          </span>
        </div>
      </div>

      {/* Merchant Information Card */}
      {merchantProfile && onSaveMerchantProfile && (
        <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gold-500/15 border border-gold-500/35 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                معلومات التاجر
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
                أدخل اسم المحل أو الشركة ورقم الهاتف ورقم حساب الماستر كارد لتظهر تلقائياً في الكشوفات وإشعارات التذكير.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSaveMerchantProfile}
            className="space-y-4 pt-3 border-t border-[#ece7da] dark:border-navy-800"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="merchant-profile-business-name"
                  className="flex items-center gap-1.5 text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  <Building2 className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400" />
                  اسم المحل أو الشركة
                </label>
                <input
                  id="merchant-profile-business-name"
                  type="text"
                  value={businessNameInput}
                  onChange={(e) => {
                    setBusinessNameInput(e.target.value);
                    if (profileError) setProfileError(null);
                  }}
                  maxLength={100}
                  placeholder="مثال: شركة النور للتجارة"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="merchant-profile-phone"
                  className="flex items-center gap-1.5 text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  <Phone className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400" />
                  رقم الهاتف
                </label>
                <input
                  id="merchant-profile-phone"
                  type="tel"
                  dir="ltr"
                  value={businessPhoneInput}
                  onChange={(e) => {
                    setBusinessPhoneInput(e.target.value);
                    if (profileError) setProfileError(null);
                  }}
                  maxLength={30}
                  placeholder="07701234567"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm font-mono text-left text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="merchant-profile-mastercard"
                  className="flex items-center gap-1.5 text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
                >
                  <CreditCard className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400" />
                  رقم حساب ماستر كارد
                </label>
                <input
                  id="merchant-profile-mastercard"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={mastercardInput}
                  onChange={(e) => {
                    const digits = toAsciiDigits(e.target.value).replace(/[^\d]/g, '').slice(0, 10);
                    setMastercardInput(digits);
                    if (profileError) setProfileError(null);
                  }}
                  maxLength={10}
                  placeholder="10 أرقام"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm font-mono text-left text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
              </div>
            </div>

            {profileError && (
              <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {profileError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] inline-flex items-center gap-1.5">
                {profileAutoSaved ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    تم الحفظ تلقائياً على جهازك ومزامنته سحابياً.
                  </>
                ) : (
                  'تُحفظ البيانات تلقائياً على جهازك وتتزامن مع حسابك السحابي عند الاتصال بالإنترنت.'
                )}
              </p>
              <button
                type="submit"
                className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs sm:text-sm whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                حفظ معلومات التاجر
              </button>
            </div>
          </form>

          {/* Preferred WhatsApp app type for sending customer notifications */}
          <div className="pt-4 border-t border-[#ece7da] dark:border-navy-800 space-y-2.5">
            <div className="space-y-0.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-navy-900 dark:text-[#dfe6ee]">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                نوع الواتساب المفضل لإرسال الإشعارات للعميل
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                يُستخدم تلقائياً عند الضغط على «تذكير واتساب» — ويمكنك تغييره أيضاً داخل نافذة الإشعار.
              </p>
            </div>
            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
              role="radiogroup"
              aria-label="نوع الواتساب المفضل لإرسال الإشعارات"
            >
              {(
                [
                  {
                    id: 'whatsapp',
                    label: 'واتساب العادي',
                    hint: 'تطبيق WhatsApp',
                    icon: MessageSquare,
                    activeCls:
                      'border-emerald-500 bg-emerald-600 text-white shadow-sm',
                  },
                  {
                    id: 'whatsapp_business',
                    label: 'واتساب الأعمال',
                    hint: 'WhatsApp Business',
                    icon: Briefcase,
                    activeCls:
                      'border-teal-500 bg-teal-600 text-white shadow-sm',
                  },
                  {
                    id: 'whatsapp_web',
                    label: 'واتساب ويب',
                    hint: 'عبر المتصفح',
                    icon: Globe,
                    activeCls:
                      'border-sky-500 bg-sky-600 text-white shadow-sm',
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = preferredWhatsApp === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setPreferredWhatsApp(opt.id);
                      savePreferredWhatsAppType(opt.id, scopeKey);
                      onNotify('success', `تم تعيين (${opt.label}) كخيار افتراضي لإرسال الإشعارات.`);
                    }}
                    className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-right transition-colors ${
                      active
                        ? opt.activeCls
                        : 'border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 text-navy-900 dark:text-[#dfe6ee] hover:border-emerald-500/45'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{opt.label}</p>
                      <p
                        className={`text-[10px] truncate ${
                          active ? 'text-white/85' : 'text-slate-500 dark:text-[#8ea0b3]'
                        }`}
                      >
                        {opt.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Full Backup & Restore Card */}
      {database && onImportDatabase && (
        <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700/80 rounded-2xl p-6 space-y-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl border bg-gold-500/15 border-gold-500/35 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                  النسخ الاحتياطي واستعادة البيانات
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
                  احفظ نسخة احتياطية كاملة من جميع حسابات العملاء والعمليات والإعدادات أو استعدها في أي وقت.
                </p>
              </div>
            </div>
            <div className="text-xs font-semibold text-slate-600 dark:text-[#a8b6c5] bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700 rounded-xl px-3.5 py-2 self-start sm:self-center whitespace-nowrap">
              {database.contacts.length} حساب · {database.transactions.length} عملية
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleExportFullJson}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-gold-500 hover:bg-gold-400 text-navy-950 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>تصدير نسخة احتياطية كاملة (JSON)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportBackupPdf()}
              disabled={isExportingPdf}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border border-[#d8d0bd] dark:border-navy-600 bg-[#faf8f2] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8] hover:border-gold-500/60 transition-colors disabled:opacity-60"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>{isExportingPdf ? 'جارٍ إنشاء PDF...' : 'تصدير PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => backupFileInputRef.current?.click()}
              disabled={isParsingImport}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-60"
            >
              {isParsingImport ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              <span>
                {isParsingImport ? 'جارٍ قراءة الملف...' : 'استعادة نسخة احتياطية (JSON / PDF)'}
              </span>
            </button>

            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json,.pdf,application/pdf"
              onChange={(e) => void handleBackupFileChange(e)}
              className="hidden"
            />
          </div>

          {importError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
              {importError}
            </div>
          )}

          {pendingImport && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                    تمت قراءة النسخة الاحتياطية بنجاح:
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                    تحتوي على <strong>{pendingImport.contacts.length}</strong> حساب و{' '}
                    <strong>{pendingImport.transactions.length}</strong> عملية. سيتم حفظ نسخة أمان تلقائية من بياناتك الحالية قبل الاستعادة.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleConfirmImport('replace')}
                  className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors"
                >
                  <span>استبدال البيانات بالكامل</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmImport('merge')}
                  className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  <span>دمج مع البيانات الحالية</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingImport(null);
                    setImportError(null);
                  }}
                  className="btn-press inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#d8d0bd] dark:border-navy-600 bg-white dark:bg-navy-900 text-slate-700 dark:text-[#cbd5e1] hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {config.enabled && ready && (
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
              <span>بما أن نظام الحماية مفعل، سيُطلب التحقق من هويتك قبل إتمام عملية استعادة البيانات.</span>
            </p>
          )}
        </section>
      )}

      {/* Telegram Backup & Restore Card */}
      {database && onImportDatabase && (
        <TelegramBackupCard
          database={database}
          scopeKey={scopeKey}
          isProtected={config.enabled && ready}
          onImportDatabase={onImportDatabase}
          onNotify={onNotify}
          withGuardIfProtected={withGuardIfProtected}
        />
      )}

      {/* Embedded Built-in App Memory Vault */}
      {database &&
        onSyncEmbeddedVault &&
        onRestoreEmbeddedVault &&
        onRunIntegrityCheck &&
        onRequestPersistentStorage &&
        onCreateSnapshot &&
        onRestoreSnapshot &&
        onDeleteSnapshot && (
          <EmbeddedMemoryCard
            database={database}
            diagnostics={diagnostics}
            snapshots={snapshots}
            isProtected={config.enabled && ready}
            onSyncVault={onSyncEmbeddedVault}
            onRestoreVault={onRestoreEmbeddedVault}
            onRunIntegrityCheck={onRunIntegrityCheck}
            onRequestPersistentStorage={onRequestPersistentStorage}
            onCreateSnapshot={onCreateSnapshot}
            onRestoreSnapshot={onRestoreSnapshot}
            onDeleteSnapshot={onDeleteSnapshot}
            withGuardIfProtected={withGuardIfProtected}
          />
        )}

      {/* Master Protection Card */}
      <section className="bg-white dark:bg-navy-900 border border-gold-500/35 dark:border-gold-500/30 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                isFullyActive
                  ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                  : 'bg-gold-500/15 border-gold-500/40 text-gold-700 dark:text-gold-300'
              }`}
            >
              {isFullyActive ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                تفعيل نظام الحماية للتاجر
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
                عند التفعيل، سيُطلب التحقق بالطريقة المختارة قبل تنفيذ أي عملية محمية أدناه.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleMaster}
            role="switch"
            aria-checked={config.enabled}
            className={`btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold transition-colors shrink-0 ${
              config.enabled
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-gold-500 hover:bg-gold-400 text-navy-950'
            }`}
          >
            {config.enabled ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                مفعّل — اضغط للإيقاف
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                تفعيل الحماية
              </>
            )}
          </button>
        </div>

        {!ready && (
          <div className="rounded-xl border border-amber-300/80 dark:border-amber-600/40 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              لبدء استخدام الحماية، قم بتعيين <strong>كلمة مرور الحماية</strong> أو{' '}
              <strong>ربط بصمة الإصبع</strong> بالأسفل ثم اضغط على «تفعيل الحماية».
            </span>
          </div>
        )}

        {config.enabled && !activeFactors.password && !activeFactors.fingerprint && (
          <div className="rounded-xl border border-rose-300/80 dark:border-rose-600/40 bg-rose-50 dark:bg-rose-950/35 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              طريقة التحقق المحددة غير مهيّأة بعد — أكمل إعدادها أو بدّل إلى طريقة جاهزة.
            </span>
          </div>
        )}

        {/* Auth method selector */}
        <div className="pt-4 border-t border-[#ece7da] dark:border-navy-800 space-y-3">
          <h3 className="text-xs font-bold text-navy-900 dark:text-[#dfe6ee]">
            طريقة التحقق المطلوبة
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {methodOptions.map((opt) => {
              const Icon = opt.icon;
              const selected = config.method === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectMethod(opt.id)}
                  className={`text-right rounded-xl border p-4 transition-colors space-y-2 ${
                    selected
                      ? 'border-gold-500 bg-gold-500/10 dark:bg-gold-500/12'
                      : 'border-[#e4decf] dark:border-navy-800 bg-[#faf8f2]/70 dark:bg-navy-950/60 hover:border-gold-500/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        selected
                          ? 'bg-gold-500 text-navy-950'
                          : 'bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#96a7b9]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                        opt.configured
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200/70 dark:bg-navy-800 text-slate-500 dark:text-[#8ea0b3]'
                      }`}
                    >
                      {opt.configured ? 'جاهزة' : 'تحتاج إعداد'}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8]">
                      {opt.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                      {opt.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Protected Operations Scopes */}
      <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
            العمليات المحمية داخل التطبيق
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
            اختر الإجراءات التي تتطلب بصمة الإصبع أو كلمة مرور الحماية قبل تنفيذها
          </p>
        </div>

        <div className="divide-y divide-[#ece7da] dark:divide-navy-800 border-t border-[#ece7da] dark:border-navy-800">
          {scopeItems.map((item) => {
            const Icon = item.icon;
            const enabled = config[item.key];
            return (
              <div
                key={item.key}
                className="py-4 flex items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      enabled
                        ? 'bg-gold-500/15 text-gold-700 dark:text-gold-300'
                        : 'bg-slate-100 dark:bg-navy-850 text-slate-400 dark:text-[#7d92a8]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8]">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => handleToggleScope(item.key, item.title)}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                    enabled ? 'bg-gold-500' : 'bg-slate-300 dark:bg-navy-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${
                      enabled ? 'right-1' : 'left-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Setup Password & Fingerprint Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Password Setup Card */}
        <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/35 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                  كلمة مرور الحماية
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                  {hasPwd ? 'كلمة مرور الحماية مضبوطة ومشفّرة محلياً' : 'لم يتم تعيين كلمة مرور حماية بعد'}
                </p>
              </div>
            </div>
            {hasPwd && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                مضبوطة
              </span>
            )}
          </div>

          <form onSubmit={(e) => void handleSavePassword(e)} className="space-y-3.5 pt-2 border-t border-[#ece7da] dark:border-navy-800">
            <div className="space-y-1.5">
              <label
                htmlFor="security-new-password"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                {hasPwd ? 'كلمة مرور حماية جديدة' : 'تعيين كلمة مرور الحماية'}
              </label>
              <div className="relative">
                <input
                  id="security-new-password"
                  type={showPwd ? 'text' : 'password'}
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (pwdError) setPwdError(null);
                  }}
                  placeholder="4 أحرف أو أرقام على الأقل"
                  className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 pr-3.5 pl-10 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((prev) => !prev)}
                  aria-label={showPwd ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-900 dark:hover:text-gold-300"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="security-confirm-password"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                تأكيد كلمة مرور الحماية
              </label>
              <input
                id="security-confirm-password"
                type={showPwd ? 'text' : 'password'}
                dir="ltr"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (pwdError) setPwdError(null);
                }}
                placeholder="أعد إدخال كلمة المرور"
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500"
              />
            </div>

            {pwdError && (
              <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {pwdError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingPwd}
              className="btn-press w-full py-2.5 px-4 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm disabled:opacity-60"
            >
              {savingPwd
                ? 'جاري الحفظ...'
                : hasPwd
                  ? 'تحديث كلمة مرور الحماية'
                  : 'حفظ كلمة مرور الحماية'}
            </button>
          </form>
        </section>

        {/* Fingerprint Setup Card */}
        <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                  بصمة الإصبع (التحقق الحيوي)
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">
                  {bioSupported === null
                    ? 'جاري فحص دعم مستشعر البصمة...'
                    : bioSupported
                      ? 'الجهاز يدعم بصمة الإصبع / التحقق الحيوي'
                      : 'مستشعر البصمة غير متاح حالياً في هذا المتصفح'}
                </p>
              </div>
            </div>
            {hasBio && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                مربوطة
              </span>
            )}
          </div>

          <div className="pt-2 border-t border-[#ece7da] dark:border-navy-800 space-y-3.5">
            {hasBio ? (
              <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
                <div className="flex items-center gap-2.5 text-emerald-800 dark:text-emerald-300">
                  <Fingerprint className="w-5 h-5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {config.biometricLabel || 'بصمة الجهاز المربوطة'}
                    </p>
                    <p className="text-[11px] opacity-85">
                      جاهزة لفتح التطبيق وتأكيد تعديل أو حذف العملاء
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bioBusy}
                    onClick={() => void handleTestFingerprint()}
                    className="btn-press flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-60"
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    {bioBusy ? 'جاري الاختبار...' : 'اختبار البصمة'}
                  </button>
                  <button
                    type="button"
                    disabled={bioBusy}
                    onClick={handleRemoveFingerprint}
                    className="btn-press inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-rose-300/80 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/35 text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    إلغاء الربط
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950/60 p-4 space-y-3 text-center">
                <span className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/12 border border-emerald-500/35 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
                  <Fingerprint className="w-6 h-6" />
                </span>
                <p className="text-xs text-slate-600 dark:text-[#9eb0c4] leading-relaxed">
                  {bioSupported === false
                    ? Capacitor.isNativePlatform()
                      ? 'لم يعثر التطبيق على بصمة إصبع مسجلة أو متاحة. سجّل بصمة من إعدادات أمان الهاتف ثم أعد المحاولة.'
                      : 'المتصفح الحالي لا يدعم البصمة مباشرة. افتح التطبيق المثبت أو استخدم متصفحاً يدعم التحقق الحيوي.'
                    : 'اربط بصمة الإصبع (أو بصمة الوجه في هاتفك) للتحقق الفوري بنقرة واحدة عند فتح التطبيق أو تعديل وحذف بيانات العملاء.'}
                </p>
                <button
                  type="button"
                  disabled={bioBusy || bioSupported === false}
                  onClick={() => void handleRegisterFingerprint()}
                  className="btn-press w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Fingerprint className="w-4 h-4" />
                  {bioBusy ? 'جاري قراءة البصمة...' : 'تفعيل بصمة الإصبع'}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
