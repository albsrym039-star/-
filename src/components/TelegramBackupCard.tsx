import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import type { LedgerDatabase } from '../types';
import { formatDateTimeArabic } from '../lib/format';
import {
  clearTelegramBackupConfig,
  discoverTelegramChats,
  fetchLatestBackupFromTelegram,
  isValidTelegramBotToken,
  isValidTelegramChatId,
  loadTelegramBackupConfig,
  saveTelegramBackupConfig,
  sendTelegramTestMessage,
  shareBackupToTelegramQuick,
  uploadBackupToTelegram,
  verifyTelegramBot,
  type TelegramBackupConfig,
  type TelegramBackupInterval,
  type TelegramDiscoveredChat,
  type TelegramRestoreResult,
} from '../lib/telegramBackup';

interface TelegramBackupCardProps {
  database: LedgerDatabase;
  scopeKey?: string;
  isProtected?: boolean;
  onImportDatabase: (imported: LedgerDatabase, mode: 'replace' | 'merge') => void;
  onNotify: (type: 'success' | 'info' | 'error', message: string) => void;
  withGuardIfProtected?: (description: string, action: () => void) => void;
}

const INTERVAL_OPTIONS: Array<{ value: TelegramBackupInterval; label: string }> = [
  { value: 30, label: 'كل 30 دقيقة' },
  { value: 60, label: 'كل ساعة' },
  { value: 360, label: 'كل 6 ساعات' },
  { value: 1440, label: 'يومياً' },
];

const CHAT_TYPE_LABELS: Record<TelegramDiscoveredChat['type'], string> = {
  private: 'محادثة شخصية',
  group: 'مجموعة',
  supergroup: 'مجموعة كبيرة',
  channel: 'قناة',
  other: 'محادثة',
};

