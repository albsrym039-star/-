import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  Cloud,
  CloudOff,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Plus,
  ReceiptText,
  Settings,
  ShieldCheck,
  Store,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type {
  ActivePage,
  Contact,
  ContactCategory,
  ContactSummary,
  LedgerDatabase,
  LedgerSettings,
  LedgerTransaction,
  OperationKind,
  RecoverySnapshot,
  StorageDiagnostics,
  TransactionType,
} from './types';
import {
  computeContactSummaries,
  CURRENCIES,
  generateId,
  roundMoney,
  todayISO,
} from './lib/format';
import {
  createSampleDatabase,
  DEFAULT_REMINDER_TEMPLATE,
  DEFAULT_SETTINGS,
  LEGACY_DEFAULT_REMINDER_TEMPLATE,
} from './lib/sampleData';
import {
  createSnapshot,
  deleteSnapshot,
  loadLedgerDatabase,
  loadOpfsBackup,
  loadSnapshots,
  requestPersistentStorage,
  runStorageDiagnostics,
  saveLedgerDatabase,
  saveOpfsBackup,
  subscribeToCrossTabUpdates,
} from './lib/storage';
import {
  autoRepairDatabase,
  clearHandledErrors,
  installGlobalErrorHandlers,
  loadHandledErrors,
  loadLastHealthReport,
  type HandledErrorEvent,
  type SystemHealthReport,
} from './lib/systemHealth';
import {
  generateClientsPdfZip,
  loadClientsZipMeta,
  triggerZipDownload,
  type ClientsZipMeta,
} from './lib/clientsZipBackup';
import { DashboardView } from './components/DashboardView';
import { BrandLogo } from './components/BrandLogo';
import { ContactsView, type BalanceFilter } from './components/ContactsView';
import { ContactDetailView } from './components/ContactDetailView';
import { TransactionsView } from './components/TransactionsView';
import { ReportsView } from './components/ReportsView';
import { SettingsBackupView } from './components/SettingsBackupView';
import { ContactModal } from './components/ContactModal';
import {
  TransactionModal,
  type InstallmentPlanInput,
  type SingleTransactionInput,
} from './components/TransactionModal';
import { ReminderModal, type ReminderModalState } from './components/ReminderModal';
import { ConfirmModal } from './components/ConfirmModal';
import { ToastContainer, type ToastMessage, type ToastType } from './components/Toast';
import { LoginView } from './components/LoginView';
import { SecurityView } from './components/SecurityView';
import { SecurityPromptModal } from './components/SecurityPromptModal';
import { loadAppAuthState, logoutApp, type AppAuthState } from './lib/appAuth';
import {
  isActionProtected,
  loadSecurityConfig,
  saveSecurityConfig,
  type SecurityAction,
  type SecurityConfig,
} from './lib/securityLock';
import {
  signOutFirebase,
  subscribeToFirebaseAuth,
} from './lib/firebase';
import type { CloudSyncUIState } from './components/CloudSyncCard';
import {
  clearDriveAccessToken,
  initGoogleDriveAuth,
  signInWithGoogleDrive,
  signOutGoogleDrive,
} from './lib/googleAuth';
import {
  AUTO_SYNC_INTERVAL_SECONDS,
  computeDatabaseFingerprint,
  downloadBackupFromDrive,
  DriveAuthError,
  findLatestClientsZipOnDrive,
  findLatestDriveBackup,
  uploadBackupToDrive,
  uploadClientsZipToDrive,
  type CloudSyncStatus,
  type DriveBackupMeta,
} from './lib/googleDriveSync';

const AUTO_SYNC_PREF_KEY = 'smart_debt_drive_autosync_v1';

