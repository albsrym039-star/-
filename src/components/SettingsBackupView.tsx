import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  History,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  LedgerDatabase,
  LedgerSettings,
  RecoverySnapshot,
  StorageDiagnostics,
} from '../types';
import {
  CURRENCIES,
  estimateSmsSegments,
  formatBytes,
  formatDateTimeArabic,
  formatMoney,
} from '../lib/format';
import { downloadFullJsonBackup, downloadLedgerBackupPdf, parseBackupFile } from '../lib/pdfBackup';
import {
  DEFAULT_DUE_REMINDER_TEMPLATE,
  DEFAULT_NEW_DEBT_ON_YOU_TEMPLATE,
  DEFAULT_PAYMENT_RECEIVED_TEMPLATE,
  DEFAULT_PAYMENT_SENT_TEMPLATE,
  DEFAULT_REMINDER_TEMPLATE,
} from '../lib/sampleData';
import { LifetimeActivationCard } from './LifetimeActivationCard';
import { TelegramBackupCard } from './TelegramBackupCard';
import type { AppAuthState, DeveloperSecretPayload } from '../lib/appAuth';
import type { HandledErrorEvent, SystemHealthReport } from '../lib/systemHealth';
import { toAsciiDigits } from '../lib/firebase';

interface SettingsBackupViewProps {
  database: LedgerDatabase;
  scopeKey?: string;
  diagnostics: StorageDiagnostics | null;
  healthReport: SystemHealthReport | null;
  handledErrors: HandledErrorEvent[];
  snapshots: RecoverySnapshot[];
  onSaveSettings: (next: LedgerSettings, options?: { silent?: boolean }) => void;
  onCreateSnapshot: (reason: string) => void;
  onRestoreSnapshot: (snap: RecoverySnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onImportDatabase: (imported: LedgerDatabase, mode: 'replace' | 'merge') => void;
  onRunIntegrityCheck: () => void;
  onClearErrorLog: () => void;
  onRequestPersistentStorage: () => void;
  onSaveOpfsBackup: () => void;
  onRestoreOpfsBackup: () => void;
  onLoadSampleData: () => void;
  onClearAllData: () => void;
  authState: AppAuthState;
  devSession?: DeveloperSecretPayload | null;
  onDevSessionChange?: (next: DeveloperSecretPayload | null) => void;
  onAuthChange: (next: AppAuthState) => void;
  onNotify: (type: 'success' | 'info' | 'error', message: string) => void;
}

export function SettingsBackupView({
  database,
  scopeKey,
  diagnostics,
  healthReport,
  handledErrors,
  snapshots,
  onSaveSettings,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onImportDatabase,
  onRunIntegrityCheck,
  onClearErrorLog,
  onRequestPersistentStorage,
  onSaveOpfsBackup,
  onRestoreOpfsBackup,
  onLoadSampleData,
  onClearAllData,
  authState,
  devSession,
  onDevSessionChange,
  onAuthChange,
  onNotify,
}: SettingsBackupViewProps) {
  const [businessName, setBusinessName] = useState(database.settings.businessName);
  const [ownerName, setOwnerName] = useState(database.settings.ownerName);
  const [businessPhone, setBusinessPhone] = useState(database.settings.businessPhone);
  const [businessAddress, setBusinessAddress] = useState(database.settings.businessAddress);
  const [currencyCode, setCurrencyCode] = useState(database.settings.currencyCode);
  const [defaultDueDays, setDefaultDueDays] = useState(String(database.settings.defaultDueDays));
  const [mastercardNumber, setMastercardNumber] = useState(database.settings.mastercardNumber ?? '');
  const [reminderTemplate, setReminderTemplate] = useState(database.settings.reminderTemplate);
  const [dueReminderTemplate, setDueReminderTemplate] = useState(
    database.settings.dueReminderTemplate ?? DEFAULT_DUE_REMINDER_TEMPLATE,
  );
  const [paymentReceivedTemplate, setPaymentReceivedTemplate] = useState(
    database.settings.paymentReceivedTemplate ?? DEFAULT_PAYMENT_RECEIVED_TEMPLATE,
  );
  const [paymentSentTemplate, setPaymentSentTemplate] = useState(
    database.settings.paymentSentTemplate ?? DEFAULT_PAYMENT_SENT_TEMPLATE,
  );
  const [newDebtOnYouTemplate, setNewDebtOnYouTemplate] = useState(
    database.settings.newDebtOnYouTemplate ?? DEFAULT_NEW_DEBT_ON_YOU_TEMPLATE,
  );
  const [activeTemplateType, setActiveTemplateType] = useState<
    'new_debt' | 'new_debt_on_you' | 'payment_due' | 'payment_received' | 'payment_sent'
  >('new_debt');

  const [pendingImport, setPendingImport] = useState<LedgerDatabase | null>(null);
  const [importError, setImportError] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<string | null>(null);
  const lastSavedJsonRef = useRef<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const templateTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setBusinessName(database.settings.businessName);
    setOwnerName(database.settings.ownerName);
    setBusinessPhone(database.settings.businessPhone);
    setBusinessAddress(database.settings.businessAddress);
    setCurrencyCode(database.settings.currencyCode);
    setDefaultDueDays(String(database.settings.defaultDueDays));
    setMastercardNumber(database.settings.mastercardNumber ?? '');
    setReminderTemplate(database.settings.reminderTemplate);
    setDueReminderTemplate(
      database.settings.dueReminderTemplate ?? DEFAULT_DUE_REMINDER_TEMPLATE,
    );
    setPaymentReceivedTemplate(
      database.settings.paymentReceivedTemplate ?? DEFAULT_PAYMENT_RECEIVED_TEMPLATE,
    );
    setPaymentSentTemplate(
      database.settings.paymentSentTemplate ?? DEFAULT_PAYMENT_SENT_TEMPLATE,
    );
    setNewDebtOnYouTemplate(
      database.settings.newDebtOnYouTemplate ?? DEFAULT_NEW_DEBT_ON_YOU_TEMPLATE,
    );
  }, [database.settings]);

  const activeTemplateValue =
    activeTemplateType === 'new_debt_on_you'
      ? newDebtOnYouTemplate
      : activeTemplateType === 'payment_sent'
        ? paymentSentTemplate
        : activeTemplateType === 'payment_received'
          ? paymentReceivedTemplate
          : activeTemplateType === 'payment_due'
            ? dueReminderTemplate
            : reminderTemplate;

  const setActiveTemplateValue = (next: string) => {
    if (activeTemplateType === 'new_debt_on_you') {
      setNewDebtOnYouTemplate(next);
    } else if (activeTemplateType === 'payment_sent') {
      setPaymentSentTemplate(next);
    } else if (activeTemplateType === 'payment_received') {
      setPaymentReceivedTemplate(next);
    } else if (activeTemplateType === 'payment_due') {
      setDueReminderTemplate(next);
    } else {
      setReminderTemplate(next);
    }
  };

  const handleResetActiveTemplate = () => {
    if (activeTemplateType === 'new_debt_on_you') {
      setNewDebtOnYouTemplate(DEFAULT_NEW_DEBT_ON_YOU_TEMPLATE);
    } else if (activeTemplateType === 'payment_sent') {
      setPaymentSentTemplate(DEFAULT_PAYMENT_SENT_TEMPLATE);
    } else if (activeTemplateType === 'payment_received') {
      setPaymentReceivedTemplate(DEFAULT_PAYMENT_RECEIVED_TEMPLATE);
    } else if (activeTemplateType === 'payment_due') {
      setDueReminderTemplate(DEFAULT_DUE_REMINDER_TEMPLATE);
    } else {
      setReminderTemplate(DEFAULT_REMINDER_TEMPLATE);
    }
  };

  const handleInsertVariable = (token: string) => {
    const el = templateTextareaRef.current;
    const current = activeTemplateValue;
    if (!el) {
      setActiveTemplateValue(`${current}${token}`);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    setActiveTemplateValue(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const buildSettingsPayload = (): { ok: true; settings: LedgerSettings } | { ok: false } => {
    const cleanMastercard = toAsciiDigits(mastercardNumber).replace(/[^\d]/g, '').slice(0, 10);
    if (cleanMastercard && cleanMastercard.length !== 10) {
      return { ok: false };
    }
    const curr = CURRENCIES.find((c) => c.code === currencyCode) ?? CURRENCIES[0];
    const days = Math.max(0, Math.min(365, Math.floor(Number(defaultDueDays) || 0)));
    const unifiedNewDebt = reminderTemplate.trim() || DEFAULT_REMINDER_TEMPLATE;
    const unifiedDue = dueReminderTemplate.trim() || DEFAULT_DUE_REMINDER_TEMPLATE;
    const unifiedReceived = paymentReceivedTemplate.trim() || DEFAULT_PAYMENT_RECEIVED_TEMPLATE;
    const unifiedSent = paymentSentTemplate.trim() || DEFAULT_PAYMENT_SENT_TEMPLATE;
    const unifiedNewDebtOnYou = newDebtOnYouTemplate.trim() || DEFAULT_NEW_DEBT_ON_YOU_TEMPLATE;

    return {
      ok: true,
      settings: {
        ...database.settings,
        businessName: businessName.trim() || 'دفتر الديون الذكي',
        ownerName: ownerName.trim(),
        businessPhone: businessPhone.trim(),
        businessAddress: businessAddress.trim(),
        currencyCode: curr.code,
        currencySymbol: curr.symbol,
        defaultDueDays: days,
        mastercardNumber: cleanMastercard,
        reminderTemplate: unifiedNewDebt,
        smsReminderTemplate: unifiedNewDebt,
        dueReminderTemplate: unifiedDue,
        smsDueReminderTemplate: unifiedDue,
        paymentReceivedTemplate: unifiedReceived,
        smsPaymentReceivedTemplate: unifiedReceived,
        paymentSentTemplate: unifiedSent,
        smsPaymentSentTemplate: unifiedSent,
        newDebtOnYouTemplate: unifiedNewDebtOnYou,
        smsNewDebtOnYouTemplate: unifiedNewDebtOnYou,
      },
    };
  };

  useEffect(() => {
    const built = buildSettingsPayload();
    if (!built.ok) return;
    const candidateJson = JSON.stringify(built.settings);
    const currentJson = JSON.stringify(database.settings);
    if (candidateJson === currentJson || candidateJson === lastSavedJsonRef.current) return;

    const timer = window.setTimeout(() => {
      lastSavedJsonRef.current = candidateJson;
      onSaveSettings(built.settings, { silent: true });
      setAutoSavedAt(
        new Date().toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' }),
      );
    }, 1100);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    businessName,
    ownerName,
    businessPhone,
    businessAddress,
    currencyCode,
    defaultDueDays,
    mastercardNumber,
    reminderTemplate,
    dueReminderTemplate,
    paymentReceivedTemplate,
    paymentSentTemplate,
    newDebtOnYouTemplate,
  ]);

  const handleSubmitSettings = (e: FormEvent) => {
    e.preventDefault();
    const built = buildSettingsPayload();
    if (!built.ok) {
      onNotify('error', 'رقم حساب ماستر كارد يجب أن يتكون من 10 أرقام بالضبط.');
      return;
    }
    lastSavedJsonRef.current = JSON.stringify(built.settings);
    onSaveSettings(built.settings);
    setAutoSavedAt(
      new Date().toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' }),
    );
  };

  const handleExportFullJson = () => {
    setImportError('');
    try {
      downloadFullJsonBackup(database);
      onNotify(
        'success',
        `تم تصدير النسخة الاحتياطية الكاملة (${database.contacts.length} حساب · ${database.transactions.length} عملية).`,
      );
    } catch {
      setImportError('تعذر تصدير ملف النسخة الاحتياطية الكاملة حالياً.');
    }
  };

  const handleExportPDF = async () => {
    setImportError('');
    setIsExportingPdf(true);
    try {
      await downloadLedgerBackupPdf(database);
    } catch {
      setImportError('تعذر إنشاء ملف PDF حالياً. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    setPendingImport(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsParsingImport(true);
    try {
      const normalized = await parseBackupFile(file);
      if (!normalized) {
        setImportError(
          'تعذر قراءة الملف. تأكد من اختيار ملف نسخة احتياطية بصيغة JSON أو PDF تم تصديره من دفتر الديون الذكي.',
        );
        return;
      }
      setPendingImport(normalized);
    } catch {
      setImportError('تعذر قراءة ملف النسخة الاحتياطية.');
    } finally {
      setIsParsingImport(false);
    }
  };

  return (
    <div className="space-y-6 w-full">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 dark:text-[#f4f1e8] tracking-tight">
          التخزين والنسخ الاحتياطي والإعدادات
        </h1>
        <p className="text-sm text-slate-500 dark:text-[#8ea0b3] mt-1">
          إدارة بيانات نشاطك التجاري، حماية السجلات، واستعادة النسخ الاحتياطية
        </p>
      </div>

      {/* Lifetime license activation & WhatsApp delivery */}
      <LifetimeActivationCard
        authState={authState}
        businessName={database.settings.businessName}
        devSession={devSession}
        onDevSessionChange={onDevSessionChange}
        onAuthChange={onAuthChange}
        onNotify={onNotify}
      />

      {/* Storage status & local protection */}
      <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-gold-100/70 dark:bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/30 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                حالة التخزين وحماية البيانات
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                ذاكرة مدمجة من 4 طبقات (IndexedDB v2 + نسخة مرآة + OPFS تلقائي + Cache Vault) مع بصمة تحقق ومزامنة بين التبويبات
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRunIntegrityCheck}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-[#f7f5ef] dark:bg-navy-850 hover:bg-slate-100 dark:hover:bg-navy-700 text-xs font-medium text-navy-900 dark:text-[#e8e3d5] transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4 text-gold-700 dark:text-gold-400" />
            فحص وإصلاح السلامة
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-[#ece7da] dark:border-navy-800">
          <div>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">المحرك النشط</p>
            <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8] mt-1">
              {diagnostics?.primaryEngine === 'indexeddb'
                ? `IndexedDB v${diagnostics.schemaVersion} (مُفهرس)`
                : 'تخزين محلي آمن'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">النسخة المرآة</p>
            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 mt-1 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {diagnostics?.mirrorSkippedDueToSize
                ? 'IndexedDB فقط (>3.5 م.ب)'
                : diagnostics?.mirrorSynced
                  ? 'متطابقة ومحمية'
                  : 'جاري المزامنة'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">الحجم المستخدم فعلياً</p>
            <p className="text-sm font-semibold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8] mt-1">
              {formatBytes(diagnostics?.bytesUsed ?? 0)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3]">آخر حفظ فعلي</p>
            <p className="text-xs font-medium text-navy-900 dark:text-[#e8e3d5] mt-1.5">
              {formatDateTimeArabic(diagnostics?.lastSavedAt ?? database.lastSavedAt)}
            </p>
          </div>
        </div>

        {/* Real capacity & Persistent Storage panel */}
        <div className="p-4 rounded-2xl bg-[#f7f5ef] dark:bg-navy-850/70 border border-[#e4decf] dark:border-navy-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4 text-gold-700 dark:text-gold-300 shrink-0" />
              <div>
                <p className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8]">
                  سعة قاعدة البيانات المدمجة (الحد المنطقي: 100 ج.ب)
                </p>
                <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                  تعتمد السعة الكتابية الفعلية على المساحة الحرة في جهازك وحصة المتصفح
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onRequestPersistentStorage}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                diagnostics?.persisted
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              {diagnostics?.persisted ? 'التخزين الدائم مفعّل' : 'تفعيل حماية التخزين الدائم'}
            </button>
          </div>

          {(() => {
            const quota = diagnostics?.browserQuotaBytes ?? null;
            const usage = diagnostics?.browserUsageBytes ?? diagnostics?.bytesUsed ?? 0;
            const pct =
              quota && quota > 0 ? Math.min(100, Math.max(0.2, (usage / quota) * 100)) : 0;
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-[#b4c0ce]">
                    المستخدم من حصة المتصفح:{' '}
                    <strong className="font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8]">
                      {formatBytes(usage)}
                    </strong>
                  </span>
                  <span className="text-slate-600 dark:text-[#b4c0ce]">
                    السعة المتاحة حالياً على الجهاز:{' '}
                    <strong className="font-mono tabular-nums text-gold-700 dark:text-gold-300">
                      {quota ? formatBytes(quota) : 'غير متاحة من المتصفح'}
                    </strong>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-navy-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gold-500 transition-all duration-300"
                    style={{ width: `${quota ? pct : 1}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] leading-relaxed">
                  لا يمكن لتطبيق ويب حجز ملف ثابت بحجم 100 جيجابايت مسبقاً داخل المتصفح، لكن تم بناء
                  قاعدة البيانات المدمجة بجداول مفهرسة منفصلة (<span className="font-mono">contacts</span>،{' '}
                  <span className="font-mono">transactions</span>،{' '}
                  <span className="font-mono">snapshots</span>) لتتوسع ديناميكياً وتستوعب مئات الآلاف من
                  العمليات حتى السعة المتاحة على جهازك (بحد أقصى منطقي 100 ج.ب).
                </p>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-navy-700/80 text-[11px] text-slate-600 dark:text-[#b4c0ce]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                الطبقات النشطة:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {diagnostics?.memoryLayersActive ?? 0} / 4
                </strong>
              </span>
              <span>
                OPFS التلقائي:{' '}
                <strong
                  className={
                    diagnostics?.opfsSynced
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-[#8ea0b3]'
                  }
                >
                  {!diagnostics?.opfsSupported
                    ? 'غير مدعوم'
                    : diagnostics?.opfsSynced
                      ? `متطابق (${formatBytes(diagnostics.opfsBytes ?? 0)})`
                      : 'قيد المزامنة'}
                </strong>
              </span>
              <span>
                Cache Vault:{' '}
                <strong
                  className={
                    diagnostics?.cacheVaultSynced
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-[#8ea0b3]'
                  }
                >
                  {diagnostics?.cacheVaultSupported === false
                    ? 'غير مدعوم'
                    : diagnostics?.cacheVaultSynced
                      ? 'متطابق'
                      : 'قيد المزامنة'}
                </strong>
              </span>
              {diagnostics?.integrityChecksum && (
                <span>
                  بصمة السلامة:{' '}
                  <strong className="font-mono text-navy-900 dark:text-[#f4f1e8]">
                    {diagnostics.integrityChecksum}
                  </strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSaveOpfsBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-slate-100 dark:hover:bg-navy-800 text-xs font-medium text-navy-800 dark:text-[#dfd9c8] transition-colors"
              >
                <HardDrive className="w-3.5 h-3.5 text-gold-700 dark:text-gold-400" />
                حفظ في الذاكرة المدمجة الآن
              </button>
              <button
                type="button"
                onClick={onRestoreOpfsBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-slate-100 dark:hover:bg-navy-800 text-xs font-medium text-navy-800 dark:text-[#dfd9c8] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                استعادة من الذاكرة المدمجة
              </button>
            </div>
          </div>
        </div>

        {/* Automatic error handler & system health */}
        <div className="p-4 rounded-xl bg-[#f7f5ef] dark:bg-navy-850/70 border border-[#e4decf] dark:border-navy-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8]">
                معالج الأخطاء وسلامة النظام التلقائي
              </p>
            </div>
            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              يعمل تلقائياً
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-[#b4c0ce] leading-relaxed">
            {healthReport
              ? `${healthReport.summary} (آخر فحص: ${formatDateTimeArabic(healthReport.checkedAt)})`
              : 'يفحص النظام تلقائياً سلامة الحسابات والعمليات والتواريخ والقوالب عند التشغيل وعند الاستيراد، ويعالج أي أخطاء مفاجئة لحماية بياناتك.'}
          </p>
          {handledErrors.length > 0 && (
            <div className="pt-2 border-t border-[#e4decf]/80 dark:border-navy-700/80 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  تم التعامل تلقائياً مع {handledErrors.length} تنبيه تشغيل
                </span>
                <button
                  type="button"
                  onClick={onClearErrorLog}
                  className="text-[11px] font-medium text-gold-600 dark:text-gold-400 hover:underline"
                >
                  مسح السجل
                </button>
              </div>
              <ul className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                {handledErrors.slice(0, 5).map((err) => (
                  <li key={err.id} className="truncate">
                    • {formatDateTimeArabic(err.timestamp)} — {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Storage architecture note */}
        <div className="flex items-start gap-3 p-4 rounded-lg bg-[#f7f5ef] dark:bg-navy-850/60 border border-[#e4decf] dark:border-navy-800 text-xs sm:text-sm">
          <ShieldCheck className="w-4 h-4 text-gold-700 dark:text-gold-400 mt-0.5 shrink-0" />
          <p className="text-slate-600 dark:text-[#b4c0ce] leading-relaxed">
            <strong className="font-semibold text-navy-900 dark:text-[#f4f1e8]">
              حماية محلية متعددة الطبقات:{' '}
            </strong>
            تُحفظ عملياتك فوراً على جهازك عبر قاعدة بيانات IndexedDB المفهرسة مع نقاط استعادة تلقائية،
            ويمكنك تنزيل نسخة احتياطية بصيغة PDF أو ملف ZIP لكشوفات العملاء واستعادتها في أي وقت.
          </p>
        </div>

        {/* Export / Import actions */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportFullJson}
            className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            تصدير نسخة احتياطية كاملة (JSON)
          </button>

          <button
            type="button"
            onClick={() => void handleExportPDF()}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gold-500/45 bg-gold-500/10 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 font-semibold text-sm transition-colors whitespace-nowrap disabled:opacity-60"
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {isExportingPdf ? 'جارٍ إنشاء PDF...' : 'تصدير نسخة احتياطية (PDF)'}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isParsingImport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-500/45 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
          >
            {isParsingImport ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {isParsingImport ? 'جارٍ القراءة...' : 'استعادة نسخة احتياطية (JSON / PDF)'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json,.pdf,application/pdf"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => onCreateSnapshot('نسخة استعادة يدوية')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 hover:bg-[#f7f5ef] dark:hover:bg-navy-800 text-navy-800 dark:text-[#c7d1dc] text-sm font-medium transition-colors whitespace-nowrap"
          >
            <History className="w-4 h-4" />
            إنشاء نقطة استعادة الآن
          </button>
        </div>

        {importError && (
          <p className="text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-4 py-2.5">
            {importError}
          </p>
        )}

        {pendingImport && (
          <div className="p-4 rounded-lg bg-[#f7f5ef] dark:bg-navy-850/90 border border-[#e4decf] dark:border-navy-700 space-y-3">
            <p className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8]">
              ملف النسخة الاحتياطية جاهز للاستيراد
            </p>
            <p className="text-xs text-slate-600 dark:text-[#b4c0ce]">
              يحتوي الملف على {pendingImport.contacts.length} حساب و{' '}
              {pendingImport.transactions.length} عملية مالية. اختر طريقة الاستيراد:
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onImportDatabase(pendingImport, 'merge');
                  setPendingImport(null);
                }}
                className="px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-xs font-medium transition-colors"
              >
                دمج مع البيانات الحالية (آمن)
              </button>
              <button
                type="button"
                onClick={() => {
                  onImportDatabase(pendingImport, 'replace');
                  setPendingImport(null);
                }}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium transition-colors"
              >
                استبدال كامل للدفتر
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-[#b4c0ce] hover:bg-slate-200 dark:hover:bg-navy-700 transition-colors"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Recovery snapshots */}
      <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              نقاط الاستعادة التلقائية
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
              يحتفظ النظام بآخر 6 نقاط استعادة للرجوع إليها عند الحاجة
            </p>
          </div>
          <span className="text-xs text-slate-500 dark:text-[#8ea0b3]">{snapshots.length} / 6</span>
        </div>

        {snapshots.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-[#8ea0b3] py-4 text-center">
            لا توجد نقاط استعادة محفوظة بعد. يتم إنشاؤها تلقائياً قبل عمليات الحذف أو الاستيراد أو المسح.
          </p>
        ) : (
          <div className="divide-y divide-[#ece7da] dark:divide-navy-800">
            {snapshots.map((snap) => (
              <div key={snap.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-navy-900 dark:text-[#f4f1e8]">
                    {snap.reason}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                    {formatDateTimeArabic(snap.createdAt)} · {snap.contactsCount} حساب ·{' '}
                    {snap.transactionsCount} عملية · صافي:{' '}
                    <span className="font-mono tabular-nums">
                      {formatMoney(snap.netBalance, database.settings.currencySymbol)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRestoreSnapshot(snap)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-navy-850 hover:bg-slate-200 dark:hover:bg-navy-700 text-xs font-medium text-navy-900 dark:text-[#e8e3d5] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    استعادة
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSnapshot(snap.id)}
                    aria-label="حذف نقطة الاستعادة"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Telegram Backup & Restore Card */}
      <TelegramBackupCard
        database={database}
        scopeKey={scopeKey}
        onImportDatabase={onImportDatabase}
        onNotify={onNotify}
      />

      {/* Business Settings Form */}
      <form
        onSubmit={handleSubmitSettings}
        className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 space-y-5"
      >
        <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
          إعدادات النشاط التجاري والتذكير
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="set-business"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              اسم المتجر / النشاط التجاري
            </label>
            <input
              id="set-business"
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              maxLength={100}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>

          <div>
            <label
              htmlFor="set-owner"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              اسم المالك / المسؤول
            </label>
            <input
              id="set-owner"
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              maxLength={80}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>

          <div>
            <label
              htmlFor="set-phone"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              رقم الهاتف (يظهر في كشف الطباعة)
            </label>
            <input
              id="set-phone"
              type="tel"
              dir="ltr"
              value={businessPhone}
              onChange={(e) => setBusinessPhone(e.target.value)}
              maxLength={30}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm font-mono text-left text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>

          <div>
            <label
              htmlFor="set-address"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              العنوان
            </label>
            <input
              id="set-address"
              type="text"
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              maxLength={160}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-1 space-y-2.5">
            <label
              htmlFor="set-currency"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc]"
            >
              العملة المعتمدة
            </label>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="العملات المعتمدة">
              {CURRENCIES.filter((c) => c.primary).map((c) => {
                const active = currencyCode === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setCurrencyCode(c.code)}
                    aria-pressed={active}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-gold-500/15 border-gold-500 text-gold-700 dark:text-gold-300'
                        : 'bg-[#f7f5ef] dark:bg-navy-850 border-[#e4decf] dark:border-navy-700 text-navy-700 dark:text-[#98abc0] hover:border-gold-500/40'
                    }`}
                  >
                    <span>{c.code === 'IQD' ? 'دينار عراقي' : 'دولار أمريكي'}</span>
                    <span className="font-mono opacity-80">({c.symbol})</span>
                  </button>
                );
              })}
            </div>
            <select
              id="set-currency"
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            >
              <optgroup label="العملات المعتمدة">
                {CURRENCIES.filter((c) => c.primary).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="بقية العملات">
                {CURRENCIES.filter((c) => !c.primary).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div>
            <label
              htmlFor="set-mastercard"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              رقم حساب ماستر كارد (10 أرقام — يظهر في إشعارات التذكير)
            </label>
            <input
              id="set-mastercard"
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={mastercardNumber}
              onChange={(e) =>
                setMastercardNumber(toAsciiDigits(e.target.value).replace(/[^\d]/g, '').slice(0, 10))
              }
              placeholder="10 أرقام"
              maxLength={10}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm font-mono text-left text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-navy-900 dark:text-[#f4f1e8]">
                قوالب الإشعارات الموحدة (واتساب و SMS)
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                قالب واحد موحد لكل نوع إشعار يُستخدم تلقائياً عند الإرسال عبر واتساب أو رسائل SMS
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetActiveTemplate}
              className="text-xs font-medium text-gold-600 dark:text-gold-400 hover:underline whitespace-nowrap"
            >
              استعادة القالب الافتراضي
            </button>
          </div>

          <div className="max-w-3xl">
            <div
              className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#f1ede2] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800"
              role="tablist"
              aria-label="اختيار نوع القالب"
            >
              {(
                [
                  { id: 'new_debt', label: 'دين جديد (لك)' },
                  { id: 'new_debt_on_you', label: 'دين جديد (عليك)' },
                  { id: 'payment_due', label: 'مستحقات مالية' },
                  { id: 'payment_received', label: 'استلام دفعة' },
                  { id: 'payment_sent', label: 'تسليم دفعة' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTemplateType === tab.id}
                  onClick={() => setActiveTemplateType(tab.id)}
                  className={`flex-1 min-w-[calc(50%-0.25rem)] sm:min-w-fit py-2 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTemplateType === tab.id
                      ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-gold-300 shadow-sm border border-gold-500/30'
                      : 'text-navy-700 dark:text-[#b4c0ce] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="set-template"
                className="text-xs font-medium text-navy-700 dark:text-[#c7d1dc]"
              >
                {activeTemplateType === 'new_debt_on_you'
                  ? 'نص القالب الموحد لإضافة دين جديد (عليك) — واتساب و SMS'
                  : activeTemplateType === 'payment_sent'
                    ? 'نص القالب الموحد لتسليمكم دفعة (الدين عليك) — واتساب و SMS'
                    : activeTemplateType === 'payment_received'
                      ? 'نص القالب الموحد لاستلام دفعة مالية — واتساب و SMS'
                      : activeTemplateType === 'payment_due'
                        ? 'نص القالب الموحد للمستحقات المالية — واتساب و SMS'
                        : 'نص القالب الموحد عند إضافة دين جديد (لك) — واتساب و SMS'}
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#8ea0b3]">
                {activeTemplateValue.length} حرف · {estimateSmsSegments(activeTemplateValue)} رسالة SMS تقريباً
              </span>
            </div>
            <textarea
              ref={templateTextareaRef}
              id="set-template"
              rows={10}
              value={activeTemplateValue}
              onChange={(e) => setActiveTemplateValue(e.target.value)}
              maxLength={2000}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-sm leading-relaxed text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 resize-y"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-[#8ea0b3] ml-1">إدراج متغير:</span>
            {[
              { token: '{name}', label: 'اسم العميل' },
              { token: '{addedAmount}', label: 'المبلغ المضاف' },
              { token: '{previousBalance}', label: 'الدين السابق' },
              { token: '{balance}', label: 'المجموع القائم بذمتكم' },
              { token: '{currencyName}', label: 'اسم العملة' },
              { token: '{mastercard}', label: 'رقم الماستر كارد' },
            ].map((item) => (
              <button
                key={item.token}
                type="button"
                onClick={() => handleInsertVariable(item.token)}
                title={item.token}
                className="px-2 py-1 rounded-md text-[11px] font-medium bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-800 dark:text-[#dfd9c8] hover:border-gold-500 hover:text-gold-700 dark:hover:text-gold-300 transition-colors"
              >
                + {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] inline-flex items-center gap-1.5">
            {autoSavedAt ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                تم الحفظ تلقائياً الساعة {autoSavedAt}
              </>
            ) : (
              'يتم حفظ أي تعديل في الإعدادات تلقائياً فور التوقف عن الكتابة.'
            )}
          </p>
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm font-medium transition-colors"
          >
            <Save className="w-4 h-4" />
            حفظ الإعدادات
          </button>
        </div>
      </form>

      {/* Data management actions */}
      <section className="bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
            إدارة بيانات الدفتر
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
            سيتم حفظ نقطة استعادة تلقائياً قبل أي مسح أو إعادة تعبئة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onLoadSampleData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-[#f7f5ef] dark:bg-navy-850 hover:bg-slate-100 dark:hover:bg-navy-700 text-xs font-medium text-navy-900 dark:text-[#e8e3d5] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            تحميل بيانات تجريبية
          </button>
          <button
            type="button"
            onClick={onClearAllData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-xs font-medium text-rose-700 dark:text-rose-300 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            مسح جميع السجلات
          </button>
        </div>
      </section>
    </div>
  );
}