export function TelegramBackupCard({
  database,
  scopeKey,
  isProtected = false,
  onImportDatabase,
  onNotify,
  withGuardIfProtected,
}: TelegramBackupCardProps) {
  const [savedConfig, setSavedConfig] = useState<TelegramBackupConfig | null>(() =>
    loadTelegramBackupConfig(scopeKey),
  );
  const [botToken, setBotToken] = useState(() => loadTelegramBackupConfig(scopeKey)?.botToken ?? '');
  const [chatId, setChatId] = useState(() => loadTelegramBackupConfig(scopeKey)?.chatId ?? '');
  const [showToken, setShowToken] = useState(false);
  const [showSetupForm, setShowSetupForm] = useState(
    () => !loadTelegramBackupConfig(scopeKey),
  );
  const [discoveredChats, setDiscoveredChats] = useState<TelegramDiscoveredChat[]>([]);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const [busyAction, setBusyAction] = useState<
    null | 'discover' | 'connect' | 'send_json' | 'send_pdf' | 'restore' | 'quick_json' | 'quick_pdf'
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<TelegramRestoreResult | null>(null);

  useEffect(() => {
    const loaded = loadTelegramBackupConfig(scopeKey);
    setSavedConfig(loaded);
    setBotToken(loaded?.botToken ?? '');
    setChatId(loaded?.chatId ?? '');
    setShowSetupForm(!loaded);
    setDiscoveredChats([]);
    setConfirmDisconnect(false);
    setErrorMsg(null);
    setPendingRestore(null);
  }, [scopeKey]);

  const runWithOptionalGuard = (description: string, action: () => void) => {
    if (withGuardIfProtected) {
      withGuardIfProtected(description, action);
    } else {
      action();
    }
  };

  const handleQuickShare = async (format: 'json' | 'pdf') => {
    if (busyAction) return;
    setErrorMsg(null);
    setBusyAction(format === 'json' ? 'quick_json' : 'quick_pdf');
    try {
      const outcome = await shareBackupToTelegramQuick(database, format);
      if (outcome === 'shared') {
        onNotify('success', 'تم فتح المشاركة لإرسال النسخة الاحتياطية إلى تليجرام.');
      } else if (outcome === 'downloaded') {
        onNotify(
          'info',
          'تم تنزيل ملف النسخة الاحتياطية على جهازك — يمكنك إرساله مباشرة إلى «الرسائل المحفوظة» في تليجرام.',
        );
      }
    } catch {
      onNotify('error', 'تعذر تجهيز ملف النسخة الاحتياطية للمشاركة.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDiscoverChats = async () => {
    if (busyAction) return;
    const cleanToken = botToken.trim();
    if (!isValidTelegramBotToken(cleanToken)) {
      setErrorMsg('يرجى إدخال رمز بوت صحيح من @BotFather أولاً.');
      return;
    }
    setErrorMsg(null);
    setBusyAction('discover');
    try {
      const chats = await discoverTelegramChats(cleanToken);
      setDiscoveredChats(chats);
      if (chats.length === 0) {
        setErrorMsg(
          'لم تظهر أي محادثة بعد. افتح البوت في تليجرام واضغط «ابدأ / Start» أو أرسل له رسالة ثم اضغط اكتشاف مرة أخرى.',
        );
      } else {
        setChatId(chats[0].id);
        onNotify('success', `تم العثور على ${chats.length} محادثة تليجرام جاهزة للربط.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر اكتشاف معرّف المحادثة.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectAndSave = async () => {
    if (busyAction) return;
    const cleanToken = botToken.trim();
    const cleanChatId = chatId.trim();
    if (!isValidTelegramBotToken(cleanToken)) {
      setErrorMsg('رمز البوت (Bot Token) غير صحيح. تأكد من نسخه كاملاً من @BotFather.');
      return;
    }
    if (!isValidTelegramChatId(cleanChatId)) {
      setErrorMsg('معرّف المحادثة (Chat ID) غير صحيح. استخدم رقم المعرّف أو زر الاكتشاف التلقائي.');
      return;
    }

    setErrorMsg(null);
    setBusyAction('connect');
    try {
      const botInfo = await verifyTelegramBot(cleanToken);
      await sendTelegramTestMessage(cleanToken, cleanChatId, database.settings.businessName);
      const next: TelegramBackupConfig = {
        botToken: cleanToken,
        chatId: cleanChatId,
        botUsername: botInfo.username || undefined,
        autoBackupEnabled: savedConfig?.autoBackupEnabled ?? false,
        autoBackupIntervalMinutes: savedConfig?.autoBackupIntervalMinutes ?? 60,
        lastBackupAt: savedConfig?.lastBackupAt ?? null,
        lastBackupFileId: savedConfig?.lastBackupFileId ?? null,
        lastBackupFileName: savedConfig?.lastBackupFileName ?? null,
        lastBackupFormat: savedConfig?.lastBackupFormat ?? null,
        lastBackupStatus: 'success',
        lastBackupError: null,
      };
      saveTelegramBackupConfig(next, scopeKey);
      setSavedConfig(next);
      setShowSetupForm(false);
      setDiscoveredChats([]);
      onNotify(
        'success',
        botInfo.username
          ? `تم ربط النسخ الاحتياطي بنجاح عبر البوت @${botInfo.username}.`
          : 'تم ربط النسخ الاحتياطي على حساب التليجرام بنجاح.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر ربط حساب التليجرام حالياً.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendBackup = async (format: 'json' | 'pdf') => {
    if (busyAction || !savedConfig) return;
    setErrorMsg(null);
    setBusyAction(format === 'json' ? 'send_json' : 'send_pdf');
    try {
      const res = await uploadBackupToTelegram(savedConfig, database, format, 'إرسال يدوي');
      const next: TelegramBackupConfig = {
        ...savedConfig,
        lastBackupAt: res.sentAt,
        lastBackupFileId: res.fileId ?? savedConfig.lastBackupFileId ?? null,
        lastBackupFileName: res.fileName,
        lastBackupFormat: format,
        lastBackupStatus: 'success',
        lastBackupError: null,
      };
      saveTelegramBackupConfig(next, scopeKey);
      setSavedConfig(next);
      onNotify(
        'success',
        `تم إرسال النسخة الاحتياطية (${format.toUpperCase()}) إلى تليجرام بنجاح.`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إرسال النسخة إلى تليجرام.';
      const next: TelegramBackupConfig = {
        ...savedConfig,
        lastBackupStatus: 'error',
        lastBackupError: message,
      };
      saveTelegramBackupConfig(next, scopeKey);
      setSavedConfig(next);
      setErrorMsg(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFetchRestore = async () => {
    if (busyAction || !savedConfig) return;
    setErrorMsg(null);
    setPendingRestore(null);
    setBusyAction('restore');
    try {
      const restored = await fetchLatestBackupFromTelegram(savedConfig);
      setPendingRestore(restored);
      onNotify('info', 'تم تحميل آخر نسخة احتياطية من تليجرام بنجاح — اختر طريقة الاستعادة.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استرجاع النسخة من تليجرام.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmRestore = (mode: 'replace' | 'merge') => {
    if (!pendingRestore) return;
    const label =
      mode === 'replace'
        ? 'استبدال كافة البيانات بالنسخة المسترجعة من تليجرام'
        : 'دمج النسخة المسترجعة من تليجرام مع البيانات الحالية';
    runWithOptionalGuard(label, () => {
      onImportDatabase(pendingRestore.database, mode);
      setPendingRestore(null);
      setErrorMsg(null);
    });
  };

  const handleToggleAutoBackup = () => {
    if (!savedConfig) return;
    const next: TelegramBackupConfig = {
      ...savedConfig,
      autoBackupEnabled: !savedConfig.autoBackupEnabled,
    };
    saveTelegramBackupConfig(next, scopeKey);
    setSavedConfig(next);
    onNotify(
      'info',
      next.autoBackupEnabled
        ? 'تم تفعيل النسخ الاحتياطي التلقائي إلى تليجرام.'
        : 'تم إيقاف النسخ الاحتياطي التلقائي إلى تليجرام.',
    );
  };

  const handleIntervalChange = (interval: TelegramBackupInterval) => {
    if (!savedConfig) return;
    const next: TelegramBackupConfig = {
      ...savedConfig,
      autoBackupIntervalMinutes: interval,
    };
    saveTelegramBackupConfig(next, scopeKey);
    setSavedConfig(next);
  };

  const handleDisconnect = () => {
    runWithOptionalGuard('فصل ربط النسخ الاحتياطي عن تليجرام', () => {
      clearTelegramBackupConfig(scopeKey);
      setSavedConfig(null);
      setBotToken('');
      setChatId('');
      setShowSetupForm(true);
      setConfirmDisconnect(false);
      setPendingRestore(null);
      setErrorMsg(null);
      onNotify('info', 'تم فصل حساب التليجرام ومسح مفتاح الربط من هذا الجهاز.');
    });
  };

  return (
    <section className="bg-white dark:bg-navy-900 border border-sky-500/30 dark:border-sky-500/25 rounded-2xl p-6 space-y-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl border bg-sky-500/12 border-sky-500/35 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Send className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              النسخ الاحتياطي عبر تليجرام
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
              أرسل نسخة احتياطية كاملة مباشرة إلى حسابك على تليجرام أو استعدها في أي وقت بضغطة زر.
            </p>
          </div>
        </div>

        <div
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border self-start sm:self-center whitespace-nowrap ${
            savedConfig
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : 'bg-[#faf8f2] dark:bg-navy-950 border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#8ea0b3]'
          }`}
        >
          {savedConfig ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {savedConfig.botUsername ? `مربوط (@${savedConfig.botUsername})` : 'مربوط وجاهز'}
              </span>
            </>
          ) : (
            <span>غير مربوط بعد</span>
          )}
        </div>
      </div>

      {/* Quick Share without Bot */}
      <div className="rounded-xl bg-sky-500/5 dark:bg-sky-950/20 border border-sky-500/20 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8]">
              مشاركة فورية بدون إنشاء بوت
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5">
              أرسل النسخة الاحتياطية مباشرة إلى «الرسائل المحفوظة» في تطبيق تليجرام على هاتفك.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleQuickShare('json')}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-60"
            >
              {busyAction === 'quick_json' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span>مشاركة JSON لتليجرام</span>
            </button>
            <button
              type="button"
              onClick={() => void handleQuickShare('pdf')}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-sky-500/40 bg-white dark:bg-navy-900 hover:bg-sky-500/10 text-sky-700 dark:text-sky-300 transition-colors disabled:opacity-60"
            >
              {busyAction === 'quick_pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileText className="w-3.5 h-3.5" />
              )}
              <span>مشاركة PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* Connected Controls */}
      {savedConfig && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleSendBackup('json')}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-gold-500 hover:bg-gold-400 text-navy-950 transition-colors disabled:opacity-60"
            >
              {busyAction === 'send_json' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CloudUpload className="w-4 h-4" />
              )}
              <span>إرسال نسخة كاملة (JSON) إلى تليجرام</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSendBackup('pdf')}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border border-[#d8d0bd] dark:border-navy-600 bg-[#faf8f2] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8] hover:border-sky-500/50 transition-colors disabled:opacity-60"
            >
              {busyAction === 'send_pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>إرسال PDF</span>
            </button>

            <button
              type="button"
              onClick={() => void handleFetchRestore()}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-60"
            >
              {busyAction === 'restore' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>استعادة آخر نسخة من تليجرام</span>
            </button>
          </div>

          {/* Auto-backup toggle & last sync info */}
          <div className="rounded-xl bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8]">
                  النسخ الاحتياطي التلقائي إلى تليجرام
                </span>
                <select
                  value={savedConfig.autoBackupIntervalMinutes}
                  onChange={(e) =>
                    handleIntervalChange(Number(e.target.value) as TelegramBackupInterval)
                  }
                  disabled={!savedConfig.autoBackupEnabled}
                  aria-label="فترة النسخ الاحتياطي التلقائي"
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-navy-900 border border-[#d8d0bd] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] disabled:opacity-50"
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                {savedConfig.lastBackupAt
                  ? `آخر إرسال: ${formatDateTimeArabic(savedConfig.lastBackupAt)}${
                      savedConfig.lastBackupFormat
                        ? ` (${savedConfig.lastBackupFormat.toUpperCase()})`
                        : ''
                    }`
                  : 'لم يتم إرسال نسخة احتياطية عبر البوت بعد.'}
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <button
                type="button"
                role="switch"
                aria-checked={savedConfig.autoBackupEnabled}
                onClick={handleToggleAutoBackup}
                className={`btn-press px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                  savedConfig.autoBackupEnabled
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-slate-200 dark:bg-navy-800 text-slate-700 dark:text-[#cbd5e1] hover:bg-slate-300 dark:hover:bg-navy-700'
                }`}
              >
                {savedConfig.autoBackupEnabled ? 'مفعّل' : 'متوقف'}
              </button>

              <button
                type="button"
                onClick={() => setShowSetupForm((v) => !v)}
                className="px-3 py-2 rounded-xl text-xs font-semibold border border-[#d8d0bd] dark:border-navy-700 bg-white dark:bg-navy-900 text-navy-900 dark:text-[#dfe6ee] hover:border-sky-500/50 transition-colors"
              >
                {showSetupForm ? 'إخفاء الإعدادات' : 'تعديل الربط'}
              </button>
            </div>
          </div>

          {/* Pending Restore Preview */}
          {pendingRestore && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-3">
              <div>
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  تم تحميل النسخة الاحتياطية من تليجرام بنجاح:
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                  الملف: <span className="font-mono">{pendingRestore.fileName}</span> ·{' '}
                  <strong>{pendingRestore.database.contacts.length}</strong> حساب و{' '}
                  <strong>{pendingRestore.database.transactions.length}</strong> عملية
                  {pendingRestore.sentAt ? ` · ${formatDateTimeArabic(pendingRestore.sentAt)}` : ''}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleConfirmRestore('replace')}
                  className="btn-press px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors"
                >
                  استبدال البيانات بالكامل
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmRestore('merge')}
                  className="btn-press px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  دمج مع البيانات الحالية
                </button>
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  className="btn-press px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#d8d0bd] dark:border-navy-600 bg-white dark:bg-navy-900 text-slate-700 dark:text-[#cbd5e1]"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bot Setup Form */}
      {showSetupForm && (
        <div className="rounded-xl bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700/80 p-4 space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>ربط بوت تليجرام الشخصي (للإرسال التلقائي والاستعادة)</span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] leading-relaxed">
              1) افتح <span className="font-mono font-semibold">@BotFather</span> في تليجرام وأرسل{' '}
              <span className="font-mono font-semibold">/newbot</span> لإنشاء بوت خاص بك، ثم انسخ الرمز (Token).
              <br />
              2) افتح البوت الجديد واضغط <strong>ابدأ / Start</strong>، ثم اضغط{' '}
              <strong>«اكتشاف المعرّف تلقائياً»</strong> أدناه.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor={`tg-token-${scopeKey ?? 'default'}`}
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee] mb-1.5"
              >
                رمز البوت (Bot Token)
              </label>
              <div className="relative">
                <input
                  id={`tg-token-${scopeKey ?? 'default'}`}
                  type={showToken ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="off"
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456789:AAH..."
                  className="w-full px-3.5 pl-10 py-2.5 rounded-xl bg-white dark:bg-navy-900 border border-[#d8d0bd] dark:border-navy-700 text-xs font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'إخفاء رمز البوت' : 'إظهار رمز البوت'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-900 dark:hover:text-[#f4f1e8]"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor={`tg-chat-${scopeKey ?? 'default'}`}
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee] mb-1.5"
              >
                معرّف المحادثة (Chat ID)
              </label>
              <div className="flex gap-2">
                <input
                  id={`tg-chat-${scopeKey ?? 'default'}`}
                  type="text"
                  dir="ltr"
                  autoComplete="off"
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="مثال: 123456789"
                  className="min-w-0 flex-1 px-3.5 py-2.5 rounded-xl bg-white dark:bg-navy-900 border border-[#d8d0bd] dark:border-navy-700 text-xs font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => void handleDiscoverChats()}
                  disabled={busyAction !== null}
                  className="btn-press inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-bold text-sky-700 dark:text-sky-300 whitespace-nowrap disabled:opacity-60"
                >
                  {busyAction === 'discover' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>اكتشاف</span>
                </button>
              </div>
            </div>
          </div>

          {discoveredChats.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-600 dark:text-[#a8b6c5]">
                اختر المحادثة المطلوبة:
              </p>
              <div className="flex flex-wrap gap-2">
                {discoveredChats.map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => setChatId(chat.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      chatId.trim() === chat.id
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-white dark:bg-navy-900 border-[#d8d0bd] dark:border-navy-700 text-navy-900 dark:text-[#dfe6ee] hover:border-sky-500/50'
                    }`}
                  >
                    {chat.title} ({CHAT_TYPE_LABELS[chat.type]})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleConnectAndSave()}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-60"
            >
              {busyAction === 'connect' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{savedConfig ? 'تحديث واختبار الربط' : 'اختبار وحفظ الربط'}</span>
            </button>

            {savedConfig && !confirmDisconnect && (
              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>فصل حساب التليجرام</span>
              </button>
            )}

            {savedConfig && confirmDisconnect && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                >
                  تأكيد الفصل
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#d8d0bd] dark:border-navy-600 bg-white dark:bg-navy-900 text-xs font-semibold text-slate-600 dark:text-[#cbd5e1]"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#8ea0b3]">
        <p className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            يُحفظ رمز البوت محلياً على جهازك فقط، ولا يُرفع إلى أي خادم وسيط أو داخل ملفات النسخ الاحتياطية.
          </span>
        </p>
        {isProtected && savedConfig && (
          <p className="flex items-center gap-1.5 shrink-0">
            <Lock className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
            <span>الاستعادة وفصل الربط محميان بقفل الأمان.</span>
          </p>
        )}
      </div>
    </section>
  );
}