export default function App() {
  const [database, setDatabase] = useState<LedgerDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [snapshots, setSnapshots] = useState<RecoverySnapshot[]>([]);
  const [diagnostics, setDiagnostics] = useState<StorageDiagnostics | null>(null);
  const [healthReport, setHealthReport] = useState<SystemHealthReport | null>(() =>
    loadLastHealthReport(),
  );
  const [handledErrors, setHandledErrors] = useState<HandledErrorEvent[]>(() =>
    loadHandledErrors(),
  );
  const [clientsZipMeta, setClientsZipMeta] = useState<ClientsZipMeta | null>(() =>
    loadClientsZipMeta(),
  );
  const [isExportingClientsZip, setIsExportingClientsZip] = useState(false);
  const [authState, setAuthState] = useState<AppAuthState>(() => loadAppAuthState());
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);

  const initialScopeKey =
    authState.sessionRole === 'developer'
      ? 'developer'
      : authState.activeMerchantId ?? 'primary';
  const [securityConfig, setSecurityConfig] = useState<SecurityConfig>(() =>
    loadSecurityConfig(initialScopeKey),
  );
  const [appUnlocked, setAppUnlocked] = useState(false);
  const [pendingVerification, setPendingVerification] = useState<{
    title: string;
    description: string;
    onVerified: () => void;
  } | null>(null);

  const [activePage, setActivePage] = useState<ActivePage>('dashboard');
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [contactsInitialFilter, setContactsInitialFilter] = useState<BalanceFilter>('all');
  const [contactsViewKey, setContactsViewKey] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);

  const [txModalState, setTxModalState] = useState<{
    open: boolean;
    contactId?: string | null;
    type?: TransactionType;
    operationKind?: OperationKind;
    amount?: number;
    description?: string;
    editing?: LedgerTransaction | null;
  }>({ open: false });

  const [reminderState, setReminderState] = useState<ReminderModalState | null>(null);

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    variant?: 'danger' | 'primary';
    onConfirm: () => void;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Google Drive cloud sync state (access token is kept strictly in memory)
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudToken, setCloudToken] = useState<string | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('disconnected');
  const [cloudRemoteMeta, setCloudRemoteMeta] = useState<DriveBackupMeta | null>(null);
  const [awaitingInitialChoice, setAwaitingInitialChoice] = useState(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [lastUploadedFingerprint, setLastUploadedFingerprint] = useState<string | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(AUTO_SYNC_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [nextSyncSeconds, setNextSyncSeconds] = useState(AUTO_SYNC_INTERVAL_SECONDS);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isSigningInCloud, setIsSigningInCloud] = useState(false);
  const [isRestoringCloud, setIsRestoringCloud] = useState(false);

  const databaseRef = useRef<LedgerDatabase | null>(null);
  const cloudTokenRef = useRef<string | null>(null);
  const cloudFileIdRef = useRef<string | null>(null);
  const isSyncingRef = useRef(false);
  const lastUploadedFingerprintRef = useRef<string | null>(null);
  const countdownRef = useRef(AUTO_SYNC_INTERVAL_SECONDS);
  const zipRefreshTimerRef = useRef<number | null>(null);
  const isGeneratingZipBgRef = useRef(false);
  const cloudZipFileIdRef = useRef<string | null>(null);
  const isUploadingZipRef = useRef(false);

  useEffect(() => {
    databaseRef.current = database;
  }, [database]);

  useEffect(() => {
    cloudTokenRef.current = cloudToken;
  }, [cloudToken]);

  useEffect(() => {
    cloudFileIdRef.current = cloudRemoteMeta?.id ?? null;
  }, [cloudRemoteMeta]);

  useEffect(() => {
    lastUploadedFingerprintRef.current = lastUploadedFingerprint;
  }, [lastUploadedFingerprint]);

  const pushToast = useCallback((type: ToastType, text: string) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshDiagnostics = useCallback(async (db: LedgerDatabase) => {
    const diag = await runStorageDiagnostics(db);
    setDiagnostics(diag);
  }, []);

  // Initial load from dual-mirror IndexedDB + localStorage
  useEffect(() => {
    let active = true;
    (async () => {
      const [{ data, recoveredFromMirror }, loadedSnaps] = await Promise.all([
        loadLedgerDatabase(),
        loadSnapshots(),
      ]);
      if (!active) return;
      let nextData = data;
      try {
        const appliedKey = 'smart_debt_brand_theme_v1';
        if (!window.localStorage.getItem(appliedKey)) {
          window.localStorage.setItem(appliedKey, '1');
          if (data.settings.theme !== 'dark') {
            nextData = { ...nextData, settings: { ...nextData.settings, theme: 'dark' } };
            void saveLedgerDatabase(nextData);
          }
        }
        const currMigrationKey = 'smart_debt_currency_iqd_v1';
        if (!window.localStorage.getItem(currMigrationKey)) {
          window.localStorage.setItem(currMigrationKey, '1');
          if (nextData.settings.currencyCode === 'SAR') {
            nextData = {
              ...nextData,
              settings: { ...nextData.settings, currencyCode: 'IQD', currencySymbol: 'د.ع' },
            };
            void saveLedgerDatabase(nextData);
          }
        }
        const templateMigrationKey = 'smart_debt_reminder_template_v2';
        if (!window.localStorage.getItem(templateMigrationKey)) {
          window.localStorage.setItem(templateMigrationKey, '1');
          const currentTpl = (nextData.settings.reminderTemplate ?? '').trim();
          if (!currentTpl || currentTpl === LEGACY_DEFAULT_REMINDER_TEMPLATE.trim()) {
            nextData = {
              ...nextData,
              settings: {
                ...nextData.settings,
                reminderTemplate: DEFAULT_REMINDER_TEMPLATE,
              },
            };
            void saveLedgerDatabase(nextData);
          }
        }
        const unifyTemplatesKey = 'smart_debt_unified_templates_v1';
        if (!window.localStorage.getItem(unifyTemplatesKey)) {
          window.localStorage.setItem(unifyTemplatesKey, '1');
          nextData = {
            ...nextData,
            settings: {
              ...nextData.settings,
              smsReminderTemplate: nextData.settings.reminderTemplate,
              smsDueReminderTemplate: nextData.settings.dueReminderTemplate,
              smsPaymentReceivedTemplate: nextData.settings.paymentReceivedTemplate,
              smsPaymentSentTemplate: nextData.settings.paymentSentTemplate,
              smsNewDebtOnYouTemplate: nextData.settings.newDebtOnYouTemplate,
            },
          };
          void saveLedgerDatabase(nextData);
        }
        const newDebtTemplateKey = 'smart_debt_new_debt_for_you_tpl_v3';
        if (!window.localStorage.getItem(newDebtTemplateKey)) {
          window.localStorage.setItem(newDebtTemplateKey, '1');
          nextData = {
            ...nextData,
            settings: {
              ...nextData.settings,
              reminderTemplate: DEFAULT_REMINDER_TEMPLATE,
              smsReminderTemplate: DEFAULT_REMINDER_TEMPLATE,
            },
          };
          void saveLedgerDatabase(nextData);
        }
      } catch {
        // ignore storage flag error
      }
      // Automatic startup integrity check & self-healing
      const { repaired, changed, report } = autoRepairDatabase(nextData);
      let finalSnaps = loadedSnaps;
      if (changed) {
        finalSnaps = await createSnapshot(nextData, 'قبل الإصلاح التلقائي لسلامة البيانات');
        nextData = repaired;
        await saveLedgerDatabase(nextData);
      }

      setDatabase(nextData);
      setSnapshots(finalSnaps);
      setHealthReport(report);
      setHandledErrors(loadHandledErrors());
      setLoading(false);
      await refreshDiagnostics(nextData);
      if (recoveredFromMirror) {
        pushToast('info', 'تمت استعادة أحدث نسخة متزامنة من التخزين الاحتياطي تلقائياً.');
      }
      if (changed) {
        pushToast('info', report.summary);
      }
    })();

    const unsubscribe = subscribeToCrossTabUpdates(() => {
      void loadLedgerDatabase().then(({ data }) => {
        if (active) {
          setDatabase(data);
          void refreshDiagnostics(data);
        }
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [pushToast, refreshDiagnostics]);

  // Automatic global error handler (runtime errors & unhandled promise rejections)
  useEffect(() => {
    const cleanup = installGlobalErrorHandlers(() => {
      setHandledErrors(loadHandledErrors());
      pushToast('error', 'تم رصد خطأ غير متوقع ومعالجته تلقائياً. بياناتك محفوظة بأمان.');
    });
    return cleanup;
  }, [pushToast]);

  // Sync theme class on <html>
  const currentTheme = database?.settings.theme ?? 'dark';
  useEffect(() => {
    document.documentElement.classList.toggle('dark', currentTheme === 'dark');
  }, [currentTheme]);

  const uploadZipToDriveQuietly = useCallback(async (zipBlob: Blob): Promise<boolean> => {
    const token = cloudTokenRef.current;
    if (!token || !navigator.onLine || isUploadingZipRef.current) return false;
    isUploadingZipRef.current = true;
    try {
      const meta = await uploadClientsZipToDrive(token, zipBlob, cloudZipFileIdRef.current);
      cloudZipFileIdRef.current = meta.id;
      return true;
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setCloudToken(null);
        setCloudStatus('needs_reauth');
        setCloudError(err.message);
      }
      return false;
    } finally {
      isUploadingZipRef.current = false;
    }
  }, []);

  const scheduleClientsZipRefresh = useCallback(
    (db: LedgerDatabase) => {
      if (zipRefreshTimerRef.current !== null) {
        window.clearTimeout(zipRefreshTimerRef.current);
      }
      zipRefreshTimerRef.current = window.setTimeout(() => {
        zipRefreshTimerRef.current = null;
        if (isGeneratingZipBgRef.current) return;
        isGeneratingZipBgRef.current = true;
        void generateClientsPdfZip(db)
          .then(async ({ blob, meta }) => {
            setClientsZipMeta(meta);
            if (cloudTokenRef.current && navigator.onLine && !awaitingInitialChoice) {
              await uploadZipToDriveQuietly(blob);
            }
          })
          .catch(() => {
            // keep quiet on automatic background refresh
          })
          .finally(() => {
            isGeneratingZipBgRef.current = false;
          });
      }, 1500);
    },
    [awaitingInitialChoice, uploadZipToDriveQuietly],
  );

  useEffect(() => {
    return () => {
      if (zipRefreshTimerRef.current !== null) {
        window.clearTimeout(zipRefreshTimerRef.current);
      }
    };
  }, []);

  const handleExportClientsZip = useCallback(() => {
    if (!database || isExportingClientsZip) return;
    if (zipRefreshTimerRef.current !== null) {
      window.clearTimeout(zipRefreshTimerRef.current);
      zipRefreshTimerRef.current = null;
    }
    setIsExportingClientsZip(true);
    void (async () => {
      try {
        const { blob, filename, meta } = await generateClientsPdfZip(database);
        setClientsZipMeta(meta);
        triggerZipDownload(blob, filename);
        const uploadedToDrive = await uploadZipToDriveQuietly(blob);
        pushToast(
          'success',
          uploadedToDrive
            ? meta.contactsCount > 0
              ? `تم تنزيل ملف ZIP (${meta.contactsCount} عميل) وحفظه على Google Drive بنجاح.`
              : 'تم تنزيل ملف ZIP وحفظه على Google Drive بنجاح.'
            : meta.contactsCount > 0
              ? `تم تحديث وتنزيل ملف ZIP يحتوي على ${meta.contactsCount} ملف PDF للعملاء.`
              : 'تم إنشاء وتنزيل ملف ZIP الاحتياطي.',
        );
      } catch {
        pushToast('error', 'تعذر إنشاء الملف المضغوط حالياً. يرجى المحاولة مرة أخرى.');
      } finally {
        setIsExportingClientsZip(false);
      }
    })();
  }, [database, isExportingClientsZip, pushToast, uploadZipToDriveQuietly]);

  const persistDatabase = useCallback(
    async (next: LedgerDatabase) => {
      setDatabase(next);
      const result = await saveLedgerDatabase(next);
      const updated = { ...next, lastSavedAt: result.savedAt };
      setDatabase(updated);
      await refreshDiagnostics(updated);
      scheduleClientsZipRefresh(updated);
    },
    [refreshDiagnostics, scheduleClientsZipRefresh],
  );

  // Initialize Firebase Authentication listener (local storage only — no Google Cloud Firestore writes)
  useEffect(() => {
    const unsubscribe = subscribeToFirebaseAuth((user) => {
      setFirebaseUser(user);
      setFirebaseAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Initialize Google Drive auth listener
  useEffect(() => {
    const unsubscribe = initGoogleDriveAuth(
      (user, accessToken) => {
        setCloudUser(user);
        setCloudToken(accessToken);
      },
      (userWithoutToken) => {
        setCloudToken(null);
        setCloudRemoteMeta(null);
        setAwaitingInitialChoice(false);
        if (userWithoutToken) {
          setCloudUser(userWithoutToken);
          setCloudStatus('needs_reauth');
        } else {
          setCloudUser(null);
          setCloudStatus('disconnected');
        }
      },
    );
    return unsubscribe;
  }, []);

  // Track browser online/offline state for cloud sync
  useEffect(() => {
    const handleOnline = () => {
      if (cloudTokenRef.current) {
        setCloudStatus((prev) => (prev === 'offline' ? 'synced' : prev));
      }
    };
    const handleOffline = () => {
      if (cloudTokenRef.current) {
        setCloudStatus('offline');
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const performCloudUpload = useCallback(
    async (force: boolean) => {
      const token = cloudTokenRef.current;
      const currentDb = databaseRef.current;
      if (!token || !currentDb || isSyncingRef.current) return;

      if (!navigator.onLine) {
        setCloudStatus('offline');
        return;
      }

      const fingerprint = computeDatabaseFingerprint(currentDb);
      if (!force && lastUploadedFingerprintRef.current === fingerprint) {
        return;
      }

      isSyncingRef.current = true;
      setCloudStatus('syncing');
      setCloudError(null);
      try {
        const meta = await uploadBackupToDrive(
          token,
          currentDb,
          cloudFileIdRef.current,
        );
        cloudFileIdRef.current = meta.id;
        // Also sync the compressed ZIP archive of per-client PDF statements to Google Drive
        void generateClientsPdfZip(currentDb)
          .then(async ({ blob, meta: zipMeta }) => {
            setClientsZipMeta(zipMeta);
            await uploadZipToDriveQuietly(blob);
          })
          .catch(() => {
            // main backup already succeeded; keep zip sync non-blocking
          });
        setCloudRemoteMeta(meta);
        setCloudLastSyncedAt(meta.modifiedTime);
        setLastUploadedFingerprint(fingerprint);
        lastUploadedFingerprintRef.current = fingerprint;
        setAwaitingInitialChoice(false);
        setCloudStatus('synced');
        countdownRef.current = AUTO_SYNC_INTERVAL_SECONDS;
        setNextSyncSeconds(AUTO_SYNC_INTERVAL_SECONDS);
        if (force) {
          pushToast('success', 'تم رفع النسخة الاحتياطية وملف ZIP للعملاء إلى Google Drive بنجاح.');
        }
      } catch (err) {
        if (err instanceof DriveAuthError) {
          clearDriveAccessToken();
          setCloudToken(null);
          setCloudStatus('needs_reauth');
          setCloudError(err.message);
          pushToast('info', 'انتهت جلسة Google Drive. أعد الربط لاستئناف النسخ التلقائي.');
        } else {
          setCloudStatus('error');
          const msg = err instanceof Error ? err.message : 'تعذرت المزامنة مع Google Drive.';
          setCloudError(msg);
          if (force) pushToast('error', msg);
        }
      } finally {
        isSyncingRef.current = false;
      }
    },
    [pushToast, uploadZipToDriveQuietly],
  );

  // Automatic cloud backup check every 30 seconds
  useEffect(() => {
    if (!cloudToken || !autoSyncEnabled || awaitingInitialChoice || cloudStatus === 'checking') {
      return;
    }

    countdownRef.current = AUTO_SYNC_INTERVAL_SECONDS;
    setNextSyncSeconds(AUTO_SYNC_INTERVAL_SECONDS);

    const timer = window.setInterval(() => {
      if (isSyncingRef.current) return;
      if (countdownRef.current <= 1) {
        countdownRef.current = AUTO_SYNC_INTERVAL_SECONDS;
        setNextSyncSeconds(AUTO_SYNC_INTERVAL_SECONDS);
        void performCloudUpload(false);
      } else {
        countdownRef.current -= 1;
        setNextSyncSeconds(countdownRef.current);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [cloudToken, autoSyncEnabled, awaitingInitialChoice, cloudStatus, performCloudUpload]);

  const handleCloudConnect = useCallback(async () => {
    setIsSigningInCloud(true);
    setCloudError(null);
    try {
      const { user, accessToken } = await signInWithGoogleDrive();
      setCloudUser(user);
      setCloudToken(accessToken);
      cloudTokenRef.current = accessToken;
      setCloudStatus('checking');

      const [existing, existingZip] = await Promise.all([
        findLatestDriveBackup(accessToken),
        findLatestClientsZipOnDrive(accessToken).catch(() => null),
      ]);
      setCloudRemoteMeta(existing);
      cloudFileIdRef.current = existing?.id ?? null;
      cloudZipFileIdRef.current = existingZip?.id ?? null;
      setAwaitingInitialChoice(true);
      setCloudStatus('ready');
      if (existing) {
        pushToast('info', 'تم العثور على نسخة احتياطية سابقة في Google Drive.');
      } else {
        // Immediately store the fresh clients ZIP archive on Google Drive upon signing in
        const currentDb = databaseRef.current;
        if (currentDb) {
          void generateClientsPdfZip(currentDb)
            .then(async ({ blob, meta: zipMeta }) => {
              setClientsZipMeta(zipMeta);
              await uploadZipToDriveQuietly(blob);
            })
            .catch(() => {
              // non-blocking initial ZIP upload
            });
        }
        pushToast('success', 'تم ربط Google Drive وحفظ أرشيف العملاء المضغوط تلقائياً.');
      }
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setCloudToken(null);
        setCloudStatus('needs_reauth');
        setCloudError(err.message);
      } else {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'تعذر تسجيل الدخول بحساب Google. تأكد من السماح بالنوافذ المنبثقة.';
        setCloudError(message);
        setCloudStatus(cloudTokenRef.current ? 'error' : 'disconnected');
        pushToast('error', message);
      }
    } finally {
      setIsSigningInCloud(false);
    }
  }, [pushToast]);

  const handleCloudDisconnect = useCallback(() => {
    void (async () => {
      try {
        await signOutGoogleDrive();
      } catch {
        // ignore sign out errors
      }
      setCloudUser(null);
      setCloudToken(null);
      cloudTokenRef.current = null;
      setCloudRemoteMeta(null);
      cloudFileIdRef.current = null;
      cloudZipFileIdRef.current = null;
      setAwaitingInitialChoice(false);
      setCloudLastSyncedAt(null);
      setLastUploadedFingerprint(null);
      lastUploadedFingerprintRef.current = null;
      setCloudError(null);
      setCloudStatus('disconnected');
      pushToast('info', 'تم فصل حساب Google Drive. بياناتك المحلية ما زالت محفوظة.');
    })();
  }, [pushToast]);

  const handleCloudToggleAutoSync = useCallback(
    (enabled: boolean) => {
      setAutoSyncEnabled(enabled);
      try {
        window.localStorage.setItem(AUTO_SYNC_PREF_KEY, enabled ? '1' : '0');
      } catch {
        // ignore storage error
      }
      countdownRef.current = AUTO_SYNC_INTERVAL_SECONDS;
      setNextSyncSeconds(AUTO_SYNC_INTERVAL_SECONDS);
      pushToast(
        'info',
        enabled
          ? `تم تفعيل النسخ الاحتياطي التلقائي كل ${AUTO_SYNC_INTERVAL_SECONDS} ثانية.`
          : 'تم إيقاف النسخ الاحتياطي التلقائي مؤقتاً.',
      );
    },
    [pushToast],
  );

  const handleCloudConfirmInitialUpload = useCallback(() => {
    if (cloudRemoteMeta) {
      setConfirmState({
        open: true,
        title: 'تأكيد استبدال النسخة السحابية',
        description:
          'توجد نسخة احتياطية سابقة في Google Drive. هل تريد تحديثها واستبدال محتواها ببيانات هذا الجهاز وتفعيل النسخ التلقائي كل 30 ثانية؟',
        confirmLabel: 'تحديث وتفعيل المزامنة',
        variant: 'primary',
        onConfirm: () => {
          setConfirmState(null);
          setAutoSyncEnabled(true);
          try {
            window.localStorage.setItem(AUTO_SYNC_PREF_KEY, '1');
          } catch {
            // ignore
          }
          void performCloudUpload(true);
        },
      });
      return;
    }
    setAutoSyncEnabled(true);
    try {
      window.localStorage.setItem(AUTO_SYNC_PREF_KEY, '1');
    } catch {
      // ignore
    }
    void performCloudUpload(true);
  }, [cloudRemoteMeta, performCloudUpload]);

  const handleCloudRequestRestore = useCallback(async () => {
    const token = cloudTokenRef.current;
    const remote = cloudRemoteMeta;
    const currentDb = databaseRef.current;
    if (!token || !remote || !currentDb) return;

    setIsRestoringCloud(true);
    setCloudError(null);
    try {
      const downloaded = await downloadBackupFromDrive(token, remote.id);
      setConfirmState({
        open: true,
        title: 'تأكيد الاستعادة من Google Drive',
        description: `تحتوي النسخة السحابية على ${downloaded.contacts.length} حساب و${downloaded.transactions.length} عملية مالية. سيتم حفظ نقطة استعادة محلية أولاً ثم استبدال بيانات هذا الجهاز بالنسخة السحابية.`,
        confirmLabel: 'استعادة البيانات الآن',
        variant: 'primary',
        onConfirm: () => {
          setConfirmState(null);
          void (async () => {
            const snaps = await createSnapshot(
              currentDb,
              'قبل الاستعادة من Google Drive',
            );
            setSnapshots(snaps);
            const restored: LedgerDatabase = {
              ...downloaded,
              lastSavedAt: new Date().toISOString(),
            };
            await persistDatabase(restored);
            const fp = computeDatabaseFingerprint(restored);
            setLastUploadedFingerprint(fp);
            lastUploadedFingerprintRef.current = fp;
            setAwaitingInitialChoice(false);
            setCloudLastSyncedAt(remote.modifiedTime);
            setCloudStatus('synced');
            setSelectedContactId(null);
            countdownRef.current = AUTO_SYNC_INTERVAL_SECONDS;
            setNextSyncSeconds(AUTO_SYNC_INTERVAL_SECONDS);
            pushToast('success', 'تمت استعادة الدفتر من Google Drive بنجاح.');
          })();
        },
      });
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setCloudToken(null);
        setCloudStatus('needs_reauth');
        setCloudError(err.message);
      } else {
        const msg =
          err instanceof Error ? err.message : 'تعذر تنزيل النسخة الاحتياطية من Google Drive.';
        setCloudError(msg);
        pushToast('error', msg);
      }
    } finally {
      setIsRestoringCloud(false);
    }
  }, [cloudRemoteMeta, persistDatabase, pushToast]);

  const hasUnsyncedChanges = useMemo(() => {
    if (!database || !lastUploadedFingerprint) return false;
    return computeDatabaseFingerprint(database) !== lastUploadedFingerprint;
  }, [database, lastUploadedFingerprint]);

  const cloudUIState: CloudSyncUIState = useMemo(
    () => ({
      user: cloudUser,
      status: cloudStatus,
      remoteMeta: cloudRemoteMeta,
      awaitingInitialChoice,
      lastSyncedAt: cloudLastSyncedAt,
      autoSyncEnabled,
      nextSyncSeconds,
      hasUnsyncedChanges,
      errorMessage: cloudError,
      isSigningIn: isSigningInCloud,
      isRestoring: isRestoringCloud,
    }),
    [
      cloudUser,
      cloudStatus,
      cloudRemoteMeta,
      awaitingInitialChoice,
      cloudLastSyncedAt,
      autoSyncEnabled,
      nextSyncSeconds,
      hasUnsyncedChanges,
      cloudError,
      isSigningInCloud,
      isRestoringCloud,
    ],
  );

  const summaries = useMemo(() => {
    if (!database) return [];
    return computeContactSummaries(database.contacts, database.transactions);
  }, [database]);

  const selectedSummary = useMemo(() => {
    if (!selectedContactId) return null;
    return summaries.find((s) => s.contact.id === selectedContactId) ?? null;
  }, [summaries, selectedContactId]);

  const selectedTransactions = useMemo(() => {
    if (!database || !selectedContactId) return [];
    return database.transactions.filter((tx) => tx.contactId === selectedContactId);
  }, [database, selectedContactId]);

  const overdueCount = useMemo(
    () => summaries.filter((s) => s.overdueAmount > 0).length,
    [summaries],
  );

  const navigate = (page: ActivePage) => {
    setActivePage(page);
    setSelectedContactId(null);
    setMobileMenuOpen(false);
    if (page === 'contacts') {
      setContactsInitialFilter('all');
      setContactsViewKey((k) => k + 1);
    }
  };

  const navigateContactsWithFilter = (filter: BalanceFilter = 'all') => {
    setContactsInitialFilter(filter);
    setContactsViewKey((k) => k + 1);
    setSelectedContactId(null);
    setActivePage('contacts');
  };

  const handleToggleTheme = () => {
    if (!database) return;
    const nextTheme = database.settings.theme === 'dark' ? 'light' : 'dark';
    void persistDatabase({
      ...database,
      settings: { ...database.settings, theme: nextTheme },
    });
  };

  const handleQuickCurrencySwitch = (code: string) => {
    if (!database || database.settings.currencyCode === code) return;
    const curr = CURRENCIES.find((c) => c.code === code);
    if (!curr) return;
    void persistDatabase({
      ...database,
      settings: {
        ...database.settings,
        currencyCode: curr.code,
        currencySymbol: curr.symbol,
      },
    });
    pushToast('info', `تم تغيير العملة إلى ${curr.label}`);
  };

  // Contact CRUD
  const handleSaveContact = (input: {
    name: string;
    phone: string;
    category: ContactCategory;
    notes: string;
    creditLimit?: number;
  }) => {
    if (!database) return;
    const now = new Date().toISOString();
    if (editingContact) {
      const nextContacts = database.contacts.map((c) =>
        c.id === editingContact.id ? { ...c, ...input, updatedAt: now } : c,
      );
      void persistDatabase({ ...database, contacts: nextContacts });
      pushToast('success', 'تم تحديث بيانات الحساب بنجاح.');
    } else {
      const newContact: Contact = {
        id: generateId('ct'),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      void persistDatabase({
        ...database,
        contacts: [newContact, ...database.contacts],
      });
      pushToast('success', `تمت إضافة حساب "${newContact.name}" بنجاح.`);
    }
    setEditingContact(null);
  };

  const runProtectedAction = useCallback(
    (action: SecurityAction, title: string, description: string, callback: () => void) => {
      if (isActionProtected(securityConfig, action)) {
        setPendingVerification({ title, description, onVerified: callback });
      } else {
        callback();
      }
    },
    [securityConfig],
  );

  const handleRequestDeleteContact = (contact: Contact) => {
    if (!database) return;
    runProtectedAction(
      'delete_contact',
      'التحقق قبل حذف العميل',
      `أدخل بصمة الإصبع أو كلمة مرور الحماية لحذف حساب "${contact.name}"`,
      () => {
        const txCount = database.transactions.filter((tx) => tx.contactId === contact.id).length;
        setConfirmState({
          open: true,
          title: 'حذف الحساب نهائياً',
          description:
            txCount > 0
              ? `هل أنت متأكد من حذف حساب "${contact.name}" وجميع عملياته (${txCount} عملية)؟ سيتم حفظ نقطة استعادة تلقائياً قبل الحذف.`
              : `هل أنت متأكد من حذف حساب "${contact.name}"؟`,
          confirmLabel: 'حذف الحساب',
          variant: 'danger',
          onConfirm: () => {
            setConfirmState(null);
            void (async () => {
              const snaps = await createSnapshot(database, `قبل حذف حساب: ${contact.name}`);
              setSnapshots(snaps);
              await persistDatabase({
                ...database,
                contacts: database.contacts.filter((c) => c.id !== contact.id),
                transactions: database.transactions.filter((tx) => tx.contactId !== contact.id),
              });
              setSelectedContactId(null);
              pushToast('success', `تم حذف حساب "${contact.name}" وحفظ نقطة استعادة.`);
            })();
          },
        });
      },
    );
  };

  // Transaction CRUD
  const handleSaveTransaction = (input: SingleTransactionInput) => {
    if (!database) return;
    const now = new Date().toISOString();
    const editing = txModalState.editing;

    if (editing) {
      const nextTx = database.transactions.map((tx) =>
        tx.id === editing.id
          ? {
              ...tx,
              ...input,
              date: tx.date,
              createdAt: tx.createdAt,
              amount: roundMoney(input.amount),
              updatedAt: now,
            }
          : tx,
      );
      void persistDatabase({ ...database, transactions: nextTx });
      pushToast('success', 'تم تعديل العملية وتحديث الرصيد.');
    } else {
      const newTx: LedgerTransaction = {
        id: generateId('tx'),
        ...input,
        date: todayISO(),
        amount: roundMoney(input.amount),
        createdAt: now,
        updatedAt: now,
      };
      const nextTransactions = [newTx, ...database.transactions];
      void persistDatabase({
        ...database,
        transactions: nextTransactions,
      });
      pushToast('success', 'تم تسجيل العملية بالوقت والتاريخ التلقائي.');

      if (newTx.operationKind === 'for_you_debt') {
        const contact = database.contacts.find((c) => c.id === newTx.contactId);
        if (contact) {
          const prevSummary = summaries.find((s) => s.contact.id === contact.id);
          const previousBalance = prevSummary ? Math.max(0, roundMoney(prevSummary.netBalance)) : 0;
          const nextSummary = computeContactSummaries([contact], nextTransactions)[0];
          if (nextSummary) {
            setReminderState({
              summary: nextSummary,
              addedAmount: newTx.amount,
              previousBalance,
              isNewDebt: true,
            });
          }
        }
      } else if (newTx.operationKind === 'for_you_payment') {
        const contact = database.contacts.find((c) => c.id === newTx.contactId);
        if (contact) {
          const prevSummary = summaries.find((s) => s.contact.id === contact.id);
          const previousBalance = prevSummary ? Math.max(0, roundMoney(prevSummary.netBalance)) : 0;
          const nextSummary = computeContactSummaries([contact], nextTransactions)[0];
          if (nextSummary) {
            setReminderState({
              summary: nextSummary,
              paymentAmount: newTx.amount,
              paymentMethod: newTx.paymentMethod,
              previousBalance,
              isPaymentReceived: true,
            });
          }
        }
      } else if (newTx.operationKind === 'on_you_debt') {
        const contact = database.contacts.find((c) => c.id === newTx.contactId);
        if (contact) {
          const prevSummary = summaries.find((s) => s.contact.id === contact.id);
          const previousBalance = prevSummary ? Math.max(0, roundMoney(-prevSummary.netBalance)) : 0;
          const nextSummary = computeContactSummaries([contact], nextTransactions)[0];
          if (nextSummary) {
            setReminderState({
              summary: nextSummary,
              addedAmount: newTx.amount,
              previousBalance,
              isNewDebtOnYou: true,
            });
          }
        }
      } else if (newTx.operationKind === 'on_you_payment') {
        const contact = database.contacts.find((c) => c.id === newTx.contactId);
        if (contact) {
          const prevSummary = summaries.find((s) => s.contact.id === contact.id);
          const previousBalance = prevSummary ? Math.max(0, roundMoney(-prevSummary.netBalance)) : 0;
          const nextSummary = computeContactSummaries([contact], nextTransactions)[0];
          if (nextSummary) {
            setReminderState({
              summary: nextSummary,
              paymentAmount: newTx.amount,
              paymentMethod: newTx.paymentMethod,
              previousBalance,
              isPaymentSent: true,
            });
          }
        }
      }
    }
  };

  const handleSaveInstallments = (plan: InstallmentPlanInput) => {
    if (!database) return;
    const now = new Date().toISOString();
    const autoDate = todayISO();
    const planId = generateId('inst');
    const totalCount = plan.installments.length;

    const generated: LedgerTransaction[] = plan.installments.map((item) => ({
      id: generateId('tx'),
      contactId: plan.contactId,
      type: plan.type,
      operationKind: plan.operationKind,
      installment: {
        planId,
        index: item.index,
        total: totalCount,
      },
      amount: roundMoney(item.amount),
      description: `${plan.description} — قسط ${item.index} من ${totalCount}`,
      date: autoDate,
      dueDate: item.dueDate,
      paymentMethod: plan.paymentMethod,
      reference: plan.reference
        ? `${plan.reference}-${item.index}`
        : undefined,
      notes: plan.notes,
      createdAt: now,
      updatedAt: now,
    }));

    const nextTransactions = [...generated.reverse(), ...database.transactions];
    void persistDatabase({
      ...database,
      transactions: nextTransactions,
    });
    pushToast(
      'success',
      `تم تقسيم المبلغ وإنشاء ${totalCount} أقساط مجدولة بنجاح.`,
    );

    if (plan.operationKind === 'for_you_installment') {
      const contact = database.contacts.find((c) => c.id === plan.contactId);
      if (contact) {
        const prevSummary = summaries.find((s) => s.contact.id === contact.id);
        const previousBalance = prevSummary ? Math.max(0, roundMoney(prevSummary.netBalance)) : 0;
        const addedTotal = roundMoney(
          plan.installments.reduce((sum, item) => sum + item.amount, 0),
        );
        const nextSummary = computeContactSummaries([contact], nextTransactions)[0];
        if (nextSummary) {
          setReminderState({
            summary: nextSummary,
            addedAmount: addedTotal,
            previousBalance,
            isNewDebt: true,
          });
        }
      }
    } else if (plan.operationKind === 'on_you_installment') {
      const contact = database.contacts.find((c) => c.id === plan.contactId);
      if (contact) {
        const prevSummary = summaries.find((s) => s.contact.id === contact.id);
        const previousBalance = prevSummary ? Math.max(0, roundMoney(-prevSummary.netBalance)) : 0;
        const addedTotal = roundMoney(
          plan.installments.reduce((sum, item) => sum + item.amount, 0),
        );
        const nextSummary = computeContactSummaries([contact], nextTransactions)[0];
        if (nextSummary) {
          setReminderState({
            summary: nextSummary,
            addedAmount: addedTotal,
            previousBalance,
            isNewDebtOnYou: true,
          });
        }
      }
    }
  };

  const handleRequestDeleteTransaction = (tx: LedgerTransaction) => {
    if (!database) return;
    setConfirmState({
      open: true,
      title: 'حذف العملية المالية',
      description: `هل تريد حذف العملية "${tx.description}" بقيمة ${roundMoney(tx.amount)} ${database.settings.currencySymbol}؟`,
      confirmLabel: 'حذف العملية',
      variant: 'danger',
      onConfirm: () => {
        setConfirmState(null);
        void persistDatabase({
          ...database,
          transactions: database.transactions.filter((item) => item.id !== tx.id),
        });
        pushToast('success', 'تم حذف العملية وإعادة حساب الرصيد.');
      },
    });
  };

  // Settings & Backup handlers
  const handleSaveSettings = (nextSettings: LedgerSettings) => {
    if (!database) return;
    void persistDatabase({ ...database, settings: nextSettings });
    pushToast('success', 'تم حفظ إعدادات النشاط والتذكير.');
  };

  const handleCreateSnapshot = (reason: string) => {
    if (!database) return;
    void (async () => {
      const snaps = await createSnapshot(database, reason);
      setSnapshots(snaps);
      await refreshDiagnostics(database);
      pushToast('success', 'تم إنشاء نقطة استعادة جديدة بنجاح.');
    })();
  };

  const handleRestoreSnapshot = (snap: RecoverySnapshot) => {
    if (!database) return;
    setConfirmState({
      open: true,
      title: 'استعادة نسخة سابقة',
      description: `سيتم استرجاع بيانات الدفتر كما كانت في نقطة الاستعادة "${snap.reason}". سيتم حفظ الوضع الحالي كنقطة استعادة احتياطية قبل التغيير.`,
      confirmLabel: 'استعادة الآن',
      variant: 'primary',
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          const snaps = await createSnapshot(database, 'قبل استعادة نقطة سابقة');
          setSnapshots(snaps);
          await persistDatabase({
            ...snap.data,
            settings: { ...snap.data.settings, theme: database.settings.theme },
          });
          setSelectedContactId(null);
          pushToast('success', 'تمت استعادة نقطة الاستعادة بنجاح.');
        })();
      },
    });
  };

  const handleDeleteSnapshot = (id: string) => {
    void (async () => {
      const snaps = await deleteSnapshot(id);
      setSnapshots(snaps);
      if (database) await refreshDiagnostics(database);
      pushToast('info', 'تم حذف نقطة الاستعادة.');
    })();
  };

  const handleImportDatabase = (imported: LedgerDatabase, mode: 'replace' | 'merge') => {
    if (!database) return;
    void (async () => {
      const snaps = await createSnapshot(database, 'قبل استيراد نسخة احتياطية');
      setSnapshots(snaps);

      if (mode === 'replace') {
        const candidate: LedgerDatabase = {
          ...imported,
          settings: { ...imported.settings, theme: database.settings.theme },
        };
        const { repaired, report } = autoRepairDatabase(candidate);
        setHealthReport(report);
        await persistDatabase(repaired);
        setSelectedContactId(null);
        pushToast(
          'success',
          report.fixesApplied > 0
            ? `تم استيراد النسخة الاحتياطية مع إصلاح ${report.fixesApplied} ملاحظة تلقائياً.`
            : 'تم استيراد النسخة الاحتياطية واستبدال الدفتر بنجاح.',
        );
      } else {
        const contactMap = new Map(database.contacts.map((c) => [c.id, c]));
        for (const c of imported.contacts) {
          if (!contactMap.has(c.id)) contactMap.set(c.id, c);
        }
        const txMap = new Map(database.transactions.map((t) => [t.id, t]));
        for (const t of imported.transactions) {
          if (!txMap.has(t.id)) txMap.set(t.id, t);
        }
        const { repaired, report } = autoRepairDatabase({
          ...database,
          contacts: Array.from(contactMap.values()),
          transactions: Array.from(txMap.values()),
        });
        setHealthReport(report);
        await persistDatabase(repaired);
        pushToast('success', 'تم دمج بيانات النسخة الاحتياطية وفحص سلامتها بنجاح.');
      }
    })();
  };

  const handleRunIntegrityCheck = () => {
    if (!database) return;
    void (async () => {
      const { repaired, changed, report } = autoRepairDatabase(database);
      if (changed) {
        const snaps = await createSnapshot(database, 'قبل إصلاح سلامة البيانات');
        setSnapshots(snaps);
        await persistDatabase(repaired);
        setHealthReport(report);
        pushToast('info', report.summary);
      } else {
        // Force a fresh mirror sync check even when no data errors were found
        await persistDatabase({ ...database, lastSavedAt: new Date().toISOString() });
        setHealthReport(report);
        pushToast('success', 'الفحص التلقائي اكتمل: جميع الحسابات والعمليات سليمة والنسختان متطابقتان.');
      }
    })();
  };

  const handleClearErrorLog = () => {
    clearHandledErrors();
    setHandledErrors([]);
    pushToast('info', 'تم مسح سجل الأخطاء المعالجة.');
  };

  const handleRequestPersistentStorage = () => {
    if (!database) return;
    void (async () => {
      const granted = await requestPersistentStorage();
      await refreshDiagnostics(database);
      if (granted) {
        pushToast('success', 'تم تفعيل التخزين الدائم بنجاح — لن يقوم المتصفح بمسح البيانات تلقائياً.');
      } else {
        pushToast('info', 'لم يمنح المتصفح صلاحية التخزين الدائم حالياً. يمكنك الاحتفاظ بنسخة PDF احتياطية.');
      }
    })();
  };

  const handleSaveOpfsBackup = () => {
    if (!database) return;
    void (async () => {
      const ok = await saveOpfsBackup(database);
      if (ok) {
        pushToast('success', 'تم حفظ نسخة احتياطية خاصة داخل ملف OPFS على جهازك.');
      } else {
        pushToast('error', 'تعذر الحفظ في ملف OPFS على هذا المتصفح.');
      }
    })();
  };

  const handleRestoreOpfsBackup = () => {
    if (!database) return;
    void (async () => {
      const restored = await loadOpfsBackup();
      if (!restored) {
        pushToast('info', 'لا توجد نسخة OPFS محفوظة بعد.');
        return;
      }
      setConfirmState({
        open: true,
        title: 'استعادة من ملف OPFS الخاص',
        description: `تم العثور على نسخة محفوظة تحتوي على ${restored.contacts.length} حساب و ${restored.transactions.length} عملية. هل تريد استعادتها؟`,
        confirmLabel: 'استعادة الآن',
        variant: 'primary',
        onConfirm: () => {
          setConfirmState(null);
          void (async () => {
            const snaps = await createSnapshot(database, 'قبل الاستعادة من OPFS');
            setSnapshots(snaps);
            await persistDatabase({
              ...restored,
              settings: { ...restored.settings, theme: database.settings.theme },
            });
            setSelectedContactId(null);
            pushToast('success', 'تمت الاستعادة من ملف OPFS بنجاح.');
          })();
        },
      });
    })();
  };

  const handleLoadSampleData = () => {
    if (!database) return;
    setConfirmState({
      open: true,
      title: 'تحميل بيانات تجريبية',
      description: 'سيتم استبدال السجلات الحالية بأمثلة توضيحية عربية (بعد حفظ نسخة استعادة تلقائية).',
      confirmLabel: 'تحميل الأمثلة',
      variant: 'primary',
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          const snaps = await createSnapshot(database, 'قبل تحميل البيانات التجريبية');
          setSnapshots(snaps);
          await persistDatabase(createSampleDatabase(database.settings));
          setSelectedContactId(null);
          setActivePage('dashboard');
          pushToast('success', 'تم تحميل البيانات التجريبية بنجاح.');
        })();
      },
    });
  };

  const handleClearAllData = () => {
    if (!database) return;
    setConfirmState({
      open: true,
      title: 'مسح جميع السجلات',
      description: 'سيتم حذف جميع العملاء والعمليات نهائياً للبدء بدفتر فارغ تماماً. سيتم حفظ نقطة استعادة تلقائياً قبل المسح.',
      confirmLabel: 'مسح الكل',
      variant: 'danger',
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          const snaps = await createSnapshot(database, 'قبل مسح جميع السجلات');
          setSnapshots(snaps);
          await persistDatabase({
            schemaVersion: 2,
            contacts: [],
            transactions: [],
            settings: database.settings ?? DEFAULT_SETTINGS,
            lastSavedAt: new Date().toISOString(),
            initialized: true,
          });
          setSelectedContactId(null);
          setActivePage('dashboard');
          pushToast('success', 'تم تفريغ الدفتر وحفظ نسخة استعادة احتياطية.');
        })();
      },
    });
  };

  const isDeveloperSession = authState.loggedIn && authState.sessionRole === 'developer';

  const activeMerchant = useMemo(() => {
    if (!authState.loggedIn || authState.sessionRole !== 'merchant' || !authState.activeMerchantId) {
      return null;
    }
    return authState.merchants.find((m) => m.id === authState.activeMerchantId) ?? null;
  }, [authState]);

  const effectiveReminderSettings = useMemo(() => {
    if (!database) return null;
    const linkedCard =
      activeMerchant?.mastercardNumber?.trim() || authState.mastercardNumber?.trim() || '';
    if (!linkedCard) return database.settings;
    return { ...database.settings, mastercardNumber: linkedCard };
  }, [database, activeMerchant, authState.mastercardNumber]);

  const securityScopeKey = useMemo(() => {
    if (authState.sessionRole === 'developer') return 'developer';
    return authState.activeMerchantId ?? 'primary';
  }, [authState.sessionRole, authState.activeMerchantId]);

  useEffect(() => {
    setSecurityConfig(loadSecurityConfig(securityScopeKey));
  }, [securityScopeKey]);

  const handleUpdateSecurityConfig = useCallback(
    (next: SecurityConfig) => {
      const saved = saveSecurityConfig(securityScopeKey, next);
      setSecurityConfig(saved);
    },
    [securityScopeKey],
  );

  useEffect(() => {
    if (!isDeveloperSession && activePage === 'settings') {
      setActivePage('dashboard');
    }
  }, [isDeveloperSession, activePage]);

  const navItems: { id: ActivePage; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
    {
      id: 'contacts',
      label: 'الحسابات والعملاء',
      icon: Users,
      count: overdueCount > 0 ? overdueCount : undefined,
    },
    { id: 'transactions', label: 'سجل العمليات', icon: ReceiptText },
    { id: 'reports', label: 'التقارير والتحليلات', icon: BarChart3 },
    { id: 'security', label: 'الحماية والأمان', icon: ShieldCheck },
    ...(isDeveloperSession
      ? [{ id: 'settings' as const, label: 'التخزين والإعدادات', icon: Settings }]
      : []),
  ];

  if (loading || !database || !firebaseAuthReady) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-[#f7f5ef] dark:bg-navy-950">
        <div className="text-center space-y-4">
          <BrandLogo size="xl" className="mx-auto" />
          <div className="space-y-1">
            <p className="font-display text-lg font-bold text-navy-900 dark:text-gold-300">
              دفتر الديون الذكي
            </p>
            <p className="text-xs font-medium text-slate-600 dark:text-[#96a7b9]">
              جاري تحميل قاعدة البيانات والمصادقة...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!authState.loggedIn && !firebaseUser) {
    return (
      <>
        <LoginView
          authState={authState}
          businessName={database.settings.businessName}
          theme={currentTheme}
          onToggleTheme={handleToggleTheme}
          onAuthChange={setAuthState}
          onLoginSuccess={(isFirstSetup, role, merchantName) => {
            setAppUnlocked(false);
            setPendingVerification(null);
            const cleanName = merchantName?.trim();
            pushToast(
              'success',
              role === 'developer'
                ? 'مرحباً بك في وضع المطور للبرمجيات — واجهة الإعدادات متاحة الآن.'
                : isFirstSetup
                  ? 'تم حفظ بيانات الدخول داخل التطبيق وتسجيل دخولك بنجاح.'
                  : cleanName
                    ? `مرحباً بعودتك، ${cleanName}! تم تسجيل الدخول بنجاح.`
                    : 'مرحباً بعودتك! تم تسجيل الدخول بنجاح.',
            );
          }}
          onNotify={(type, message) => pushToast(type, message)}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  return (
    <div className="min-h-dvh w-full flex bg-[#f7f5ef] dark:bg-navy-950 text-navy-900 dark:text-[#f4f1e8]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:right-0 bg-white dark:bg-navy-900 border-l border-[#e4decf] dark:border-navy-800 z-30">
        <div className="h-[72px] px-5 flex items-center gap-3 border-b border-[#e4decf] dark:border-navy-800 shrink-0">
          <BrandLogo size="md" />
          <div className="min-w-0">
            <span className="block font-display font-bold text-[15px] text-navy-900 dark:text-gold-200 whitespace-nowrap leading-tight">
              دفتر الديون الذكي
            </span>
            {activeMerchant?.name?.trim() && (
              <span className="block text-[11px] font-medium text-gold-700 dark:text-gold-400 truncate mt-0.5">
                {activeMerchant.name.trim()}
              </span>
            )}
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="القائمة الرئيسية">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-gold-500/15 dark:bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/35'
                    : 'text-slate-600 dark:text-[#96a7b9] hover:bg-slate-100 dark:hover:bg-navy-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.count !== undefined && (
                  <span className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#e4decf] dark:border-navy-800 space-y-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingContact(null);
              setTxModalState({ open: true, type: 'debit', contactId: selectedContactId });
            }}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            تسجيل عملية سريعة
          </button>

          {isDeveloperSession && (
            <button
              type="button"
              onClick={() => navigate('settings')}
              className={`w-full flex items-center justify-between px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                cloudStatus === 'synced'
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60'
                  : cloudStatus === 'syncing' || cloudStatus === 'checking'
                    ? 'bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/30'
                    : cloudStatus === 'error' || cloudStatus === 'needs_reauth' || cloudStatus === 'offline'
                      ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60'
                      : 'text-slate-600 dark:text-[#96a7b9] hover:bg-slate-100 dark:hover:bg-navy-800'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                {cloudStatus === 'syncing' || cloudStatus === 'checking' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : cloudStatus === 'disconnected' || cloudStatus === 'offline' ? (
                  <CloudOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {cloudStatus === 'synced'
                    ? autoSyncEnabled && !awaitingInitialChoice
                      ? `Drive · ${nextSyncSeconds}ث`
                      : 'Drive متصل'
                    : cloudStatus === 'syncing'
                      ? 'جارٍ النسخ...'
                      : cloudStatus === 'checking'
                        ? 'فحص Drive...'
                        : cloudStatus === 'ready'
                          ? 'تأكيد Drive'
                          : cloudStatus === 'needs_reauth'
                            ? 'أعد ربط Drive'
                            : cloudStatus === 'offline'
                              ? 'دون إنترنت'
                              : cloudStatus === 'error'
                                ? 'خطأ في Drive'
                                : 'النسخ السحابي'}
                </span>
              </span>
            </button>
          )}

          <div
            className="grid grid-cols-2 gap-1.5"
            role="group"
            aria-label="تبديل العملة السريع"
          >
            {CURRENCIES.filter((c) => c.primary).map((c) => {
              const active = database.settings.currencyCode === c.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => handleQuickCurrencySwitch(c.code)}
                  aria-pressed={active}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-gold-500/15 border-gold-500/50 text-gold-700 dark:text-gold-300'
                      : 'bg-[#f7f5ef] dark:bg-navy-850 border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#96a7b9] hover:border-gold-500/40'
                  }`}
                >
                  {c.code === 'IQD' ? 'د.ع عراقي' : '$ دولار'}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleToggleTheme}
            className="w-full flex items-center justify-between px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-[#96a7b9] hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
          >
            <span>المظهر</span>
            <span className="inline-flex items-center gap-1.5 text-navy-900 dark:text-[#e8e3d5]">
              {currentTheme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" /> فاتح
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" /> داكن
                </>
              )}
            </span>
          </button>

          {activeMerchant && (
            <div className="px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-gold-500/30 flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-gold-500/15 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
                <Store className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-navy-900 dark:text-[#f4f1e8] truncate">
                  {activeMerchant.name || 'حساب التاجر'}
                </p>
                <p className="text-[10px] font-mono text-slate-500 dark:text-[#8ea0b3] truncate" dir="ltr">
                  {activeMerchant.phone}
                </p>
              </div>
            </div>
          )}

          {firebaseUser && (
            <div className="px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800 flex items-center gap-2 min-w-0">
              {firebaseUser.photoURL && (
                <img
                  src={firebaseUser.photoURL}
                  alt=""
                  className="w-6 h-6 rounded-full shrink-0 object-cover"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-navy-900 dark:text-[#f4f1e8] truncate">
                  {firebaseUser.displayName || 'حساب Google'}
                </p>
                {firebaseUser.email && (
                  <p className="text-[10px] text-slate-500 dark:text-[#8ea0b3] truncate" dir="ltr">
                    {firebaseUser.email}
                  </p>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setAppUnlocked(false);
              setPendingVerification(null);
              setAuthState((prev) => logoutApp(prev));
              if (firebaseUser) {
                clearDriveAccessToken();
                void signOutFirebase().catch(() => {});
              }
              pushToast('info', 'تم قفل التطبيق وتسجيل الخروج. بياناتك محفوظة بأمان.');
            }}
            className="w-full flex items-center justify-between px-3.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/35 transition-colors"
          >
            <span>قفل التطبيق / خروج</span>
            <LogOut className="w-3.5 h-3.5" />
          </button>

          <p className="pt-1 text-center text-[10px] font-medium text-slate-400 dark:text-[#6f8399]">
            تطوير: المطور للبرمجيات
          </p>
        </div>
      </aside>

      {/* Mobile slide-over menu */}
      {mobileMenuOpen && (
        <div
          className="animate-backdrop-enter no-print lg:hidden fixed inset-0 z-50 flex bg-[#040a12]/70 backdrop-blur-[2px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="animate-drawer-enter w-72 max-w-[82vw] bg-white dark:bg-navy-900 h-full border-l border-[#e4decf] dark:border-navy-800 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#e4decf] dark:border-navy-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo size="sm" />
                <span className="font-display font-bold text-base text-navy-900 dark:text-gold-200 truncate">
                  دفتر الديون الذكي
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="إغلاق القائمة"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-gold-500/15 dark:bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/35'
                        : 'text-slate-600 dark:text-[#96a7b9] hover:bg-slate-100 dark:hover:bg-navy-800'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.count !== undefined && (
                      <span className="text-xs font-mono text-amber-700 dark:text-amber-400">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#e4decf] dark:border-navy-800 space-y-2">
              <div
                className="grid grid-cols-2 gap-1.5"
                role="group"
                aria-label="تبديل العملة السريع"
              >
                {CURRENCIES.filter((c) => c.primary).map((c) => {
                  const active = database.settings.currencyCode === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => handleQuickCurrencySwitch(c.code)}
                      aria-pressed={active}
                      className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-gold-500/15 border-gold-500/50 text-gold-700 dark:text-gold-300'
                          : 'bg-[#f7f5ef] dark:bg-navy-850 border-[#e4decf] dark:border-navy-700 text-slate-600 dark:text-[#96a7b9]'
                      }`}
                    >
                      {c.code === 'IQD' ? 'د.ع عراقي' : '$ دولار'}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleToggleTheme}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium text-navy-800 dark:text-[#dfd9c8] bg-slate-100 dark:bg-navy-850"
              >
                <span>تبديل المظهر</span>
                {currentTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              {activeMerchant && (
                <div className="px-3.5 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-gold-500/30 flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-md bg-gold-500/15 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
                    <Store className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-navy-900 dark:text-[#f4f1e8] truncate">
                      {activeMerchant.name || 'حساب التاجر'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-[#8ea0b3] truncate" dir="ltr">
                      {activeMerchant.phone}
                    </p>
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAuthState((prev) => logoutApp(prev));
                  if (firebaseUser) {
                    clearDriveAccessToken();
                    void signOutFirebase().catch(() => {});
                  }
                  pushToast('info', 'تم قفل التطبيق وتسجيل الخروج. بياناتك محفوظة بأمان.');
                }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30"
              >
                <span>قفل التطبيق / خروج</span>
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:mr-64 flex flex-col min-w-0 min-h-dvh w-full">
        {/* Compact mobile top bar */}
        <header className="no-print lg:hidden sticky top-0 z-20 pt-[env(safe-area-inset-top)] min-h-14 px-4 bg-white/95 dark:bg-navy-900/95 backdrop-blur border-b border-[#e4decf] dark:border-navy-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="p-2 -mr-2 rounded-lg text-slate-600 dark:text-[#b4c0ce] hover:bg-slate-100 dark:hover:bg-navy-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <span className="block font-display font-bold text-sm sm:text-base text-navy-900 dark:text-gold-200 truncate leading-tight">
                دفتر الديون الذكي
              </span>
              {activeMerchant?.name?.trim() && (
                <span className="block text-[11px] font-medium text-gold-700 dark:text-gold-400 truncate leading-tight">
                  {activeMerchant.name.trim()}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDeveloperSession && (
              <button
                type="button"
                onClick={() => navigate('settings')}
                aria-label="حالة المزامنة السحابية"
                className={`p-2 rounded-lg border transition-colors ${
                  cloudStatus === 'synced'
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : cloudStatus === 'syncing' || cloudStatus === 'checking'
                      ? 'bg-gold-500/15 border-gold-500/35 text-gold-700 dark:text-gold-300'
                      : cloudStatus === 'error' || cloudStatus === 'needs_reauth' || cloudStatus === 'offline'
                        ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                        : 'border-[#e4decf] dark:border-navy-700 text-slate-500 dark:text-[#96a7b9]'
                }`}
              >
                {cloudStatus === 'syncing' || cloudStatus === 'checking' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : cloudStatus === 'disconnected' || cloudStatus === 'offline' ? (
                  <CloudOff className="w-4 h-4" />
                ) : (
                  <Cloud className="w-4 h-4" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTxModalState({ open: true, type: 'debit', contactId: selectedContactId })}
              className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              عملية جديدة
            </button>
          </div>
        </header>

        <main className="flex-1 w-full p-4 sm:p-6 lg:p-8 pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-8">
          <div
            key={selectedSummary ? `contact-${selectedSummary.contact.id}` : activePage}
            className="animate-view-enter"
          >
          {selectedSummary ? (
            <ContactDetailView
              summary={selectedSummary}
              transactions={selectedTransactions}
              settings={database.settings}
              onBack={() => setSelectedContactId(null)}
              onEditContact={() =>
                runProtectedAction(
                  'edit_contact',
                  'التحقق قبل تعديل العميل',
                  `أدخل بصمة الإصبع أو كلمة مرور الحماية لتعديل بيانات "${selectedSummary.contact.name}"`,
                  () => {
                    setEditingContact(selectedSummary.contact);
                    setContactModalOpen(true);
                  },
                )
              }
              onDeleteContact={() => handleRequestDeleteContact(selectedSummary.contact)}
              onAddTransaction={(type, defaultAmount, defaultDesc, operationKind) =>
                setTxModalState({
                  open: true,
                  contactId: selectedSummary.contact.id,
                  type,
                  operationKind,
                  amount: defaultAmount,
                  description: defaultDesc,
                })
              }
              onEditTransaction={(tx) => setTxModalState({ open: true, editing: tx })}
              onDeleteTransaction={handleRequestDeleteTransaction}
              onOpenReminder={() => setReminderState({ summary: selectedSummary })}
            />
          ) : activePage === 'dashboard' ? (
            <DashboardView
              summaries={summaries}
              contacts={database.contacts}
              transactions={database.transactions}
              settings={database.settings}
              merchantName={activeMerchant?.name}
              onAddContact={() => {
                setEditingContact(null);
                setContactModalOpen(true);
              }}
              onAddTransaction={(type = 'debit', contactId) =>
                setTxModalState({ open: true, type, contactId })
              }
              onOpenContact={(id) => {
                setSelectedContactId(id);
                setActivePage('contacts');
              }}
              onOpenReminder={(s) => setReminderState({ summary: s })}
              onNavigateContacts={(f) => navigateContactsWithFilter(f)}
              onNavigateTransactions={() => navigate('transactions')}
            />
          ) : activePage === 'contacts' ? (
            <ContactsView
              key={contactsViewKey}
              summaries={summaries}
              settings={database.settings}
              initialFilter={contactsInitialFilter}
              isExportingZip={isExportingClientsZip}
              lastZipUpdatedAt={clientsZipMeta?.updatedAt ?? null}
              onExportClientsZip={handleExportClientsZip}
              onAddContact={() => {
                setEditingContact(null);
                setContactModalOpen(true);
              }}
              onOpenContact={(id) => setSelectedContactId(id)}
              onQuickTransaction={(contactId, type) =>
                setTxModalState({ open: true, contactId, type })
              }
              onOpenReminder={(s) => setReminderState({ summary: s })}
            />
          ) : activePage === 'transactions' ? (
            <TransactionsView
              transactions={database.transactions}
              contacts={database.contacts}
              settings={database.settings}
              onAddTransaction={(type = 'debit') => setTxModalState({ open: true, type })}
              onEditTransaction={(tx) => setTxModalState({ open: true, editing: tx })}
              onDeleteTransaction={handleRequestDeleteTransaction}
              onOpenContact={(id) => {
                setSelectedContactId(id);
                setActivePage('contacts');
              }}
            />
          ) : activePage === 'reports' ? (
            <ReportsView
              summaries={summaries}
              transactions={database.transactions}
              settings={database.settings}
              onOpenContact={(id) => {
                setSelectedContactId(id);
                setActivePage('contacts');
              }}
            />
          ) : activePage === 'security' ? (
            <SecurityView
              config={securityConfig}
              merchantName={activeMerchant?.name}
              onUpdateConfig={handleUpdateSecurityConfig}
              onRequireVerification={(desc, onVerified) => {
                setPendingVerification({
                  title: 'التحقق من الهوية',
                  description: desc,
                  onVerified,
                });
              }}
              onLockNow={() => {
                setAppUnlocked(false);
                pushToast('info', 'تم قفل التطبيق بالحماية.');
              }}
              onNotify={(type, message) => pushToast(type, message)}
            />
          ) : isDeveloperSession ? (
            <SettingsBackupView
              database={database}
              diagnostics={diagnostics}
              healthReport={healthReport}
              handledErrors={handledErrors}
              snapshots={snapshots}
              cloud={cloudUIState}
              onCloudConnect={handleCloudConnect}
              onCloudDisconnect={handleCloudDisconnect}
              onCloudToggleAutoSync={handleCloudToggleAutoSync}
              onCloudSyncNow={() => void performCloudUpload(true)}
              onCloudRequestRestore={() => void handleCloudRequestRestore()}
              onCloudConfirmInitialUpload={handleCloudConfirmInitialUpload}
              onSaveSettings={handleSaveSettings}
              onCreateSnapshot={handleCreateSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onImportDatabase={handleImportDatabase}
              onRunIntegrityCheck={handleRunIntegrityCheck}
              onClearErrorLog={handleClearErrorLog}
              onRequestPersistentStorage={handleRequestPersistentStorage}
              onSaveOpfsBackup={handleSaveOpfsBackup}
              onRestoreOpfsBackup={handleRestoreOpfsBackup}
              onLoadSampleData={handleLoadSampleData}
              onClearAllData={handleClearAllData}
              authState={authState}
              onAuthChange={setAuthState}
              onNotify={(type, message) => pushToast(type, message)}
            />
          ) : (
            <DashboardView
              summaries={summaries}
              contacts={database.contacts}
              transactions={database.transactions}
              settings={database.settings}
              merchantName={activeMerchant?.name}
              onAddContact={() => {
                setEditingContact(null);
                setContactModalOpen(true);
              }}
              onAddTransaction={(type = 'debit', contactId) =>
                setTxModalState({ open: true, type, contactId })
              }
              onOpenContact={(id) => {
                setSelectedContactId(id);
                setActivePage('contacts');
              }}
              onOpenReminder={(s) => setReminderState({ summary: s })}
              onNavigateContacts={(f) => navigateContactsWithFilter(f)}
              onNavigateTransactions={() => navigate('transactions')}
            />
          )}
          </div>
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav
        className={`no-print lg:hidden fixed bottom-0 inset-x-0 z-20 h-[calc(3.5rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-white/95 dark:bg-navy-900/95 backdrop-blur border-t border-[#e4decf] dark:border-navy-800 grid ${
          isDeveloperSession ? 'grid-cols-6' : 'grid-cols-5'
        }`}
        aria-label="التنقل السفلي"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          const shortLabel =
            item.id === 'dashboard'
              ? 'الرئيسية'
              : item.id === 'contacts'
                ? 'الحسابات'
                : item.id === 'transactions'
                  ? 'العمليات'
                  : item.id === 'reports'
                    ? 'التقارير'
                    : item.id === 'security'
                      ? 'الحماية'
                      : 'الإعدادات';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 ${
                isDeveloperSession ? 'text-[10px]' : 'text-[11px]'
              } font-medium transition-colors ${
                isActive
                  ? 'text-gold-700 dark:text-gold-300'
                  : 'text-slate-500 dark:text-[#8ea0b3]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full px-1">{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <ContactModal
        open={contactModalOpen}
        editingContact={editingContact}
        currencySymbol={database.settings.currencySymbol}
        onClose={() => {
          setContactModalOpen(false);
          setEditingContact(null);
        }}
        onSave={handleSaveContact}
      />

      <TransactionModal
        open={txModalState.open}
        contacts={database.contacts}
        defaultContactId={txModalState.contactId}
        defaultType={txModalState.type}
        defaultOperationKind={txModalState.operationKind}
        defaultAmount={txModalState.amount}
        defaultDescription={txModalState.description}
        editingTransaction={txModalState.editing}
        currencySymbol={database.settings.currencySymbol}
        defaultDueDays={database.settings.defaultDueDays}
        onClose={() => setTxModalState({ open: false })}
        onSave={handleSaveTransaction}
        onSaveInstallments={handleSaveInstallments}
      />

      <ReminderModal
        state={reminderState}
        contactTransactions={
          reminderState
            ? database.transactions.filter((tx) => tx.contactId === reminderState.summary.contact.id)
            : []
        }
        settings={effectiveReminderSettings ?? database.settings}
        onClose={() => setReminderState(null)}
        onCopied={() => pushToast('success', 'تم نسخ نص الإشعار إلى الحافظة.')}
      />

      {confirmState && (
        <ConfirmModal
          open={confirmState.open}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          variant={confirmState.variant}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      <SecurityPromptModal
        open={isActionProtected(securityConfig, 'app_open') && !appUnlocked}
        mode="lock"
        config={securityConfig}
        title="فتح التطبيق"
        description="تحقق ببصمة الإصبع أو كلمة مرور الحماية للمتابعة"
        merchantName={activeMerchant?.name}
        onSuccess={() => {
          setAppUnlocked(true);
          pushToast('success', 'تم التحقق وفتح التطبيق بنجاح.');
        }}
        onLogout={() => {
          setAppUnlocked(false);
          setPendingVerification(null);
          setAuthState((prev) => logoutApp(prev));
          if (firebaseUser) {
            clearDriveAccessToken();
            void signOutFirebase().catch(() => {});
          }
          pushToast('info', 'تم تسجيل الخروج والعودة إلى شاشة الدخول.');
        }}
      />

      <SecurityPromptModal
        open={Boolean(pendingVerification)}
        mode="modal"
        config={securityConfig}
        title={pendingVerification?.title ?? 'التحقق الأمني'}
        description={pendingVerification?.description}
        onSuccess={() => {
          const action = pendingVerification?.onVerified;
          setPendingVerification(null);
          action?.();
        }}
        onCancel={() => setPendingVerification(null)}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
