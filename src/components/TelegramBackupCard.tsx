import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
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
  encodeTelegramPairingCode,
  fetchLatestBackupFromTelegram,
  isValidTelegramBotToken,
  isValidTelegramChatId,
  loadTelegramBackupConfig,
  openTelegramAppDirect,
  parseTelegramPairingCode,
  saveTelegramBackupConfig,
  sendTelegramTestMessage,
  shareBackupToTelegramQuick,
  subscribeToTelegramConfigChanges,
  suggestTelegramBotIdentity,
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

const SOURCE_LABELS: Record<TelegramRestoreResult['source'], string> = {
  pinned: 'النسخة المثبتة (سحابة تليجرام)',
  updates: 'أحدث رسالة مرسلة',
  saved_id: 'آخر ملف محفوظ',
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
  const [showCreateGuide, setShowCreateGuide] = useState(false);
  const [pendingBotUsername, setPendingBotUsername] = useState<string | null>(null);
  const [pollingChat, setPollingChat] = useState(false);
  const pollCancelRef = useRef(false);

  const [pairingInputOpen, setPairingInputOpen] = useState(false);
  const [pairingInput, setPairingInput] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [discoveredChats, setDiscoveredChats] = useState<TelegramDiscoveredChat[]>([]);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const [busyAction, setBusyAction] = useState<
    | null
    | 'discover'
    | 'connect'
    | 'send_json'
    | 'send_pdf'
    | 'restore'
    | 'quick_json'
    | 'quick_pdf'
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<TelegramRestoreResult | null>(null);

  const suggestedBot = useMemo(
    () => suggestTelegramBotIdentity(database.settings.businessName, scopeKey),
    [database.settings.businessName, scopeKey],
  );

  useEffect(() => {
    const syncLocal = () => {
      const loaded = loadTelegramBackupConfig(scopeKey);
      setSavedConfig(loaded);
      if (loaded) {
        setBotToken(loaded.botToken);
        setChatId(loaded.chatId);
      }
    };
    const loaded = loadTelegramBackupConfig(scopeKey);
    setSavedConfig(loaded);
    setBotToken(loaded?.botToken ?? '');
    setChatId(loaded?.chatId ?? '');
    setShowSetupForm(!loaded);
    setShowCreateGuide(false);
    setPendingBotUsername(null);
    setDiscoveredChats([]);
    setConfirmDisconnect(false);
    setErrorMsg(null);
    setPendingRestore(null);
    pollCancelRef.current = true;
    setPollingChat(false);

    return subscribeToTelegramConfigChanges(syncLocal, scopeKey);
  }, [scopeKey]);

  useEffect(() => {
    return () => {
      pollCancelRef.current = true;
    };
  }, []);

  const runWithOptionalGuard = (description: string, action: () => void) => {
    if (withGuardIfProtected) {
      withGuardIfProtected(description, action);
    } else {
      action();
    }
  };

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      onNotify('success', `تم نسخ ${label}.`);
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      onNotify('error', `تعذر نسخ ${label}. يمكنك نسخه يدوياً.`);
    }
  };

  const handleOpenCreateBot = () => {
    setShowSetupForm(true);
    setShowCreateGuide(true);
    setErrorMsg(null);
    openTelegramAppDirect('BotFather', 'newbot');
    onNotify(
      'info',
      'جارٍ فتح تطبيق تليجرام مباشرة على @BotFather — أرسل /newbot ثم الصق رمز البوت (Token) هنا.',
    );
  };

  const finishCloudConnect = async (
    cleanToken: string,
    cleanChatId: string,
    botUsername?: string,
  ) => {
    await sendTelegramTestMessage(cleanToken, cleanChatId, database.settings.businessName);
    const firstUpload = await uploadBackupToTelegram(
      { botToken: cleanToken, chatId: cleanChatId },
      database,
      'json',
      'المزامنة السحابية الأولى',
      { pinAsLatest: true, silent: true },
    );

    const next: TelegramBackupConfig = {
      botToken: cleanToken,
      chatId: cleanChatId,
      botUsername: botUsername || undefined,
      cloudSyncEnabled: true,
      autoRestoreOnStart: true,
      autoBackupEnabled: true,
      autoBackupIntervalMinutes: savedConfig?.autoBackupIntervalMinutes ?? 60,
      lastBackupAt: firstUpload.sentAt,
      lastBackupFileId: firstUpload.fileId,
      lastBackupFileName: firstUpload.fileName,
      lastBackupFormat: 'json',
      lastBackupStatus: 'success',
      lastBackupError: null,
      lastSyncedChecksum: firstUpload.checksum,
      lastPinnedMessageId: firstUpload.pinned ? firstUpload.messageId : null,
      syncCount: (savedConfig?.syncCount ?? 0) + 1,
    };
    saveTelegramBackupConfig(next, scopeKey);
    setSavedConfig(next);
    setShowSetupForm(false);
    setShowCreateGuide(false);
    setPendingBotUsername(null);
    setDiscoveredChats([]);
    setPollingChat(false);
    pollCancelRef.current = true;
    onNotify(
      'success',
      botUsername
        ? `تم إنشاء الربط وتفعيل المزامنة السحابية التلقائية عبر @${botUsername}.`
        : 'تم تفعيل المزامنة السحابية على التليجرام ورفع أول نسخة بنجاح.',
    );
  };

  const startAutoPollForStart = async (cleanToken: string, username: string) => {
    pollCancelRef.current = false;
    setPollingChat(true);
    setPendingBotUsername(username);
    const deadline = Date.now() + 45000;
    try {
      while (!pollCancelRef.current && Date.now() < deadline) {
        await new Promise((r) => window.setTimeout(r, 2500));
        if (pollCancelRef.current) return;
        try {
          const chats = await discoverTelegramChats(cleanToken);
          if (chats.length > 0 && !pollCancelRef.current) {
            setChatId(chats[0].id);
            setDiscoveredChats(chats);
            await finishCloudConnect(cleanToken, chats[0].id, username);
            return;
          }
        } catch {
          // continue polling until deadline
        }
      }
      if (!pollCancelRef.current) {
        setErrorMsg(
          'لم يصل الضغط على «ابدأ / Start» بعد. اضغط على رابط البوت أعلاه ثم اضغط «تحقق وتفعيل المزامنة» مرة أخرى.',
        );
      }
    } finally {
      setPollingChat(false);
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
          'تم تنزيل ملف النسخة الاحتياطية — يمكنك إرساله مباشرة إلى «الرسائل المحفوظة» في تليجرام.',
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
      const botInfo = await verifyTelegramBot(cleanToken);
      if (botInfo.username) setPendingBotUsername(botInfo.username);
      const chats = await discoverTelegramChats(cleanToken);
      setDiscoveredChats(chats);
      if (chats.length === 0) {
        setErrorMsg(
          'لم تظهر أي محادثة بعد. افتح البوت الجديد واضغط «ابدأ / Start» ثم أعد المحاولة.',
        );
      } else {
        setChatId(chats[0].id);
        onNotify('success', `تم العثور على ${chats.length} محادثة جاهزة للربط.`);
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

    setErrorMsg(null);
    setBusyAction('connect');
    try {
      const botInfo = await verifyTelegramBot(cleanToken);
      let targetChatId = cleanChatId;

      if (!targetChatId) {
        const chats = await discoverTelegramChats(cleanToken);
        setDiscoveredChats(chats);
        if (chats.length > 0) {
          targetChatId = chats[0].id;
          setChatId(targetChatId);
        } else {
          setPendingBotUsername(botInfo.username || null);
          setBusyAction(null);
          if (botInfo.username) {
            onNotify(
              'info',
              `تم التحقق من البوت @${botInfo.username}. افتحه في تليجرام واضغط «ابدأ / Start» وسيتصل تلقائياً!`,
            );
            void startAutoPollForStart(cleanToken, botInfo.username);
          } else {
            setErrorMsg('افتح البوت في تليجرام واضغط «ابدأ / Start» أو أدخل Chat ID يدوياً.');
          }
          return;
        }
      }

      if (!isValidTelegramChatId(targetChatId)) {
        setErrorMsg('معرّف المحادثة (Chat ID) غير صحيح. استخدم زر الاكتشاف التلقائي.');
        return;
      }

      await finishCloudConnect(cleanToken, targetChatId, botInfo.username);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر ربط حساب التليجرام حالياً.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyPairingCode = () => {
    const parsed = parseTelegramPairingCode(pairingInput);
    if (!parsed) {
      setErrorMsg('كود الربط غير صالح. تأكد من نسخه كاملاً من الجهاز الآخر.');
      return;
    }
    setBotToken(parsed.botToken);
    setChatId(parsed.chatId);
    setPairingInput('');
    setPairingInputOpen(false);
    setErrorMsg(null);
    onNotify('success', 'تمت تعبئة بيانات الربط — اضغط «تحقق وتفعيل المزامنة» للاستعادة والمزامنة.');
  };

  const handleCopyPairingCode = () => {
    if (!savedConfig) return;
    runWithOptionalGuard('نسخ كود ربط سحابة تليجرام لجهاز آخر', () => {
      void copyText('pairing', encodeTelegramPairingCode(savedConfig), 'كود الربط للجهاز الآخر');
    });
  };

  const handleSendBackup = async (format: 'json' | 'pdf') => {
    if (busyAction || !savedConfig) return;
    setErrorMsg(null);
    setBusyAction(format === 'json' ? 'send_json' : 'send_pdf');
    try {
      const res = await uploadBackupToTelegram(
        savedConfig,
        database,
        format,
        format === 'json' ? 'مزامنة سحابية يدوية' : 'تصدير PDF',
        { pinAsLatest: format === 'json' },
      );
      const next: TelegramBackupConfig = {
        ...savedConfig,
        lastBackupAt: res.sentAt,
        lastBackupFileId: res.fileId ?? savedConfig.lastBackupFileId ?? null,
        lastBackupFileName: res.fileName,
        lastBackupFormat: format,
        lastBackupStatus: 'success',
        lastBackupError: null,
        lastSyncedChecksum: format === 'json' ? res.checksum : savedConfig.lastSyncedChecksum ?? null,
        lastPinnedMessageId: res.pinned ? res.messageId : savedConfig.lastPinnedMessageId ?? null,
        syncCount: (savedConfig.syncCount ?? 0) + (format === 'json' ? 1 : 0),
      };
      saveTelegramBackupConfig(next, scopeKey);
      setSavedConfig(next);
      onNotify(
        'success',
        format === 'json'
          ? res.pinned
            ? 'تمت المزامنة السحابية وتثبيت أحدث نسخة داخل تليجرام بنجاح.'
            : 'تمت المزامنة السحابية وإرسال النسخة الكاملة إلى تليجرام بنجاح.'
          : 'تم إرسال نسخة PDF إلى تليجرام بنجاح.',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر المزامنة مع تليجرام.';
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
      onNotify('info', 'تم جلب أحدث نسخة من سحابة تليجرام — اختر طريقة الاستعادة.');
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
        ? 'استبدال كافة البيانات بالنسخة المسترجعة من سحابة تليجرام'
        : 'دمج النسخة المسترجعة من سحابة تليجرام مع البيانات الحالية';
    runWithOptionalGuard(label, () => {
      onImportDatabase(pendingRestore.database, mode);
      if (savedConfig && mode === 'replace') {
        saveTelegramBackupConfig(
          {
            ...savedConfig,
            lastSyncedChecksum: pendingRestore.checksum,
            lastBackupStatus: 'success',
            lastBackupError: null,
          },
          scopeKey,
        );
      }
      setPendingRestore(null);
      setErrorMsg(null);
    });
  };

  const updateSavedFlag = (patch: Partial<TelegramBackupConfig>, message?: string) => {
    if (!savedConfig) return;
    const next: TelegramBackupConfig = { ...savedConfig, ...patch };
    saveTelegramBackupConfig(next, scopeKey);
    setSavedConfig(next);
    if (message) onNotify('info', message);
  };

  const handleDisconnect = () => {
    runWithOptionalGuard('فصل ربط المزامنة السحابية عن تليجرام', () => {
      pollCancelRef.current = true;
      setPollingChat(false);
      clearTelegramBackupConfig(scopeKey);
      setSavedConfig(null);
      setBotToken('');
      setChatId('');
      setShowSetupForm(true);
      setPendingBotUsername(null);
      setConfirmDisconnect(false);
      setPendingRestore(null);
      setErrorMsg(null);
      onNotify('info', 'تم فصل حساب التليجرام ومسح مفتاح الربط من هذا الجهاز.');
    });
  };

  return (
    <section className="bg-white dark:bg-navy-900 border border-sky-500/35 dark:border-sky-500/30 rounded-2xl p-6 space-y-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl border bg-sky-500/12 border-sky-500/35 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
              المزامنة السحابية عبر تليجرام
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5 leading-relaxed">
              أنشئ بوت تليجرام خاصاً بحسابك لتخزين ومزامنة بياناتك سحابياً واستعادتها تلقائياً أو عند الحاجة.
            </p>
          </div>
        </div>

        <div
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border self-start sm:self-center whitespace-nowrap ${
            savedConfig?.cloudSyncEnabled
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : savedConfig
                ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
                : 'bg-[#faf8f2] dark:bg-navy-950 border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#8ea0b3]'
          }`}
        >
          {savedConfig ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {savedConfig.cloudSyncEnabled
                  ? savedConfig.botUsername
                    ? `متزامن (@${savedConfig.botUsername})`
                    : 'سحابة تليجرام نشطة'
                  : 'مربوط (مزامنة يدوية)'}
              </span>
            </>
          ) : (
            <span>غير مربوط بعد</span>
          )}
        </div>
      </div>

      {/* Primary CTA: Create Bot Inside Telegram */}
      {!savedConfig && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/8 dark:bg-sky-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-navy-900 dark:text-[#f4f1e8] flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>أنشئ بوت تليجرام خاصاً بحسابك</span>
            </p>
            <p className="text-xs text-slate-600 dark:text-[#a8b6c5] leading-relaxed">
              يتم إنشاء البوت رسمياً داخل تليجرام عبر <span className="font-mono font-semibold">@BotFather</span> ليبقى ملكك وحدك، ثم يُربط تلقائياً بالمزامنة السحابية.
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenCreateBot}
            className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <Bot className="w-4 h-4" />
            <span>إنشاء بوت داخل تليجرام</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Connected Cloud Sync Dashboard */}
      {savedConfig && (
        <div className="space-y-4">
          {/* Cloud Sync Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700/80 p-3.5 text-xs">
            <div>
              <p className="text-slate-500 dark:text-[#8ea0b3]">آخر مزامنة سحابية</p>
              <p className="font-bold text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                {savedConfig.lastBackupAt ? formatDateTimeArabic(savedConfig.lastBackupAt) : 'لم تبدأ بعد'}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#8ea0b3]">عدد المزامنات</p>
              <p className="font-bold font-mono tabular-nums text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                {savedConfig.syncCount ?? 0}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#8ea0b3]">بصمة السحابة</p>
              <p className="font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5">
                {savedConfig.lastSyncedChecksum ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#8ea0b3]">نقطة التثبيت</p>
              <p className="font-bold text-sky-700 dark:text-sky-300 mt-0.5">
                {savedConfig.lastPinnedMessageId ? 'مثبتة داخل البوت' : 'جاهزة للتثبيت'}
              </p>
            </div>
          </div>

          {/* Primary Sync & Restore Actions */}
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
              <span>مزامنة سحابية الآن</span>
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
                <CloudDownload className="w-4 h-4" />
              )}
              <span>استعادة من سحابة تليجرام</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSendBackup('pdf')}
              disabled={busyAction !== null}
              className="btn-press inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-[#d8d0bd] dark:border-navy-600 bg-[#faf8f2] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8] hover:border-sky-500/50 transition-colors disabled:opacity-60"
            >
              {busyAction === 'send_pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>إرسال PDF</span>
            </button>

            {savedConfig.botUsername && (
              <button
                type="button"
                onClick={() => openTelegramAppDirect(savedConfig.botUsername!)}
                className="btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-sky-500/35 bg-white dark:bg-navy-900 hover:bg-sky-500/10 text-sky-700 dark:text-sky-300 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>فتح البوت في تليجرام</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyPairingCode}
              className="btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 transition-colors"
            >
              {copiedField === 'pairing' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>نسخ كود الربط لجهاز آخر</span>
            </button>
          </div>

          {/* Toggles: Real-time Cloud Sync & Auto-Restore on Startup */}
          <div className="divide-y divide-[#ece7da] dark:divide-navy-800 rounded-xl bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700/80 overflow-hidden">
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>مزامنة سحابية تلقائية عند كل تعديل</span>
                </p>
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                  يرفع ويثبت أحدث نسخة تلقائياً على تليجرام بعد أي إضافة أو تعديل أو حذف (خلال ثوانٍ).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={savedConfig.cloudSyncEnabled}
                onClick={() =>
                  updateSavedFlag(
                    { cloudSyncEnabled: !savedConfig.cloudSyncEnabled },
                    !savedConfig.cloudSyncEnabled
                      ? 'تم تفعيل المزامنة السحابية التلقائية على التليجرام.'
                      : 'تم إيقاف المزامنة السحابية التلقائية.',
                  )
                }
                className={`btn-press px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                  savedConfig.cloudSyncEnabled
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-slate-200 dark:bg-navy-800 text-slate-700 dark:text-[#cbd5e1]'
                }`}
              >
                {savedConfig.cloudSyncEnabled ? 'مفعّل' : 'متوقف'}
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8]">
                  استعادة تلقائية عند فتح التطبيق
                </p>
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                  يفحص النسخة المثبتة على تليجرام عند التشغيل ويستعيدها تلقائياً إذا كان الجهاز فارغاً أو توجد نسخة أحدث.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={savedConfig.autoRestoreOnStart}
                onClick={() =>
                  updateSavedFlag(
                    { autoRestoreOnStart: !savedConfig.autoRestoreOnStart },
                    !savedConfig.autoRestoreOnStart
                      ? 'تم تفعيل الاستعادة التلقائية من تليجرام عند فتح التطبيق.'
                      : 'تم إيقاف الاستعادة التلقائية.',
                  )
                }
                className={`btn-press px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                  savedConfig.autoRestoreOnStart
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-slate-200 dark:bg-navy-800 text-slate-700 dark:text-[#cbd5e1]'
                }`}
              >
                {savedConfig.autoRestoreOnStart ? 'مفعّل' : 'متوقف'}
              </button>
            </div>

            <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8]">
                  نسخ احتياطي دوري إضافي:
                </span>
                <select
                  value={savedConfig.autoBackupIntervalMinutes}
                  onChange={(e) =>
                    updateSavedFlag({
                      autoBackupIntervalMinutes: Number(e.target.value) as TelegramBackupInterval,
                    })
                  }
                  disabled={!savedConfig.autoBackupEnabled}
                  aria-label="فترة النسخ الاحتياطي الدوري"
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-navy-900 border border-[#d8d0bd] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] disabled:opacity-50"
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={savedConfig.autoBackupEnabled}
                  onClick={() =>
                    updateSavedFlag({ autoBackupEnabled: !savedConfig.autoBackupEnabled })
                  }
                  className={`btn-press px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    savedConfig.autoBackupEnabled
                      ? 'bg-sky-600 hover:bg-sky-500 text-white'
                      : 'bg-slate-200 dark:bg-navy-800 text-slate-700 dark:text-[#cbd5e1]'
                  }`}
                >
                  {savedConfig.autoBackupEnabled ? 'مفعّل' : 'متوقف'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSetupForm((v) => !v)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-[#d8d0bd] dark:border-navy-700 bg-white dark:bg-navy-900 text-navy-900 dark:text-[#dfe6ee] hover:border-sky-500/50 transition-colors"
                >
                  {showSetupForm ? 'إخفاء الإعدادات' : 'إدارة البوت'}
                </button>
              </div>
            </div>
          </div>

          {/* Pending Restore Preview */}
          {pendingRestore && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-3">
              <div>
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  تم جلب النسخة السحابية من ({SOURCE_LABELS[pendingRestore.source]}):
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                  <strong>{pendingRestore.database.contacts.length}</strong> حساب و{' '}
                  <strong>{pendingRestore.database.transactions.length}</strong> عملية · بصمة:{' '}
                  <span className="font-mono font-bold">{pendingRestore.checksum}</span>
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

      {/* Guided Bot Creation & Pairing Form */}
      {showSetupForm && (
        <div className="rounded-xl bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700/80 p-4 space-y-4">
          {/* Guided suggested bot identity */}
          {showCreateGuide && (
            <div className="rounded-xl bg-white dark:bg-navy-900 border border-sky-500/30 p-3.5 space-y-3">
              <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8]">
                بيانات جاهزة للنسخ داخل @BotFather (بعد إرسال <span className="font-mono">/newbot</span>):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-500 dark:text-[#8ea0b3]">اسم البوت المقترح</p>
                    <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] truncate">
                      {suggestedBot.displayName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText('botName', suggestedBot.displayName, 'اسم البوت')}
                    className="p-1.5 rounded-lg border border-[#d8d0bd] dark:border-navy-700 bg-white dark:bg-navy-900 text-sky-600 dark:text-sky-400 shrink-0"
                    aria-label="نسخ اسم البوت"
                  >
                    {copiedField === 'botName' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#faf8f2] dark:bg-navy-950 border border-[#e4decf] dark:border-navy-700 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-500 dark:text-[#8ea0b3]">معرّف البوت المقترح</p>
                    <p className="text-xs font-mono font-bold text-navy-900 dark:text-[#f4f1e8] truncate" dir="ltr">
                      {suggestedBot.username}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText('botUser', suggestedBot.username, 'معرّف البوت')}
                    className="p-1.5 rounded-lg border border-[#d8d0bd] dark:border-navy-700 bg-white dark:bg-navy-900 text-sky-600 dark:text-sky-400 shrink-0"
                    aria-label="نسخ معرّف البوت"
                  >
                    {copiedField === 'botUser' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
                بعدها انسخ <strong>رمز البوت (HTTP API Token)</strong> الذي يرسله لك <span className="font-mono">@BotFather</span> والصقه في الحقل أدناه ثم اضغط «تحقق وتفعيل المزامنة».
              </p>
            </div>
          )}

          {/* Auto-poll waiting banner */}
          {pendingBotUsername && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {pollingChat ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
                ) : (
                  <Bot className="w-4 h-4 text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
                )}
                <div className="text-xs text-navy-900 dark:text-[#f4f1e8]">
                  <p className="font-bold">
                    {pollingChat
                      ? `بانتظار ضغطك على «ابدأ / Start» في البوت @${pendingBotUsername}...`
                      : `افتح البوت @${pendingBotUsername} واضغط «ابدأ / Start»`}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-[#a8b6c5] mt-0.5">
                    فور الضغط سيتعرف التطبيق على حسابك ويفعّل المزامنة السحابية ويرفع أول نسخة تلقائياً.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openTelegramAppDirect(pendingBotUsername, 'sync')}
                className="btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>فتح البوت في تليجرام</span>
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-navy-900 dark:text-[#f4f1e8] flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>إعدادات بوت تليجرام الخاص بالحساب</span>
            </p>
            <button
              type="button"
              onClick={() => setPairingInputOpen((v) => !v)}
              className="text-[11px] font-bold text-sky-700 dark:text-sky-400 hover:underline"
            >
              {pairingInputOpen ? 'إخفاء كود الربط' : 'لديك كود ربط من جهاز آخر؟'}
            </button>
          </div>

          {pairingInputOpen && (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                dir="ltr"
                autoComplete="off"
                value={pairingInput}
                onChange={(e) => setPairingInput(e.target.value)}
                placeholder="TGPAIR:123456:AAH...|123456789"
                className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-[#d8d0bd] dark:border-navy-700 text-xs font-mono text-navy-900 dark:text-[#f4f1e8]"
              />
              <button
                type="button"
                onClick={handleApplyPairingCode}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold whitespace-nowrap"
              >
                تطبيق الكود
              </button>
            </div>
          )}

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
                معرّف المحادثة (تلقائي أو يدوي)
              </label>
              <div className="flex gap-2">
                <input
                  id={`tg-chat-${scopeKey ?? 'default'}`}
                  type="text"
                  dir="ltr"
                  autoComplete="off"
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="يُكتشف تلقائياً عند الضغط على Start"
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
            <div className="flex flex-wrap gap-2">
              {discoveredChats.map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => setChatId(chat.id)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    chatId.trim() === chat.id
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-white dark:bg-navy-900 border-[#d8d0bd] dark:border-navy-700 text-navy-900 dark:text-[#dfe6ee]'
                  }`}
                >
                  {chat.title} ({CHAT_TYPE_LABELS[chat.type]})
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleConnectAndSave()}
              disabled={busyAction !== null || pollingChat}
              className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-60"
            >
              {busyAction === 'connect' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{savedConfig ? 'تحديث واختبار المزامنة' : 'تحقق وتفعيل المزامنة السحابية'}</span>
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

      {/* Quick Share without Bot */}
      <div className="rounded-xl bg-[#faf8f2] dark:bg-navy-950/70 border border-[#e4decf] dark:border-navy-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-[11px] font-semibold text-slate-600 dark:text-[#a8b6c5]">
          أو شارك نسخة فورية إلى «الرسائل المحفوظة» بدون بوت:
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleQuickShare('json')}
            disabled={busyAction !== null}
            className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/35 bg-white dark:bg-navy-900 hover:bg-sky-500/10 text-[11px] font-bold text-sky-700 dark:text-sky-300 disabled:opacity-60"
          >
            {busyAction === 'quick_json' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Share2 className="w-3 h-3" />
            )}
            <span>مشاركة JSON</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuickShare('pdf')}
            disabled={busyAction !== null}
            className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/35 bg-white dark:bg-navy-900 hover:bg-sky-500/10 text-[11px] font-bold text-sky-700 dark:text-sky-300 disabled:opacity-60"
          >
            {busyAction === 'quick_pdf' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <FileText className="w-3 h-3" />
            )}
            <span>مشاركة PDF</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#8ea0b3]">
        <p className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            البوت ملك حسابك الشخصي؛ يبقى رمز البوت على جهازك فقط ولا يُرفع لأي خادم وسيط أو داخل ملفات النسخ الاحتياطية.
          </span>
        </p>
        {isProtected && savedConfig && (
          <p className="flex items-center gap-1.5 shrink-0">
            <Lock className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
            <span>الاستعادة ونسخ كود الربط محميان بقفل الأمان.</span>
          </p>
        )}
      </div>
    </section>
  );
}
