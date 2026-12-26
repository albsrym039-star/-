import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bell,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  PauseCircle,
  Phone,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import {
  activateMerchantAccount,
  addWhatsAppChannel,
  buildActivationWhatsAppMessage,
  buildMerchantWhatsAppMessage,
  deleteMerchantAccount,
  deleteWhatsAppChannel,
  hasDeveloperAuth,
  mergeCloudMerchantsIntoAuthState,
  regenerateMerchantCode,
  toggleMerchantAccountActive,
  toggleWhatsAppChannel,
  unlockDeveloperSessionByPassword,
  updateApkDownloadUrl,
  updateMerchantCloudMeta,
  type AppAuthState,
  type DeveloperSecretPayload,
  type MerchantAccount,
  type WhatsAppChannelKind,
} from '../lib/appAuth';
import {
  getCurrentDeveloperUser,
  provisionMerchantAuthAccount,
  refreshDeveloperEmailVerification,
  sendDeveloperEmailVerification,
  subscribeToFirebaseAuth,
} from '../lib/firebase';
import {
  deleteMerchantFromFirestore,
  formatCloudErrorMessage,
  listMerchantsFromFirestore,
  loadCachedGlobalAppConfig,
  loadGlobalAppConfig,
  provisionMerchantInFirestore,
  publishGlobalAppConfig,
  sendMerchantCommand,
  setMerchantActiveInFirestore,
  updateMerchantCodeInFirestore,
  type AnnouncementLevel,
  type MerchantCommandType,
} from '../lib/merchantCloudDb';
import { buildDraftKey, clearDraft, loadDraft, saveDraft } from '../lib/autoSaveDraft';
import { ConfirmModal } from './ConfirmModal';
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
  // Draft keys for developer inputs (NEVER persist plaintext passwords!)
  const merchantDraftKey = buildDraftKey('dev_merchant_form', 'developer');
  const channelDraftKey = buildDraftKey('dev_channel_form', 'developer');
  const globalDraftKey = buildDraftKey('dev_global_broadcast', 'developer');
  const notifyDraftKey = buildDraftKey('dev_notify_drafts', 'developer');
  const apkDraftKey = buildDraftKey('dev_apk_url', 'developer');

  const initialMerchantDraft = useMemo(
    () => loadDraft<{ name: string; phone: string }>(merchantDraftKey),
    [merchantDraftKey],
  );
  const initialChannelDraft = useMemo(
    () =>
      loadDraft<{
        label: string;
        kind: WhatsAppChannelKind;
        senderPhone: string;
        packageName: string;
      }>(channelDraftKey),
    [channelDraftKey],
  );
  const initialGlobalDraft = useMemo(
    () =>
      loadDraft<{
        appVersionLabel: string;
        supportWhatsApp: string;
        announcementActive: boolean;
        announcementLevel: AnnouncementLevel;
        announcementText: string;
        maintenanceMode: boolean;
        maintenanceMessage: string;
      }>(globalDraftKey),
    [globalDraftKey],
  );
  const initialApkDraft = useMemo(
    () => loadDraft<{ url: string }>(apkDraftKey),
    [apkDraftKey],
  );
  const initialNotifyDrafts = useMemo(
    () => loadDraft<Record<string, string>>(notifyDraftKey),
    [notifyDraftKey],
  );

  // Merchant activation form state
  const [merchantName, setMerchantName] = useState(initialMerchantDraft?.name ?? '');
  const [merchantPhone, setMerchantPhone] = useState(initialMerchantDraft?.phone ?? '');
  const [merchantPassword, setMerchantPassword] = useState('');
  const [showMerchantPassword, setShowMerchantPassword] = useState(false);
  const [merchantError, setMerchantError] = useState<string | null>(null);
  const [merchantCloudNotice, setMerchantCloudNotice] = useState<string | null>(null);
  const [isProvisioningMerchant, setIsProvisioningMerchant] = useState(false);
  const [isRefreshingCloud, setIsRefreshingCloud] = useState(false);
  const [syncingMerchantId, setSyncingMerchantId] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const [isSendingVerification, setIsSendingVerification] = useState(false);
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [devAuthSnapshot, setDevAuthSnapshot] = useState(() => {
    const current = getCurrentDeveloperUser();
    return {
      signedIn: Boolean(current),
      email: current?.email ?? '',
      emailVerified: Boolean(current?.emailVerified),
    };
  });
  const [lastActivatedMerchant, setLastActivatedMerchant] = useState<MerchantAccount | null>(null);
  const [merchantSearch, setMerchantSearch] = useState('');
  const [revealedMerchantIds, setRevealedMerchantIds] = useState<Record<string, boolean>>({});
  const [merchantDeleteTarget, setMerchantDeleteTarget] = useState<MerchantAccount | null>(null);
  const [merchantPauseTarget, setMerchantPauseTarget] = useState<MerchantAccount | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isDevEmailUnverified = devAuthSnapshot.signedIn && !devAuthSnapshot.emailVerified;
  const lastFocusCheckRef = useRef(0);
  const authStateRef = useRef(authState);
  authStateRef.current = authState;

  // Developer WhatsApp / WhatsApp Business channels state
  const [showAddChannelForm, setShowAddChannelForm] = useState(false);
  const [channelLabel, setChannelLabel] = useState(initialChannelDraft?.label ?? '');
  const [channelKind, setChannelKind] = useState<WhatsAppChannelKind>(
    initialChannelDraft?.kind ?? 'whatsapp_business',
  );
  const [channelSenderPhone, setChannelSenderPhone] = useState(
    initialChannelDraft?.senderPhone ?? '',
  );
  const [channelPackage, setChannelPackage] = useState(initialChannelDraft?.packageName ?? '');
  const [channelError, setChannelError] = useState<string | null>(null);

  // Direct APK download link state (shown on LoginView)
  const [apkUrlInput, setApkUrlInput] = useState(
    initialApkDraft?.url ?? authState.apkDownloadUrl ?? '',
  );
  const [apkUrlError, setApkUrlError] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [devUnlockPwd, setDevUnlockPwd] = useState('');
  const [devUnlockError, setDevUnlockError] = useState<string | null>(null);
  const [isUnlockingDev, setIsUnlockingDev] = useState(false);

  // Global live developer broadcast & app control state
  const cachedGlobal = useMemo(() => loadCachedGlobalAppConfig(), []);
  const [appVersionInput, setAppVersionInput] = useState(
    initialGlobalDraft?.appVersionLabel ?? cachedGlobal.appVersionLabel,
  );
  const [supportWhatsAppInput, setSupportWhatsAppInput] = useState(
    initialGlobalDraft?.supportWhatsApp ?? cachedGlobal.supportWhatsApp,
  );
  const [announcementActive, setAnnouncementActive] = useState(
    initialGlobalDraft?.announcementActive ?? cachedGlobal.announcementActive,
  );
  const [announcementLevel, setAnnouncementLevel] = useState<AnnouncementLevel>(
    initialGlobalDraft?.announcementLevel ?? cachedGlobal.announcementLevel,
  );
  const [announcementText, setAnnouncementText] = useState(
    initialGlobalDraft?.announcementText ?? cachedGlobal.announcementText,
  );
  const [maintenanceMode, setMaintenanceMode] = useState(
    initialGlobalDraft?.maintenanceMode ?? cachedGlobal.maintenanceMode,
  );
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    initialGlobalDraft?.maintenanceMessage ?? cachedGlobal.maintenanceMessage,
  );
  const [publishedRevision, setPublishedRevision] = useState(cachedGlobal.configRevision);
  const [isPublishingGlobal, setIsPublishingGlobal] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);

  // Per-merchant remote command state
  const [commandBusyKey, setCommandBusyKey] = useState<string | null>(null);
  const [notifyDraftByMerchant, setNotifyDraftByMerchant] = useState<Record<string, string>>(
    initialNotifyDrafts ?? {},
  );
  const [openNotifyMerchantId, setOpenNotifyMerchantId] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const user = getCurrentDeveloperUser();
    if (!user) return;
    void loadGlobalAppConfig()
      .then((remote) => {
        if (!remote) return;
        setPublishedRevision(remote.configRevision);
        // Do not overwrite unsaved local developer broadcast drafts.
        if (!loadDraft(globalDraftKey)) {
          setAppVersionInput(remote.appVersionLabel);
          setSupportWhatsAppInput(remote.supportWhatsApp);
          setAnnouncementActive(remote.announcementActive);
          setAnnouncementLevel(remote.announcementLevel);
          setAnnouncementText(remote.announcementText);
          setMaintenanceMode(remote.maintenanceMode);
          setMaintenanceMessage(remote.maintenanceMessage);
        }
        if (remote.apkDownloadUrl && !loadDraft(apkDraftKey)) {
          setApkUrlInput(remote.apkDownloadUrl);
        }
      })
      .catch(() => {
        // Use cached defaults if offline or not yet published
      });
  }, [globalDraftKey, apkDraftKey]);

  // Auto-save developer drafts locally (debounced, never saving passwords).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!merchantName.trim() && !merchantPhone.trim()) {
        clearDraft(merchantDraftKey);
      } else {
        saveDraft(merchantDraftKey, { name: merchantName, phone: merchantPhone });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [merchantName, merchantPhone, merchantDraftKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!channelLabel.trim() && !channelSenderPhone.trim() && !channelPackage.trim()) {
        clearDraft(channelDraftKey);
      } else {
        saveDraft(channelDraftKey, {
          label: channelLabel,
          kind: channelKind,
          senderPhone: channelSenderPhone,
          packageName: channelPackage,
        });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [channelLabel, channelKind, channelSenderPhone, channelPackage, channelDraftKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (apkUrlInput === (authState.apkDownloadUrl || '')) {
        clearDraft(apkDraftKey);
      } else {
        saveDraft(apkDraftKey, { url: apkUrlInput });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [apkUrlInput, authState.apkDownloadUrl, apkDraftKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const unchanged =
        appVersionInput === cachedGlobal.appVersionLabel &&
        supportWhatsAppInput === cachedGlobal.supportWhatsApp &&
        announcementActive === cachedGlobal.announcementActive &&
        announcementLevel === cachedGlobal.announcementLevel &&
        announcementText === cachedGlobal.announcementText &&
        maintenanceMode === cachedGlobal.maintenanceMode &&
        maintenanceMessage === cachedGlobal.maintenanceMessage;
      if (unchanged) {
        clearDraft(globalDraftKey);
      } else {
        saveDraft(globalDraftKey, {
          appVersionLabel: appVersionInput,
          supportWhatsApp: supportWhatsAppInput,
          announcementActive,
          announcementLevel,
          announcementText,
          maintenanceMode,
          maintenanceMessage,
        });
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    appVersionInput,
    supportWhatsAppInput,
    announcementActive,
    announcementLevel,
    announcementText,
    maintenanceMode,
    maintenanceMessage,
    cachedGlobal,
    globalDraftKey,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const hasAny = Object.values(notifyDraftByMerchant).some((val) => val.trim().length > 0);
      if (!hasAny) {
        clearDraft(notifyDraftKey);
      } else {
        saveDraft(notifyDraftKey, notifyDraftByMerchant);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [notifyDraftByMerchant, notifyDraftKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const refreshMerchantsFromCloud = async (silent = false) => {
    const user = getCurrentDeveloperUser();
    if (!user || !user.emailVerified) {
      if (!silent) {
        setMerchantCloudNotice(
          'يرجى توثيق بريد المطور أولاً لتفعيل قراءة وتخزين حسابات التجار في قاعدة البيانات السحابية.',
        );
      }
      return;
    }
    setIsRefreshingCloud(true);
    setMerchantCloudNotice(null);
    try {
      const cloudRecords = await listMerchantsFromFirestore();
      const merged = mergeCloudMerchantsIntoAuthState(authStateRef.current, cloudRecords);
      onAuthChange(merged);
      if (!silent) {
        onNotify('info', `تم تحديث قائمة التجار من قاعدة البيانات (${cloudRecords.length} حساب).`);
      }
    } catch (error) {
      if (!silent) {
        setMerchantCloudNotice(
          formatCloudErrorMessage(error, 'تعذر تحميل حسابات التجار من قاعدة البيانات.'),
        );
      }
    } finally {
      setIsRefreshingCloud(false);
    }
  };

  useEffect(() => {
    void refreshMerchantsFromCloud(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return subscribeToFirebaseAuth((user) => {
      setDevAuthSnapshot({
        signedIn: Boolean(user),
        email: user?.email ?? '',
        emailVerified: Boolean(user?.emailVerified),
      });
    });
  }, []);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldownSec]);

  const handleCheckDevVerification = async (silent = false) => {
    if (isCheckingVerification) return;
    const user = getCurrentDeveloperUser();
    if (!user) {
      if (!silent) {
        setMerchantCloudNotice('يرجى تسجيل الدخول بحساب المطور أولاً.');
      }
      return;
    }
    setIsCheckingVerification(true);
    if (!silent) setMerchantCloudNotice(null);
    try {
      const verified = await refreshDeveloperEmailVerification();
      setDevAuthSnapshot({
        signedIn: true,
        email: user.email ?? '',
        emailVerified: verified,
      });
      if (verified) {
        setVerificationSent(false);
        setResendCooldownSec(0);
        setMerchantCloudNotice(null);
        onNotify('success', 'تم توثيق بريد المطور وتفعيل قاعدة البيانات السحابية بنجاح.');
        await refreshMerchantsFromCloud(true);
      } else if (!silent) {
        setMerchantCloudNotice(
          'لم يتم تأكيد التوثيق بعد. افتح رسالة التوثيق في بريدك (وتفقد مجلد Spam) واضغط على الرابط، ثم اضغط «تحقق الآن».',
        );
      }
    } catch (error) {
      if (!silent) {
        setMerchantCloudNotice(
          formatCloudErrorMessage(error, 'تعذر التحقق من حالة التوثيق حالياً. حاول مرة أخرى.'),
        );
      }
    } finally {
      setIsCheckingVerification(false);
    }
  };

  useEffect(() => {
    if (!isDevEmailUnverified || !verificationSent) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusCheckRef.current < 10_000) return;
      lastFocusCheckRef.current = now;
      void handleCheckDevVerification(true);
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDevEmailUnverified, verificationSent]);

  const handleSendDevVerification = async () => {
    if (isSendingVerification || resendCooldownSec > 0) return;
    setIsSendingVerification(true);
    setMerchantCloudNotice(null);
    try {
      const { alreadyVerified } = await sendDeveloperEmailVerification();
      if (alreadyVerified) {
        const user = getCurrentDeveloperUser();
        setDevAuthSnapshot({
          signedIn: Boolean(user),
          email: user?.email ?? '',
          emailVerified: true,
        });
        setVerificationSent(false);
        setResendCooldownSec(0);
        onNotify('success', 'بريد المطور موثّق بالفعل وتم تفعيل قاعدة البيانات السحابية.');
        await refreshMerchantsFromCloud(true);
        return;
      }
      setVerificationSent(true);
      setResendCooldownSec(30);
      onNotify('success', 'تم إرسال رابط التوثيق إلى بريد المطور. بعد فتحه اضغط «تحقق الآن».');
    } catch (error) {
      setMerchantCloudNotice(
        formatCloudErrorMessage(error, 'تعذر إرسال رسالة التوثيق. حاول بعد قليل.'),
      );
    } finally {
      setIsSendingVerification(false);
    }
  };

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

  const cloudMerchantsCount = useMemo(
    () => authState.merchants.filter((m) => m.cloudSynced).length,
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

  const handleActivateMerchant = async (e: FormEvent) => {
    e.preventDefault();
    if (isProvisioningMerchant) return;
    setMerchantError(null);
    setMerchantCloudNotice(null);

    const submittedPassword = merchantPassword;
    const result = activateMerchantAccount(
      authState,
      merchantName,
      merchantPhone,
      submittedPassword,
    );
    if (!result.ok || !result.merchant) {
      setMerchantError(result.error ?? 'تعذر تفعيل حساب التاجر.');
      return;
    }

    let nextState = result.state;
    let savedMerchant = result.merchant;
    onAuthChange(nextState);
    setLastActivatedMerchant(savedMerchant);

    const msg = buildMerchantWhatsAppMessage(savedMerchant, businessName);
    void writeClipboard(msg);

    const currentDev = getCurrentDeveloperUser();
    if (submittedPassword.length < 6) {
      setMerchantCloudNotice(
        'تم حفظ الحساب محلياً فقط. لإنشاء قاعدة بيانات سحابية ضخمة للتاجر استخدم كلمة مرور من 6 أحرف أو أرقام على الأقل.',
      );
      onNotify('info', `تم تفعيل حساب (${savedMerchant.phone}) محلياً.`);
    } else if (!currentDev) {
      setMerchantCloudNotice(
        'تم حفظ الحساب محلياً. سجّل الدخول بحساب المطور لربطه بقاعدة البيانات السحابية.',
      );
      onNotify('info', `تم تفعيل حساب (${savedMerchant.phone}) محلياً.`);
    } else if (!currentDev.emailVerified) {
      setMerchantCloudNotice(
        'تم حفظ الحساب محلياً. يرجى توثيق بريد المطور أولاً لإنشاء قاعدة بيانات التاجر في السحابة.',
      );
      onNotify('info', `تم تفعيل حساب (${savedMerchant.phone}) محلياً.`);
    } else {
      setIsProvisioningMerchant(true);
      try {
        const authProvision = await provisionMerchantAuthAccount(
          savedMerchant.phone,
          submittedPassword,
        );
        await provisionMerchantInFirestore(
          savedMerchant,
          authProvision.uid,
          currentDev.email || 'albsrym039@gmail.com',
        );
        nextState = updateMerchantCloudMeta(nextState, savedMerchant.id, {
          cloudSynced: true,
          authUid: authProvision.uid,
          contactsCount: savedMerchant.contactsCount ?? 0,
          transactionsCount: savedMerchant.transactionsCount ?? 0,
        });
        savedMerchant =
          nextState.merchants.find((m) => m.id === savedMerchant.id) ?? savedMerchant;
        onAuthChange(nextState);
        setLastActivatedMerchant(savedMerchant);
        onNotify(
          'success',
          result.isUpdate
            ? `تم تحديث حساب التاجر (${savedMerchant.phone}) وقاعدته السحابية بنجاح.`
            : `تم فتح حساب التاجر (${savedMerchant.phone}) وإنشاء قاعدة بياناته السحابية الضخمة بنجاح.`,
        );
      } catch (error) {
        setMerchantCloudNotice(
          formatCloudErrorMessage(
            error,
            'تم حفظ الحساب محلياً، لكن تعذر إنشاؤه في قاعدة البيانات السحابية حالياً. يمكنك الضغط على «ربط بالسحابة» لاحقاً.',
          ),
        );
        onNotify('info', `تم حفظ حساب (${savedMerchant.phone}) محلياً بانتظار المزامنة السحابية.`);
      } finally {
        setIsProvisioningMerchant(false);
      }
    }

    setMerchantName('');
    setMerchantPhone('');
    setMerchantPassword('');
    clearDraft(merchantDraftKey);
    setShowMerchantPassword(false);
  };

  const handleSyncSingleMerchantToCloud = async (merchant: MerchantAccount) => {
    if (syncingMerchantId) return;
    setMerchantCloudNotice(null);
    const currentDev = getCurrentDeveloperUser();
    if (!currentDev || !currentDev.emailVerified) {
      setMerchantCloudNotice('يرجى تسجيل الدخول بحساب المطور وتوثيق البريد الإلكتروني أولاً.');
      return;
    }
    if (!merchant.password || merchant.password === '••••••••' || merchant.password.length < 6) {
      setMerchantCloudNotice(
        'لربط هذا الحساب بقاعدة البيانات السحابية، أعد إدخال رقم هاتفه وكلمة مرور من 6 أحرف على الأقل في النموذج أعلاه.',
      );
      return;
    }
    setSyncingMerchantId(merchant.id);
    try {
      const authProvision = await provisionMerchantAuthAccount(merchant.phone, merchant.password);
      await provisionMerchantInFirestore(
        merchant,
        authProvision.uid,
        currentDev.email || 'albsrym039@gmail.com',
      );
      const nextState = updateMerchantCloudMeta(authState, merchant.id, {
        cloudSynced: true,
        authUid: authProvision.uid,
        contactsCount: merchant.contactsCount ?? 0,
        transactionsCount: merchant.transactionsCount ?? 0,
      });
      onAuthChange(nextState);
      onNotify('success', `تم إنشاء قاعدة البيانات السحابية لحساب (${merchant.phone}) بنجاح.`);
    } catch (error) {
      setMerchantCloudNotice(
        formatCloudErrorMessage(error, 'تعذر ربط حساب التاجر بقاعدة البيانات السحابية.'),
      );
    } finally {
      setSyncingMerchantId(null);
    }
  };

  const handleToggleMerchantActive = async (merchant: MerchantAccount) => {
    const targetActive = !merchant.active;
    const next = toggleMerchantAccountActive(authState, merchant.id);
    onAuthChange(next);
    if (lastActivatedMerchant?.id === merchant.id) {
      setLastActivatedMerchant({ ...merchant, active: targetActive });
    }
    if (merchant.cloudSynced) {
      try {
        await setMerchantActiveInFirestore(merchant.id, targetActive);
      } catch (error) {
        setMerchantCloudNotice(
          formatCloudErrorMessage(error, 'تم تحديث الحالة محلياً لكن تعذر تحديثها سحابياً.'),
        );
      }
    }
    onNotify(
      'info',
      merchant.active
        ? `تم إيقاف حساب التاجر (${merchant.phone}) مؤقتاً.`
        : `تم إعادة تفعيل حساب التاجر (${merchant.phone}) بنجاح.`,
    );
  };

  const handleDeleteMerchant = async (merchant: MerchantAccount) => {
    const next = deleteMerchantAccount(authState, merchant.id);
    onAuthChange(next);
    setMerchantDeleteTarget(null);
    if (lastActivatedMerchant?.id === merchant.id) {
      setLastActivatedMerchant(null);
    }
    if (merchant.cloudSynced) {
      try {
        await deleteMerchantFromFirestore(merchant.id);
      } catch (error) {
        setMerchantCloudNotice(
          formatCloudErrorMessage(error, 'تم حذف الحساب محلياً، وتعذر حذف سجله من السحابة.'),
        );
      }
    }
    onNotify('info', `تم حذف حساب التاجر (${merchant.phone}).`);
  };

  const handleRegenerateMerchantCode = async (merchant: MerchantAccount) => {
    const next = regenerateMerchantCode(authState, merchant.id);
    onAuthChange(next);
    const updated = next.merchants.find((m) => m.id === merchant.id);
    if (updated && lastActivatedMerchant?.id === merchant.id) {
      setLastActivatedMerchant(updated);
    }
    if (updated && merchant.cloudSynced) {
      try {
        await updateMerchantCodeInFirestore(merchant.id, updated.activationCode);
      } catch (error) {
        setMerchantCloudNotice(
          formatCloudErrorMessage(error, 'تم تجديد الكود محلياً وتعذر تحديثه سحابياً.'),
        );
      }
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
    clearDraft(channelDraftKey);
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

  const handlePublishGlobalUpdate = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (isPublishingGlobal) return;
    setGlobalNotice(null);
    const currentDev = getCurrentDeveloperUser();
    if (!currentDev || !currentDev.emailVerified) {
      setGlobalNotice(
        'يرجى تسجيل الدخول بحساب المطور وتوثيق البريد الإلكتروني لنشر التحديثات مباشرة للتجار.',
      );
      return;
    }
    setIsPublishingGlobal(true);
    try {
      const published = await publishGlobalAppConfig(
        {
          apkDownloadUrl: authState.apkDownloadUrl || apkUrlInput,
          appVersionLabel: appVersionInput,
          supportWhatsApp: supportWhatsAppInput,
          announcementActive,
          announcementLevel,
          announcementText,
          maintenanceMode,
          maintenanceMessage,
        },
        currentDev.email || 'albsrym039@gmail.com',
      );
      setPublishedRevision(published.configRevision);
      clearDraft(globalDraftKey);
      onNotify(
        'success',
        `تم نشر التحديث المباشر (#${published.configRevision}) — سيصل تلقائياً لجميع التجار فور اتصالهم بالإنترنت.`,
      );
    } catch (error) {
      setGlobalNotice(formatCloudErrorMessage(error, 'تعذر نشر التحديثات المباشرة حالياً.'));
    } finally {
      setIsPublishingGlobal(false);
    }
  };

  const handleSendMerchantCommand = async (
    merchant: MerchantAccount,
    commandType: MerchantCommandType,
    customMessage = '',
  ) => {
    if (!merchant.cloudSynced) {
      setMerchantCloudNotice('هذا الحساب محلي فقط — اربطه بالسحابة أولاً لإرسال الأوامر المباشرة.');
      return;
    }
    const currentDev = getCurrentDeveloperUser();
    if (!currentDev || !currentDev.emailVerified) {
      setMerchantCloudNotice('يرجى توثيق بريد المطور أولاً لإرسال الأوامر المباشرة للتاجر.');
      return;
    }
    const busyKey = `${merchant.id}:${commandType}`;
    setCommandBusyKey(busyKey);
    setMerchantCloudNotice(null);
    try {
      await sendMerchantCommand(merchant.id, commandType, customMessage);
      if (commandType === 'notify') {
        setNotifyDraftByMerchant((prev) => ({ ...prev, [merchant.id]: '' }));
        setOpenNotifyMerchantId(null);
      }
      const labelMap: Record<MerchantCommandType, string> = {
        none: 'مسح الأمر',
        force_sync: 'مزامنة فورية للبيانات',
        force_logout: 'تسجيل خروج فوري',
        refresh_app: 'تحديث وإعادة تحميل التطبيق',
        notify: 'رسالة تنبيه مباشرة',
      };
      onNotify(
        'success',
        `تم إرسال أمر «${labelMap[commandType]}» إلى (${merchant.name || merchant.phone}) وسيُنفذ تلقائياً عند اتصاله بالإنترنت.`,
      );
    } catch (error) {
      setMerchantCloudNotice(formatCloudErrorMessage(error, 'تعذر إرسال الأمر إلى حساب التاجر.'));
    } finally {
      setCommandBusyKey(null);
    }
  };

  const handleSaveApkUrl = async (e: FormEvent) => {
    e.preventDefault();
    setApkUrlError(null);
    const res = updateApkDownloadUrl(authState, apkUrlInput);
    if (!res.ok) {
      setApkUrlError(res.error ?? 'الرابط غير صالح.');
      return;
    }
    onAuthChange(res.state);
    setApkUrlInput(res.state.apkDownloadUrl);
    clearDraft(apkDraftKey);

    const currentDev = getCurrentDeveloperUser();
    if (currentDev && currentDev.emailVerified) {
      try {
        const published = await publishGlobalAppConfig(
          { apkDownloadUrl: res.state.apkDownloadUrl },
          currentDev.email || 'albsrym039@gmail.com',
        );
        setPublishedRevision(published.configRevision);
        onNotify(
          'success',
          'تم حفظ رابط APK ونشره تلقائياً لجميع التجار فور اتصالهم بالإنترنت.',
        );
        return;
      } catch {
        // Local save succeeded; surface fallback notice cleanly
      }
    }
    onNotify(
      res.state.apkDownloadUrl ? 'success' : 'info',
      res.state.apkDownloadUrl
        ? 'تم حفظ رابط ملف APK المباشر وربطه بزر التحميل.'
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

        {isDevEmailUnverified && (
          <div className="rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/85 dark:bg-amber-950/35 px-4 py-3 flex flex-col gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-bold">يلزم توثيق بريد المطور لتفعيل قاعدة البيانات السحابية</p>
                <p className="text-[11px] opacity-90 leading-relaxed">
                  {verificationSent
                    ? `تم إرسال رابط التوثيق إلى (${devAuthSnapshot.email || 'بريد المطور'}). افتح الرسالة (أو مجلد Spam) واضغط الرابط، ثم اضغط «تحقق الآن» لتفعيل إنشاء حسابات التجار السحابية فوراً.`
                    : `تتحقق قواعد الحماية في Firestore من توثيق بريد المطور (${devAuthSnapshot.email || 'albsrym039@gmail.com'}) قبل السماح بإنشاء حسابات التجار السحابية.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <button
                type="button"
                disabled={isSendingVerification || resendCooldownSec > 0}
                onClick={() => void handleSendDevVerification()}
                className="btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold whitespace-nowrap disabled:opacity-60"
              >
                {isSendingVerification && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {resendCooldownSec > 0
                  ? `إعادة الإرسال (${resendCooldownSec}ث)`
                  : verificationSent
                    ? 'إعادة إرسال الرابط'
                    : 'إرسال رابط التوثيق'}
              </button>
              <button
                type="button"
                disabled={isCheckingVerification}
                onClick={() => void handleCheckDevVerification(false)}
                className="btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-500/60 bg-white/85 dark:bg-navy-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/30 text-xs font-bold whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isCheckingVerification ? 'animate-spin' : ''}`}
                />
                تحقق الآن
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => void handleActivateMerchant(e)}
          className="space-y-4 pt-3 border-t border-[#ece7da] dark:border-navy-800"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                  placeholder="6 أحرف أو أرقام على الأقل (للقاعدة السحابية)"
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

          </div>

          {merchantError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-300/80 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {merchantError}
            </div>
          )}

          {merchantCloudNotice && (
            <div
              role="status"
              className="rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium text-amber-900 dark:text-amber-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{merchantCloudNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={isProvisioningMerchant}
              className="btn-press btn-gold-shimmer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-sm shadow-sm whitespace-nowrap disabled:opacity-65"
            >
              {isProvisioningMerchant ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              {isProvisioningMerchant ? 'جاري فتح قاعدة البيانات...' : 'تفعيل حساب التاجر'}
            </button>
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
              يُنشئ التطبيق قاعدة بيانات سحابية ضخمة ومعزولة لكل تاجر برقم هاتفه دون أي حد لحجم السجلات.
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
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-bold text-navy-900 dark:text-[#e8e3d5]">
                حسابات التجار المسجلة ({authState.merchants.length})
              </h3>
              {cloudMerchantsCount > 0 && (
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  · {cloudMerchantsCount} مرتبطة بقاعدة البيانات السحابية
                </span>
              )}
              <button
                type="button"
                disabled={isRefreshingCloud}
                onClick={() => void refreshMerchantsFromCloud(false)}
                className="btn-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 text-[11px] font-semibold text-slate-700 dark:text-[#c7d3df] hover:border-gold-500/40 disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshingCloud ? 'animate-spin' : ''}`} />
                تحديث
              </button>
            </div>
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
                            {merchant.cloudSynced ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-sky-200 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300">
                                <Database className="w-3 h-3" />
                                قاعدة سحابية · {merchant.contactsCount ?? 0} عميل · {merchant.transactionsCount ?? 0} عملية
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={syncingMerchantId === merchant.id}
                                onClick={() => void handleSyncSingleMerchantToCloud(merchant)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 disabled:opacity-60"
                              >
                                {syncingMerchantId === merchant.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Database className="w-3 h-3" />
                                )}
                                محلي فقط — ربط بالسحابة
                              </button>
                            )}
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
                            onClick={() => void handleRegenerateMerchantCode(merchant)}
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
                          onClick={() => {
                            if (merchant.active) {
                              setMerchantPauseTarget(merchant);
                            } else {
                              void handleToggleMerchantActive(merchant);
                            }
                          }}
                          className={`btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                            merchant.active
                              ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/50'
                              : 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          {merchant.active ? 'إيقاف الحساب' : 'إعادة تفعيل'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setMerchantDeleteTarget(merchant)}
                          aria-label="حذف حساب التاجر"
                          title="حذف محمي بتأكيد الكتابة"
                          className="p-1.5 rounded-lg border border-rose-200/80 dark:border-rose-800/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Live remote commands bar for cloud-synced merchants */}
                    {merchant.cloudSynced && (
                      <div className="pt-2.5 border-t border-[#ece7da]/80 dark:border-navy-800/80 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-slate-500 dark:text-[#8ea0b3] ml-1">
                            أوامر مباشرة للتاجر:
                          </span>
                          <button
                            type="button"
                            disabled={commandBusyKey !== null}
                            onClick={() => void handleSendMerchantCommand(merchant, 'force_sync')}
                            className="btn-press inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-sky-300/70 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/35 text-[11px] font-semibold text-sky-700 dark:text-sky-300 disabled:opacity-60"
                          >
                            <RefreshCw className={`w-3 h-3 ${commandBusyKey === `${merchant.id}:force_sync` ? 'animate-spin' : ''}`} />
                            مزامنة فورية
                          </button>
                          <button
                            type="button"
                            disabled={commandBusyKey !== null}
                            onClick={() =>
                              setOpenNotifyMerchantId((prev) =>
                                prev === merchant.id ? null : merchant.id,
                              )
                            }
                            className="btn-press inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-gold-500/40 bg-gold-500/10 text-[11px] font-semibold text-gold-800 dark:text-gold-300 disabled:opacity-60"
                          >
                            <Bell className="w-3 h-3" />
                            إرسال تنبيه
                          </button>
                          <button
                            type="button"
                            disabled={commandBusyKey !== null}
                            onClick={() => void handleSendMerchantCommand(merchant, 'refresh_app')}
                            className="btn-press inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-300/70 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/35 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 disabled:opacity-60"
                          >
                            <Download className="w-3 h-3" />
                            تحديث الواجهة
                          </button>
                          <button
                            type="button"
                            disabled={commandBusyKey !== null}
                            onClick={() =>
                              void handleSendMerchantCommand(
                                merchant,
                                'force_logout',
                                'تم تسجيل خروجك مؤقتاً من قبل المطور لتحديث الجلسة.',
                              )
                            }
                            className="btn-press inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-300/70 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/35 text-[11px] font-semibold text-rose-700 dark:text-rose-300 disabled:opacity-60"
                          >
                            <LogOut className="w-3 h-3" />
                            خروج فوري
                          </button>
                        </div>

                        {openNotifyMerchantId === merchant.id && (
                          <div className="flex flex-col sm:flex-row gap-2 pt-1">
                            <input
                              type="text"
                              maxLength={400}
                              value={notifyDraftByMerchant[merchant.id] ?? ''}
                              onChange={(e) =>
                                setNotifyDraftByMerchant((prev) => ({
                                  ...prev,
                                  [merchant.id]: e.target.value,
                                }))
                              }
                              placeholder="اكتب رسالة تنبيه تظهر مباشرة داخل تطبيق هذا التاجر..."
                              className="flex-1 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-1.5 text-xs text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-gold-500"
                            />
                            <button
                              type="button"
                              disabled={
                                commandBusyKey !== null ||
                                !(notifyDraftByMerchant[merchant.id] ?? '').trim()
                              }
                              onClick={() =>
                                void handleSendMerchantCommand(
                                  merchant,
                                  'notify',
                                  notifyDraftByMerchant[merchant.id] ?? '',
                                )
                              }
                              className="btn-press inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 text-xs font-bold whitespace-nowrap disabled:opacity-60"
                            >
                              <Send className="w-3 h-3" />
                              إرسال الآن
                            </button>
                          </div>
                        )}
                      </div>
                    )}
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

      {/* Live Developer Broadcast, Maintenance & Global Sync Control Center */}
      <section className="bg-white dark:bg-navy-900 border border-sky-400/40 dark:border-sky-700/45 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/35 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]">
                مركز التحديثات والأوامر المباشرة للتجار
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] mt-0.5">
                أي تغيير تنشره هنا ينعكس تلقائياً وفورياً على جميع حسابات التجار بمجرد اتصالهم بالإنترنت
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-sky-300/70 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/35 text-sky-800 dark:text-sky-300 whitespace-nowrap self-start sm:self-center">
            آخر إصدار منشور: #{publishedRevision}
          </span>
        </div>

        <form
          onSubmit={(e) => void handlePublishGlobalUpdate(e)}
          className="space-y-4 pt-3 border-t border-[#ece7da] dark:border-navy-800"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="global-version-input"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                رقم إصدار التطبيق الظاهر للتجار
              </label>
              <input
                id="global-version-input"
                type="text"
                dir="ltr"
                maxLength={40}
                value={appVersionInput}
                onChange={(e) => setAppVersionInput(e.target.value)}
                placeholder="1.0.0"
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="global-support-wa-input"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                رقم واتساب الدعم والتفعيل (يُحدّث تلقائياً بشاشة الدخول)
              </label>
              <input
                id="global-support-wa-input"
                type="tel"
                dir="ltr"
                maxLength={32}
                value={supportWhatsAppInput}
                onChange={(e) => setSupportWhatsAppInput(e.target.value)}
                placeholder="9647806781156"
                className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 px-3.5 py-2.5 text-sm text-right font-mono text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2]/70 dark:bg-navy-950/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-navy-900 dark:text-[#f4f1e8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={announcementActive}
                  onChange={(e) => setAnnouncementActive(e.target.checked)}
                  className="w-4 h-4 rounded accent-sky-600"
                />
                تفعيل رسالة إعلان / إشعار مباشر لجميع التجار
              </label>

              <select
                value={announcementLevel}
                onChange={(e) => setAnnouncementLevel(e.target.value as AnnouncementLevel)}
                className="rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-2.5 py-1 text-xs font-semibold text-navy-900 dark:text-[#f4f1e8]"
              >
                <option value="info">معلومة</option>
                <option value="success">تحديث جديد</option>
                <option value="warning">تنبيه مهم</option>
              </select>
            </div>

            <textarea
              rows={2}
              maxLength={500}
              value={announcementText}
              onChange={(e) => setAnnouncementText(e.target.value)}
              placeholder="مثال: يتوفر تحديث جديد للتطبيق يحتوي على تحسينات مهمة في جهات الاتصال..."
              className="w-full rounded-xl border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3.5 py-2 text-xs text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-sky-500 resize-none"
            />
          </div>

          <div className="rounded-xl border border-amber-300/60 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="w-4 h-4 rounded accent-amber-600"
              />
              <Wrench className="w-3.5 h-3.5" />
              تفعيل وضع الصيانة المؤقت على واجهات التجار (تبقى واجهة المطور مفتوحة)
            </label>

            {maintenanceMode && (
              <input
                type="text"
                maxLength={400}
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                placeholder="رسالة الصيانة التي تظهر للتجار..."
                className="w-full rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-white dark:bg-navy-900 px-3.5 py-2 text-xs text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:border-amber-500"
              />
            )}
          </div>

          {globalNotice && (
            <div className="rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
              {globalNotice}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isPublishingGlobal}
              className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs shadow-sm whitespace-nowrap disabled:opacity-65"
            >
              {isPublishingGlobal ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {isPublishingGlobal ? 'جاري النشر للتجار...' : 'نشر التحديثات الآن لجميع التجار'}
            </button>
            <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">
              يتم إرسال رابط APK أيضاً ضمن نفس البث المباشر بمجرد حفظه.
            </p>
          </div>
        </form>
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
                ضع رابط ملف APK المرفوع (من GitHub Releases أو Google Drive) ليعمل زر التحميل في نافذة التثبيت وصفحة التثبيت مباشرةً
              </p>
            </div>
          </div>

          {authState.apkDownloadUrl && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 whitespace-nowrap self-start sm:self-center">
              <CheckCircle2 className="w-3.5 h-3.5" />
              مرتبط بنافذة التثبيت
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
              placeholder="https://github.com/albsrym039-star/-/releases/download/latest/smart-debt-ledger.apk"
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
      <ConfirmModal
        open={Boolean(merchantPauseTarget)}
        title="تأكيد إيقاف حساب التاجر"
        description={
          merchantPauseTarget
            ? `سيؤدي إيقاف حساب "${merchantPauseTarget.name || merchantPauseTarget.phone}" (${merchantPauseTarget.phone}) إلى منع التاجر من استخدام التطبيق فور اتصاله بالإنترنت حتى إعادة التفعيل.`
            : ''
        }
        confirmLabel="إيقاف الحساب"
        variant="danger"
        onConfirm={() => {
          const target = merchantPauseTarget;
          setMerchantPauseTarget(null);
          if (target) {
            void handleToggleMerchantActive(target);
          }
        }}
        onCancel={() => setMerchantPauseTarget(null)}
      />
      <ConfirmModal
        open={Boolean(merchantDeleteTarget)}
        title="حذف حساب التاجر نهائياً"
        description={
          merchantDeleteTarget
            ? merchantDeleteTarget.cloudSynced
              ? `سيتم حذف حساب "${merchantDeleteTarget.name || merchantDeleteTarget.phone}" (${merchantDeleteTarget.phone}) محلياً ومن قاعدة البيانات السحابية (${merchantDeleteTarget.contactsCount ?? 0} عميل · ${merchantDeleteTarget.transactionsCount ?? 0} عملية).`
              : `سيتم حذف حساب "${merchantDeleteTarget.name || merchantDeleteTarget.phone}" (${merchantDeleteTarget.phone}) من جهازك نهائياً.`
            : ''
        }
        confirmLabel="حذف الحساب نهائياً"
        variant="danger"
        requireText="حذف"
        requireTextLabel="لحماية حساب التاجر من الحذف بالخطأ، اكتب «حذف» للتأكيد:"
        onConfirm={() => {
          const target = merchantDeleteTarget;
          if (target) {
            void handleDeleteMerchant(target);
          }
        }}
        onCancel={() => setMerchantDeleteTarget(null)}
      />
    </>
  );
}
