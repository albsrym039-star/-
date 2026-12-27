import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  Lock,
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
  Wrench,
  X,
} from 'lucide-react';
import type {
  ActivePage,
  Contact,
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
  createEmptyDatabase,
  createSnapshot,
  deleteSnapshot,
  loadEmbeddedVault,
  loadLedgerDatabase,
  loadOpfsBackup,
  loadSnapshots,
  requestPersistentStorage,
  runStorageDiagnostics,
  saveEmbeddedVault,
  saveLedgerDatabase,
  saveOpfsBackup,
  subscribeToCrossTabUpdates,
} from './lib/storage';
import { computeLedgerChecksum } from './lib/embeddedVault';
import {
  fetchLatestBackupFromTelegram,
  loadTelegramBackupConfig,
  saveTelegramBackupConfig,
  shouldRunAutoTelegramBackup,
  uploadBackupToTelegram,
} from './lib/telegramBackup';
import {
  autoRepairDatabase,
  clearHandledErrors,
  installGlobalErrorHandlers,
  loadHandledErrors,
  loadLastHealthReport,
  recordHandledError,
  type HandledErrorEvent,
  type SystemHealthReport,
} from './lib/systemHealth';
import {
  loadClientsZipMeta,
  triggerZipDownload,
  type ClientsZipMeta,
} from './lib/clientsZipMeta';
import { DashboardView } from './components/DashboardView';
import { BrandLogo } from './components/BrandLogo';
import type { BalanceFilter } from './components/ContactsView';

const ContactsView = lazy(() =>
  import('./components/ContactsView').then((m) => ({ default: m.ContactsView })),
);
const ContactDetailView = lazy(() =>
  import('./components/ContactDetailView').then((m) => ({ default: m.ContactDetailView })),
);
const TransactionsView = lazy(() =>
  import('./components/TransactionsView').then((m) => ({ default: m.TransactionsView })),
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView })),
);
const SettingsBackupView = lazy(() =>
  import('./components/SettingsBackupView').then((m) => ({ default: m.SettingsBackupView })),
);
import { ContactModal, type ContactModalSubmitData } from './components/ContactModal';
import {
  clearContactPickerDraft,
  consumeContactPickerDraft,
  saveContactPickerDraft,
  type ContactFormDraftFields,
} from './lib/contactPickerDraft';
import {
  TransactionModal,
  type InstallmentPlanInput,
  type SingleTransactionInput,
} from './components/TransactionModal';
import { ReminderModal, type ReminderModalState } from './components/ReminderModal';
import { ConfirmModal } from './components/ConfirmModal';
import { ToastContainer, type ToastMessage, type ToastType } from './components/Toast';
import { LoginView } from './components/LoginView';
const SecurityView = lazy(() =>
  import('./components/SecurityView').then((m) => ({ default: m.SecurityView })),
);
import { SecurityPromptModal } from './components/SecurityPromptModal';
import { DemoUpgradeModal } from './components/DemoUpgradeModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PWAStatusBanner } from './components/PWAStatusBanner';
import {
  BUILT_IN_APP_VERSION,
  hasNewerAppVersion,
  loadSeenVersionState,
  saveSeenVersionState,
} from './lib/appVersion';
import {
  hasLegacyPlaintextDeveloperAuth,
  loadAppAuthState,
  logoutApp,
  migrateLegacyDeveloperAuth,
  saveAppAuthState,
  updateApkDownloadUrl,
  updateMerchantCloudMeta,
  type AppAuthState,
  type DeveloperSecretPayload,
} from './lib/appAuth';
import {
  isActionProtected,
  loadSecurityConfig,
  saveSecurityConfig,
  type SecurityAction,
  type SecurityConfig,
} from './lib/securityLock';
import {
  isDeveloperFirebaseUser,
  merchantDb,
  signOutDeveloperFirebase,
  signOutMerchantFirebase,
  subscribeToFirebaseAuth,
  subscribeToMerchantFirebaseAuth,
  testFirestoreConnection,
} from './lib/firebase';
import {
  isPermissionDeniedError,
  loadCachedGlobalAppConfig,
  loadMerchantLedgerFromFirestore,
  mergeCloudLedgerIntoLocal,
  subscribeToGlobalAppConfig,
  subscribeToMerchantProfile,
  syncMerchantLedgerDiffToFirestore,
  type AppGlobalConfig,
} from './lib/merchantCloudDb';

const LOGIN_THEME_PREF_KEY = 'smart_debt_login_theme_v1';
const DEMO_SCOPE_KEY = 'demo_trial';
const DEMO_MAX_CONTACTS = 2;

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

function ViewLoadingFallback() {
  return (
    <div className="min-h-[42vh] w-full flex flex-col items-center justify-center gap-3 py-12 text-slate-500 dark:text-[#96a7b9]">
      <Loader2 className="w-6 h-6 animate-spin text-gold-600 dark:text-gold-400" />
      <p className="text-xs font-medium">جاري فتح الصفحة...</p>
    </div>
  );
}

export default function App() {
  const [authState, setAuthState] = useState<AppAuthState>(() => loadAppAuthState());
  const [devSession, setDevSession] = useState<DeveloperSecretPayload | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [merchantFirebaseUser, setMerchantFirebaseUser] = useState<User | null>(null);
  const [merchantCloudStatus, setMerchantCloudStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'offline' | 'error'
  >('idle');
  const [globalConfig, setGlobalConfig] = useState<AppGlobalConfig>(() =>
    loadCachedGlobalAppConfig(),
  );
  const [dismissedAnnouncementRev, setDismissedAnnouncementRev] = useState<number>(() => {
    try {
      return Number(window.localStorage.getItem('smart_debt_dismissed_rev_v1') || '0') || 0;
    } catch {
      return 0;
    }
  });
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [isDemoSession, setIsDemoSession] = useState(false);
  const [demoLockModal, setDemoLockModal] = useState<{
    title: string;
    description: string;
  } | null>(null);

  // Automatically encrypt legacy plaintext developer credentials on startup.
  useEffect(() => {
    if (!hasLegacyPlaintextDeveloperAuth(authState)) return;
    let cancelled = false;
    void migrateLegacyDeveloperAuth(authState).then((migrated) => {
      if (!cancelled && migrated) {
        setAuthState(migrated);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authState]);

  const activeScopeKey = useMemo(() => {
    if (isDemoSession) return DEMO_SCOPE_KEY;
    if (isDeveloperFirebaseUser(firebaseUser)) return 'developer';
    return authState.activeMerchantId ?? 'primary';
  }, [authState.activeMerchantId, firebaseUser, isDemoSession]);

  const activeMerchant = useMemo(() => {
    if (
      isDemoSession ||
      !authState.loggedIn ||
      authState.sessionRole !== 'merchant' ||
      !authState.activeMerchantId
    ) {
      return null;
    }
    return authState.merchants.find((m) => m.id === authState.activeMerchantId) ?? null;
  }, [authState, isDemoSession]);

  const isAuthenticated =
    isDemoSession ||
    (authState.loggedIn && authState.sessionRole === 'merchant') ||
    isDeveloperFirebaseUser(firebaseUser);

  const [loginTheme, setLoginTheme] = useState<'dark' | 'light'>(() => {
    try {
      return window.localStorage.getItem(LOGIN_THEME_PREF_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [database, setDatabase] = useState<LedgerDatabase | null>(null);
  const [loadedScopeKey, setLoadedScopeKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [snapshots, setSnapshots] = useState<RecoverySnapshot[]>([]);
  const [diagnostics, setDiagnostics] = useState<StorageDiagnostics | null>(null);
  const [healthReport, setHealthReport] = useState<SystemHealthReport | null>(() =>
    loadLastHealthReport(activeScopeKey),
  );
  const [handledErrors, setHandledErrors] = useState<HandledErrorEvent[]>(() =>
    loadHandledErrors(),
  );
  const [clientsZipMeta, setClientsZipMeta] = useState<ClientsZipMeta | null>(() =>
    loadClientsZipMeta(activeScopeKey),
  );
  const [isExportingClientsZip, setIsExportingClientsZip] = useState(false);

  const [securityConfig, setSecurityConfig] = useState<SecurityConfig>(() =>
    loadSecurityConfig(activeScopeKey),
  );
  const [appUnlocked, setAppUnlocked] = useState(false);
  const [pendingVerification, setPendingVerification] = useState<{
    title: string;
    description: string;
    onVerified: () => void;
  } | null>(null);

  const [activePage, setActivePage] = useState<ActivePage>(() => {
    try {
      const page = new URLSearchParams(window.location.search).get('page');
      if (page === 'contacts' || page === 'transactions' || page === 'reports' || page === 'security') {
        return page;
      }
    } catch {
      // ignore invalid URL context
    }
    return 'dashboard';
  });
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [contactsInitialFilter, setContactsInitialFilter] = useState<BalanceFilter>('all');
  const [contactsViewKey, setContactsViewKey] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [contactModalDraft, setContactModalDraft] = useState<ContactFormDraftFields | null>(null);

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
    requireText?: string;
    requireTextLabel?: string;
    onConfirm: () => void;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const databaseRef = useRef<LedgerDatabase | null>(null);
  const activeScopeRef = useRef(activeScopeKey);
  const activePageRef = useRef<ActivePage>(activePage);
  const prevScopeRef = useRef<string | null>(null);
  const zipRefreshTimerRef = useRef<number | null>(null);
  const telegramAutoBackupBusyRef = useRef(false);
  const telegramSyncTimerRef = useRef<number | null>(null);
  const telegramStartupCheckedScopeRef = useRef<string | null>(null);
  const zipIdleHandleRef = useRef<number | null>(null);
  const isGeneratingZipBgRef = useRef(false);
  const toastTimersRef = useRef<Set<number>>(new Set());
  const lastCloudSnapshotRef = useRef<LedgerDatabase | null>(null);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const hydratedCloudKeyRef = useRef<string | null>(null);
  const activeMerchantRef = useRef(activeMerchant);
  const merchantFirebaseUserRef = useRef(merchantFirebaseUser);
  const isDemoSessionRef = useRef(isDemoSession);

  activeScopeRef.current = activeScopeKey;
  activePageRef.current = activePage;
  activeMerchantRef.current = activeMerchant;
  merchantFirebaseUserRef.current = merchantFirebaseUser;
  isDemoSessionRef.current = isDemoSession;

  useEffect(() => {
    databaseRef.current = database;
  }, [database]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const pushToast = useCallback((type: ToastType, text: string) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(timerId);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
    toastTimersRef.current.add(timerId);
  }, []);

  const openDemoLock = useCallback((title: string, description: string) => {
    setDemoLockModal({ title, description });
  }, []);

  const refreshDiagnostics = useCallback(async (db: LedgerDatabase, scope?: string) => {
    const targetScope = scope ?? activeScopeRef.current;
    const diag = await runStorageDiagnostics(db, targetScope);
    if (activeScopeRef.current === targetScope) {
      setDiagnostics(diag);
    }
  }, []);

  const resetWorkspaceUiState = useCallback(() => {
    if (zipRefreshTimerRef.current !== null) {
      window.clearTimeout(zipRefreshTimerRef.current);
      zipRefreshTimerRef.current = null;
    }
    if (telegramSyncTimerRef.current !== null) {
      window.clearTimeout(telegramSyncTimerRef.current);
      telegramSyncTimerRef.current = null;
    }
    telegramStartupCheckedScopeRef.current = null;
    const idleWin = window as IdleWindow;
    if (zipIdleHandleRef.current !== null && idleWin.cancelIdleCallback) {
      idleWin.cancelIdleCallback(zipIdleHandleRef.current);
      zipIdleHandleRef.current = null;
    }
    setActivePage('dashboard');
    setSelectedContactId(null);
    setContactsInitialFilter('all');
    setMobileMenuOpen(false);
    setContactModalOpen(false);
    setEditingContact(null);
    setContactModalDraft(null);
    setTxModalState({ open: false });
    setReminderState(null);
    setConfirmState(null);
    setAppUnlocked(false);
    setPendingVerification(null);
  }, []);

  // Load isolated merchant database whenever an authenticated session starts or switches scope
  useEffect(() => {
    if (!firebaseAuthReady) return;
    if (!isAuthenticated) {
      if (prevScopeRef.current !== null) {
        prevScopeRef.current = null;
        resetWorkspaceUiState();
      }
      setDatabase(null);
      databaseRef.current = null;
      setLoadedScopeKey(null);
      setSnapshots([]);
      setDiagnostics(null);
      setLoading(false);
      return;
    }

    const scope = activeScopeKey;
    if (prevScopeRef.current !== null && prevScopeRef.current !== scope) {
      resetWorkspaceUiState();
    }
    prevScopeRef.current = scope;

    let active = true;
    setLoading(true);
    setLoadedScopeKey(null);
    setDatabase(null);
    databaseRef.current = null;
    setSnapshots([]);
    setDiagnostics(null);
    setHealthReport(loadLastHealthReport(scope));
    setClientsZipMeta(loadClientsZipMeta(scope));

    const oldestMerchantId =
      authState.merchants.length > 0
        ? authState.merchants[authState.merchants.length - 1].id
        : null;
    const shouldMigrateLegacy =
      scope === 'developer' ||
      scope === 'primary' ||
      (oldestMerchantId !== null && scope === oldestMerchantId);
    const shouldSeedSample = scope === 'developer' || scope === 'primary';
    const merchantMeta =
      authState.sessionRole === 'merchant' && authState.activeMerchantId
        ? authState.merchants.find((m) => m.id === authState.activeMerchantId) ?? null
        : null;
    (async () => {
      try {
        const [{ data, recoveredFromMirror, migratedFromLegacy }, loadedSnaps] = await Promise.all([
          loadLedgerDatabase(scope, {
            migrateLegacy: shouldMigrateLegacy,
            seedSample: shouldSeedSample,
            initialSettings: merchantMeta
              ? {
                  ownerName: merchantMeta.name || '',
                  mastercardNumber: merchantMeta.mastercardNumber || '',
                }
              : undefined,
          }),
          loadSnapshots(scope),
        ]);
        if (!active || activeScopeRef.current !== scope) return;
        let nextData = data;
        if (migratedFromLegacy || scope === 'developer' || scope === 'primary') {
          try {
            const appliedKey = `smart_debt_brand_theme_v1__${scope}`;
            if (!window.localStorage.getItem(appliedKey)) {
              window.localStorage.setItem(appliedKey, '1');
              if (nextData.settings.theme !== 'dark') {
                nextData = { ...nextData, settings: { ...nextData.settings, theme: 'dark' } };
                void saveLedgerDatabase(nextData, scope);
              }
            }
            const currMigrationKey = `smart_debt_currency_iqd_v1__${scope}`;
            if (!window.localStorage.getItem(currMigrationKey)) {
              window.localStorage.setItem(currMigrationKey, '1');
              if (nextData.settings.currencyCode === 'SAR') {
                nextData = {
                  ...nextData,
                  settings: { ...nextData.settings, currencyCode: 'IQD', currencySymbol: 'د.ع' },
                };
                void saveLedgerDatabase(nextData, scope);
              }
            }
            const templateMigrationKey = `smart_debt_reminder_template_v2__${scope}`;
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
                void saveLedgerDatabase(nextData, scope);
              }
            }
            const unifyTemplatesKey = `smart_debt_unified_templates_v1__${scope}`;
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
              void saveLedgerDatabase(nextData, scope);
            }
            const newDebtTemplateKey = `smart_debt_new_debt_for_you_tpl_v3__${scope}`;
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
              void saveLedgerDatabase(nextData, scope);
            }
          } catch {
            // ignore storage flag error
          }
        }
        // Automatic startup integrity check & self-healing scoped to this merchant
        const { repaired, changed, report } = autoRepairDatabase(nextData, scope);
        let finalSnaps = loadedSnaps;
        if (changed) {
          finalSnaps = await createSnapshot(
            nextData,
            'قبل الإصلاح التلقائي لسلامة البيانات',
            scope,
          );
          nextData = repaired;
          await saveLedgerDatabase(nextData, scope);
        }

        if (!active || activeScopeRef.current !== scope) return;
        const resumeDraft = consumeContactPickerDraft();
        if (resumeDraft) {
          setActivePage(resumeDraft.activePage);
          setSelectedContactId(resumeDraft.selectedContactId);
          if (resumeDraft.editingContactId) {
            const matched = nextData.contacts.find((c) => c.id === resumeDraft.editingContactId) ?? null;
            setEditingContact(matched);
          } else {
            setEditingContact(null);
          }
          setContactModalDraft({
            name: resumeDraft.name,
            phone: resumeDraft.phone,
            amount: resumeDraft.amount,
            direction: resumeDraft.direction,
            details: resumeDraft.details,
          });
          setContactModalOpen(true);
          if (resumeDraft.wasUnlocked) {
            setAppUnlocked(true);
          }
        }
        setDatabase(nextData);
        databaseRef.current = nextData;
        setLoadedScopeKey(scope);
        setSnapshots(finalSnaps);
        setHealthReport(report);
        setHandledErrors(loadHandledErrors());
        setLoginTheme(nextData.settings.theme);
        setLoading(false);
        if (activePageRef.current === 'settings' || activePageRef.current === 'security') {
          void refreshDiagnostics(nextData, scope);
        }
        if (migratedFromLegacy) {
          pushToast('info', 'تم نقل بياناتك السابقة بأمان إلى قاعدة بياناتك المعزولة.');
        } else if (recoveredFromMirror) {
          pushToast('info', 'تمت استعادة أحدث نسخة متزامنة من التخزين الاحتياطي تلقائياً.');
        }
        if (changed) {
          pushToast('info', report.summary);
        }
      } catch (err) {
        recordHandledError('storage', err);
        if (!active || activeScopeRef.current !== scope) return;
        const fallbackDb = shouldSeedSample
          ? createSampleDatabase()
          : createEmptyDatabase(
              merchantMeta
                ? {
                    ownerName: merchantMeta.name || '',
                    mastercardNumber: merchantMeta.mastercardNumber || '',
                  }
                : undefined,
            );
        setDatabase(fallbackDb);
        databaseRef.current = fallbackDb;
        setLoadedScopeKey(scope);
        setHandledErrors(loadHandledErrors());
        setLoading(false);
        pushToast('error', 'تعذر قراءة التخزين المحلي بالكامل، وتم التشغيل بوضع الأمان المؤقت.');
      }
    })();

    const unsubscribe = subscribeToCrossTabUpdates(() => {
      void loadLedgerDatabase(scope, { migrateLegacy: false, seedSample: false }).then(({ data }) => {
        if (active && activeScopeRef.current === scope) {
          setDatabase(data);
          databaseRef.current = data;
          if (activePageRef.current === 'settings' || activePageRef.current === 'security') {
            void refreshDiagnostics(data, scope);
          }
        }
      });
    }, scope);

    return () => {
      active = false;
      unsubscribe();
    };
    // authState.merchants / sessionRole / activeMerchantId are read safely when scope changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeScopeKey,
    firebaseAuthReady,
    isAuthenticated,
    pushToast,
    refreshDiagnostics,
    resetWorkspaceUiState,
  ]);

  // Automatic global error handler (runtime errors & unhandled promise rejections)
  useEffect(() => {
    const cleanup = installGlobalErrorHandlers(() => {
      setHandledErrors(loadHandledErrors());
      pushToast('error', 'تم رصد خطأ غير متوقع ومعالجته تلقائياً. بياناتك محفوظة بأمان.');
    });
    return cleanup;
  }, [pushToast]);

  // Sync theme class on <html>
  const currentTheme = isAuthenticated ? (database?.settings.theme ?? loginTheme) : loginTheme;
  useEffect(() => {
    document.documentElement.classList.toggle('dark', currentTheme === 'dark');
  }, [currentTheme]);

  const scheduleClientsZipRefresh = useCallback(
    (db: LedgerDatabase, scope?: string) => {
      if (isDemoSessionRef.current) return;
      const targetScope = scope ?? activeScopeRef.current;
      const idleWin = window as IdleWindow;
      if (zipRefreshTimerRef.current !== null) {
        window.clearTimeout(zipRefreshTimerRef.current);
      }
      if (zipIdleHandleRef.current !== null && idleWin.cancelIdleCallback) {
        idleWin.cancelIdleCallback(zipIdleHandleRef.current);
        zipIdleHandleRef.current = null;
      }
      zipRefreshTimerRef.current = window.setTimeout(() => {
        zipRefreshTimerRef.current = null;
        if (isGeneratingZipBgRef.current || activeScopeRef.current !== targetScope) return;
        const runTask = () => {
          zipIdleHandleRef.current = null;
          if (isGeneratingZipBgRef.current || activeScopeRef.current !== targetScope) return;
          isGeneratingZipBgRef.current = true;
          void import('./lib/clientsZipBackup')
            .then(({ generateClientsPdfZip }) => generateClientsPdfZip(db, targetScope))
            .then(({ meta }) => {
              if (activeScopeRef.current !== targetScope) return;
              setClientsZipMeta(meta);
            })
            .catch(() => {
              // keep quiet on automatic background refresh
            })
            .finally(() => {
              isGeneratingZipBgRef.current = false;
            });
        };
        if (idleWin.requestIdleCallback) {
          zipIdleHandleRef.current = idleWin.requestIdleCallback(runTask, { timeout: 3000 });
        } else {
          runTask();
        }
      }, 8000);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (zipRefreshTimerRef.current !== null) {
        window.clearTimeout(zipRefreshTimerRef.current);
      }
      const idleWin = window as IdleWindow;
      if (zipIdleHandleRef.current !== null && idleWin.cancelIdleCallback) {
        idleWin.cancelIdleCallback(zipIdleHandleRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (
      (activePage === 'settings' || activePage === 'security') &&
      loadedScopeKey === activeScopeKey &&
      databaseRef.current
    ) {
      void refreshDiagnostics(databaseRef.current, activeScopeKey);
    }
  }, [activePage, activeScopeKey, loadedScopeKey, refreshDiagnostics]);

  const handleExportClientsZip = useCallback(() => {
    if (isDemoSessionRef.current) {
      openDemoLock(
        'سحب نسخة احتياطية (ZIP)',
        'سحب واستعادة النسخ الاحتياطية المضغوطة (ZIP) متاح بعد تفعيل نسخة مدى الحياة فقط.',
      );
      return;
    }
    if (!database || isExportingClientsZip) return;
    const scope = activeScopeRef.current;
    const idleWin = window as IdleWindow;
    if (zipRefreshTimerRef.current !== null) {
      window.clearTimeout(zipRefreshTimerRef.current);
      zipRefreshTimerRef.current = null;
    }
    if (zipIdleHandleRef.current !== null && idleWin.cancelIdleCallback) {
      idleWin.cancelIdleCallback(zipIdleHandleRef.current);
      zipIdleHandleRef.current = null;
    }
    setIsExportingClientsZip(true);
    void (async () => {
      try {
        const { generateClientsPdfZip } = await import('./lib/clientsZipBackup');
        const { blob, filename, meta } = await generateClientsPdfZip(database, scope);
        if (activeScopeRef.current !== scope) return;
        setClientsZipMeta(meta);
        triggerZipDownload(blob, filename);
        pushToast(
          'success',
          meta.contactsCount > 0
            ? `تم تحديث وتنزيل ملف ZIP يحتوي على ${meta.contactsCount} ملف PDF للعملاء.`
            : 'تم إنشاء وتنزيل ملف ZIP الاحتياطي.',
        );
      } catch {
        pushToast('error', 'تعذر إنشاء الملف المضغوط حالياً. يرجى المحاولة مرة أخرى.');
      } finally {
        setIsExportingClientsZip(false);
      }
    })();
  }, [database, isExportingClientsZip, pushToast]);

  const scheduleMerchantCloudSync = useCallback(
    (nextDb: LedgerDatabase, targetScope: string) => {
      const mUser = merchantFirebaseUserRef.current;
      const merchant = activeMerchantRef.current;
      if (!mUser || !merchant || merchant.id !== targetScope) return;
      if (cloudSyncTimerRef.current !== null) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
      cloudSyncTimerRef.current = window.setTimeout(() => {
        cloudSyncTimerRef.current = null;
        if (activeScopeRef.current !== targetScope || !merchantFirebaseUserRef.current) return;
        setMerchantCloudStatus('syncing');
        const prevSnapshot = lastCloudSnapshotRef.current;
        void syncMerchantLedgerDiffToFirestore(targetScope, prevSnapshot, nextDb, merchantDb)
          .then(({ wroteCount }) => {
            if (activeScopeRef.current !== targetScope) return;
            lastCloudSnapshotRef.current = nextDb;
            setMerchantCloudStatus('synced');
            if (wroteCount > 0) {
              setAuthState((prev) =>
                updateMerchantCloudMeta(prev, targetScope, {
                  cloudSynced: true,
                  contactsCount: nextDb.contacts.length,
                  transactionsCount: nextDb.transactions.length,
                  lastSyncedAt: new Date().toISOString(),
                }),
              );
            }
          })
          .catch((error) => {
            if (activeScopeRef.current !== targetScope) return;
            if (isPermissionDeniedError(error)) {
              setMerchantCloudStatus('error');
            } else {
              setMerchantCloudStatus('offline');
            }
          });
      }, 1500);
    },
    [],
  );

  const persistDatabase = useCallback(
    async (next: LedgerDatabase, explicitScope?: string) => {
      const targetScope = explicitScope ?? activeScopeRef.current;
      if (activeScopeRef.current !== targetScope) return;
      setDatabase(next);
      databaseRef.current = next;
      try {
        const result = await saveLedgerDatabase(next, targetScope);
        if (activeScopeRef.current !== targetScope) return;
        const updated = { ...next, lastSavedAt: result.savedAt };
        setDatabase(updated);
        databaseRef.current = updated;
        if (activePageRef.current === 'settings' || activePageRef.current === 'security') {
          await refreshDiagnostics(updated, targetScope);
        }
        scheduleClientsZipRefresh(updated, targetScope);
        scheduleMerchantCloudSync(updated, targetScope);
        if (!isDemoSessionRef.current && targetScope === activeScopeRef.current) {
          const tgCfg = loadTelegramBackupConfig(targetScope);
          if (tgCfg?.cloudSyncEnabled) {
            const currentChecksum = computeLedgerChecksum(updated);
            if (currentChecksum !== tgCfg.lastSyncedChecksum) {
              if (telegramSyncTimerRef.current !== null) {
                window.clearTimeout(telegramSyncTimerRef.current);
              }
              telegramSyncTimerRef.current = window.setTimeout(() => {
                telegramSyncTimerRef.current = null;
                if (activeScopeRef.current !== targetScope || isDemoSessionRef.current) return;
                const latestCfg = loadTelegramBackupConfig(targetScope);
                const latestDb = databaseRef.current;
                if (!latestCfg || !latestCfg.cloudSyncEnabled || !latestDb) return;
                if (telegramAutoBackupBusyRef.current) return;
                const latestChk = computeLedgerChecksum(latestDb);
                if (latestChk === latestCfg.lastSyncedChecksum) return;
                telegramAutoBackupBusyRef.current = true;
                void uploadBackupToTelegram(
                  latestCfg,
                  latestDb,
                  'json',
                  'مزامنة سحابية تلقائية',
                  { pinAsLatest: true, silent: true },
                )
                  .then((res) => {
                    const postCfg = loadTelegramBackupConfig(targetScope);
                    if (!postCfg || postCfg.botToken !== latestCfg.botToken) return;
                    saveTelegramBackupConfig(
                      {
                        ...postCfg,
                        lastBackupAt: res.sentAt,
                        lastBackupFileId: res.fileId ?? postCfg.lastBackupFileId ?? null,
                        lastBackupFileName: res.fileName,
                        lastBackupFormat: 'json',
                        lastBackupStatus: 'success',
                        lastBackupError: null,
                        lastSyncedChecksum: res.checksum,
                        lastPinnedMessageId: res.pinned
                          ? res.messageId
                          : postCfg.lastPinnedMessageId ?? null,
                        syncCount: (postCfg.syncCount ?? 0) + 1,
                      },
                      targetScope,
                    );
                  })
                  .catch(() => {
                    const postCfg = loadTelegramBackupConfig(targetScope);
                    if (!postCfg || postCfg.botToken !== latestCfg.botToken) return;
                    saveTelegramBackupConfig(
                      {
                        ...postCfg,
                        lastBackupStatus: 'error',
                      },
                      targetScope,
                    );
                  })
                  .finally(() => {
                    telegramAutoBackupBusyRef.current = false;
                  });
              }, 8000);
            }
          } else if (shouldRunAutoTelegramBackup(tgCfg) && tgCfg && !telegramAutoBackupBusyRef.current) {
            telegramAutoBackupBusyRef.current = true;
            void uploadBackupToTelegram(tgCfg, updated, 'json', 'نسخ احتياطي تلقائي', {
              pinAsLatest: true,
              silent: true,
            })
              .then((res) => {
                const latestCfg = loadTelegramBackupConfig(targetScope);
                if (!latestCfg || latestCfg.botToken !== tgCfg.botToken) return;
                saveTelegramBackupConfig(
                  {
                    ...latestCfg,
                    lastBackupAt: res.sentAt,
                    lastBackupFileId: res.fileId ?? latestCfg.lastBackupFileId ?? null,
                    lastBackupFileName: res.fileName,
                    lastBackupFormat: 'json',
                    lastBackupStatus: 'success',
                    lastBackupError: null,
                    lastSyncedChecksum: res.checksum,
                    lastPinnedMessageId: res.pinned
                      ? res.messageId
                      : latestCfg.lastPinnedMessageId ?? null,
                    syncCount: (latestCfg.syncCount ?? 0) + 1,
                  },
                  targetScope,
                );
              })
              .catch(() => {
                // Keep quiet on background auto-backup network hiccups
              })
              .finally(() => {
                telegramAutoBackupBusyRef.current = false;
              });
          }
        }
      } catch (err) {
        recordHandledError('storage', err);
        setHandledErrors(loadHandledErrors());
        pushToast('error', 'تعذر حفظ التعديلات على التخزين المحلي. يرجى التحقق من المساحة المتاحة.');
      }
    },
    [pushToast, refreshDiagnostics, scheduleClientsZipRefresh, scheduleMerchantCloudSync],
  );

  // Only the allowlisted Firebase account may open the developer workspace.
  useEffect(() => {
    const unsubscribe = subscribeToFirebaseAuth((user) => {
      if (user && !isDeveloperFirebaseUser(user)) {
        setFirebaseUser(null);
        void signOutDeveloperFirebase().catch((error: unknown) => {
          recordHandledError('runtime', error);
          pushToast('error', 'تعذر إنهاء جلسة Firebase غير المصرّح بها.');
        });
      } else {
        setFirebaseUser(user);
      }
      setFirebaseAuthReady(true);
    });
    return unsubscribe;
  }, [pushToast]);

  // Independent Firebase Auth listener for merchant scalable Firestore sessions.
  useEffect(() => {
    return subscribeToMerchantFirebaseAuth((user) => {
      setMerchantFirebaseUser(user);
      if (!user) {
        hydratedCloudKeyRef.current = null;
        lastCloudSnapshotRef.current = null;
        setMerchantCloudStatus('idle');
      }
    });
  }, []);

  // Validate Firestore connectivity once on startup.
  useEffect(() => {
    void testFirestoreConnection().then((status) => {
      if (status === 'offline') {
        setMerchantCloudStatus('offline');
      }
    });
  }, []);

  // Automatically request Persistent Storage protection on app startup (and after auth loads)
  // so IndexedDB & OPFS are shielded from automatic browser/OS cleanup whenever supported.
  useEffect(() => {
    if (!loadedScopeKey || isDemoSession) return;
    let active = true;
    void requestPersistentStorage().then((granted) => {
      if (!active) return;
      if (
        granted &&
        (activePageRef.current === 'settings' || activePageRef.current === 'security') &&
        databaseRef.current
      ) {
        void refreshDiagnostics(databaseRef.current, loadedScopeKey);
      }
    });
    return () => {
      active = false;
    };
  }, [isDemoSession, loadedScopeKey, refreshDiagnostics]);

  // Automatic startup restore check against Telegram Cloud Sync pinned backup
  useEffect(() => {
    if (!loadedScopeKey || isDemoSession) return;
    if (telegramStartupCheckedScopeRef.current === loadedScopeKey) return;
    const tgCfg = loadTelegramBackupConfig(loadedScopeKey);
    if (!tgCfg || !tgCfg.autoRestoreOnStart) return;
    telegramStartupCheckedScopeRef.current = loadedScopeKey;
    let active = true;

    void fetchLatestBackupFromTelegram(tgCfg)
      .then(async (remote) => {
        if (!active || activeScopeRef.current !== loadedScopeKey) return;
        const currentDb = databaseRef.current;
        if (!currentDb) return;
        const localChecksum = computeLedgerChecksum(currentDb);
        if (remote.checksum === localChecksum) return;

        const localIsEmpty =
          currentDb.contacts.length === 0 && currentDb.transactions.length === 0;
        const remoteIsNewer =
          Boolean(remote.database.lastSavedAt) &&
          remote.database.lastSavedAt > (currentDb.lastSavedAt || '');
        if (!localIsEmpty && !remoteIsNewer) return;

        if (!localIsEmpty) {
          const snaps = await createSnapshot(
            currentDb,
            'قبل الاستعادة التلقائية من سحابة تليجرام',
            loadedScopeKey,
          );
          if (active && activeScopeRef.current === loadedScopeKey) {
            setSnapshots(snaps);
          }
        }

        const latestCfg = loadTelegramBackupConfig(loadedScopeKey);
        if (latestCfg && latestCfg.botToken === tgCfg.botToken) {
          saveTelegramBackupConfig(
            {
              ...latestCfg,
              lastSyncedChecksum: remote.checksum,
              lastBackupStatus: 'success',
              lastBackupError: null,
            },
            loadedScopeKey,
          );
        }

        const restoredDb: LedgerDatabase = {
          ...remote.database,
          settings: { ...remote.database.settings, theme: currentDb.settings.theme },
        };
        const saved = await saveLedgerDatabase(restoredDb, loadedScopeKey);
        if (!active || activeScopeRef.current !== loadedScopeKey) return;
        const finalDb = { ...restoredDb, lastSavedAt: saved.savedAt };
        setDatabase(finalDb);
        databaseRef.current = finalDb;
        if (activePageRef.current === 'settings' || activePageRef.current === 'security') {
          void refreshDiagnostics(finalDb, loadedScopeKey);
        }
        pushToast(
          'success',
          `تمت استعادة أحدث نسخة من سحابة تليجرام تلقائياً (${finalDb.contacts.length} حساب · ${finalDb.transactions.length} عملية).`,
        );
      })
      .catch(() => {
        // Silent on offline or when no cloud snapshot exists yet
      });

    return () => {
      active = false;
    };
  }, [isDemoSession, loadedScopeKey, pushToast, refreshDiagnostics]);

  // Clean up any pending debounced cloud sync timer on unmount.
  useEffect(() => {
    return () => {
      if (cloudSyncTimerRef.current !== null) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
      if (telegramSyncTimerRef.current !== null) {
        window.clearTimeout(telegramSyncTimerRef.current);
      }
    };
  }, []);

  // Hydrate and merge merchant data from scalable Firestore subcollections on login.
  useEffect(() => {
    if (
      !activeMerchant ||
      !merchantFirebaseUser ||
      loadedScopeKey !== activeScopeKey ||
      !databaseRef.current
    ) {
      return;
    }
    const hydrationKey = `${activeMerchant.id}::${merchantFirebaseUser.uid}`;
    if (hydratedCloudKeyRef.current === hydrationKey) return;
    hydratedCloudKeyRef.current = hydrationKey;

    const targetScope = activeMerchant.id;
    setMerchantCloudStatus('syncing');

    void loadMerchantLedgerFromFirestore(targetScope, merchantDb)
      .then(async (cloud) => {
        if (activeScopeRef.current !== targetScope) return;
        if (cloud.merchant && !cloud.merchant.active) {
          pushToast('error', 'تم إيقاف هذا الحساب مؤقتاً من قبل المطور للبرمجيات.');
          resetWorkspaceUiState();
          setAuthState((prev) => logoutApp(prev));
          void signOutMerchantFirebase().catch(() => {});
          return;
        }
        const currentLocal = databaseRef.current;
        if (!currentLocal) return;

        const { merged, changed } = mergeCloudLedgerIntoLocal(currentLocal, cloud);
        if (changed) {
          const saved = await saveLedgerDatabase(merged, targetScope);
          if (activeScopeRef.current !== targetScope) return;
          const updated = { ...merged, lastSavedAt: saved.savedAt };
          setDatabase(updated);
          databaseRef.current = updated;
          lastCloudSnapshotRef.current = updated;
        } else {
          lastCloudSnapshotRef.current = currentLocal;
        }

        // Push any local-only records that are not yet in Firestore
        const cloudHasFewer =
          merged.contacts.length > cloud.contacts.length ||
          merged.transactions.length > cloud.transactions.length ||
          (!cloud.settings && (merged.contacts.length > 0 || merged.transactions.length > 0));
        if (cloudHasFewer) {
          await syncMerchantLedgerDiffToFirestore(targetScope, null, merged, merchantDb);
        }

        if (activeScopeRef.current !== targetScope) return;
        setMerchantCloudStatus('synced');
        setAuthState((prev) =>
          updateMerchantCloudMeta(prev, targetScope, {
            cloudSynced: true,
            authUid: merchantFirebaseUser.uid,
            contactsCount: merged.contacts.length,
            transactionsCount: merged.transactions.length,
            lastSyncedAt: new Date().toISOString(),
          }),
        );
      })
      .catch((error) => {
        if (activeScopeRef.current !== targetScope) return;
        if (isPermissionDeniedError(error)) {
          setMerchantCloudStatus('error');
        } else {
          setMerchantCloudStatus('offline');
        }
      });
  }, [activeMerchant, activeScopeKey, loadedScopeKey, merchantFirebaseUser, pushToast, resetWorkspaceUiState]);

  // Track app version update badge on the install/update icon
  const [seenVersion, setSeenVersion] = useState(() => loadSeenVersionState());

  // Live listener for global developer updates (APK URL, broadcast banner, maintenance mode, support WhatsApp)
  const lastGlobalRevisionRef = useRef(globalConfig.configRevision);
  useEffect(() => {
    return subscribeToGlobalAppConfig(merchantDb, (config) => {
      const prevRev = lastGlobalRevisionRef.current;
      lastGlobalRevisionRef.current = config.configRevision;
      setGlobalConfig(config);

      // Seed initial baseline APK URL / revision without raising a false update alert on first launch.
      setSeenVersion((current) => {
        if (
          !current.apkUrl &&
          config.apkDownloadUrl &&
          current.version === BUILT_IN_APP_VERSION &&
          config.appVersionLabel === BUILT_IN_APP_VERSION
        ) {
          return saveSeenVersionState({
            version: current.version,
            apkUrl: config.apkDownloadUrl,
            configRevision: config.configRevision,
          });
        }
        return current;
      });

      if (config.apkDownloadUrl) {
        setAuthState((prev) => {
          if (prev.apkDownloadUrl === config.apkDownloadUrl) return prev;
          const updated = updateApkDownloadUrl(prev, config.apkDownloadUrl);
          return updated.ok ? updated.state : prev;
        });
      }

      if (prevRev > 0 && config.configRevision > prevRev && !isDeveloperFirebaseUser(firebaseUser)) {
        pushToast('info', 'تم استقبال تحديث جديد من المطور تلقائياً.');
      }
    });
  }, [firebaseUser, pushToast]);

  const isAppUpdateAvailable = useMemo(
    () =>
      hasNewerAppVersion(
        {
          appVersionLabel: globalConfig.appVersionLabel,
          apkDownloadUrl: globalConfig.apkDownloadUrl || authState.apkDownloadUrl,
          configRevision: globalConfig.configRevision,
        },
        seenVersion,
      ),
    [
      globalConfig.appVersionLabel,
      globalConfig.apkDownloadUrl,
      globalConfig.configRevision,
      authState.apkDownloadUrl,
      seenVersion,
    ],
  );

  const handleAcknowledgeAppUpdate = useCallback(() => {
    const saved = saveSeenVersionState({
      version: globalConfig.appVersionLabel || BUILT_IN_APP_VERSION,
      apkUrl: globalConfig.apkDownloadUrl || authState.apkDownloadUrl || '',
      configRevision: globalConfig.configRevision,
    });
    setSeenVersion(saved);
  }, [
    globalConfig.appVersionLabel,
    globalConfig.apkDownloadUrl,
    globalConfig.configRevision,
    authState.apkDownloadUrl,
  ]);

  // Live listener for developer changes & instant remote commands targeting the active merchant
  useEffect(() => {
    if (!activeMerchant || !merchantFirebaseUser) return;
    const merchantId = activeMerchant.id;
    const cmdStorageKey = `smart_debt_last_cmd_${merchantId}`;
    let lastCloudMastercard: string | null = null;

    return subscribeToMerchantProfile(merchantId, merchantDb, (cloudMerchant) => {
      if (activeScopeRef.current !== merchantId) return;

      // 1) Immediate remote suspension
      if (!cloudMerchant.active) {
        pushToast('error', 'تم إيقاف هذا الحساب مؤقتاً من قبل المطور للبرمجيات.');
        resetWorkspaceUiState();
        setAuthState((prev) => logoutApp(prev));
        void signOutMerchantFirebase().catch(() => {});
        return;
      }

      // 2) Auto-reflect developer profile edits (name, Mastercard, activation code)
      setAuthState((prev) => {
        const current = prev.merchants.find((m) => m.id === merchantId);
        if (!current) return prev;
        const nextName = cloudMerchant.name || current.name;
        const nextMastercard = cloudMerchant.mastercardNumber;
        const nextCode = cloudMerchant.activationCode || current.activationCode;
        const needsUpdate =
          current.name !== nextName ||
          current.mastercardNumber !== nextMastercard ||
          current.activationCode !== nextCode ||
          current.active !== cloudMerchant.active;
        if (!needsUpdate) return prev;
        const nextState: AppAuthState = {
          ...prev,
          merchants: prev.merchants.map((m) =>
            m.id === merchantId
              ? {
                  ...m,
                  name: nextName,
                  mastercardNumber: nextMastercard,
                  activationCode: nextCode,
                  active: cloudMerchant.active,
                }
              : m,
          ),
        };
        saveAppAuthState(nextState);
        return nextState;
      });

      const developerChangedMastercard =
        lastCloudMastercard !== null &&
        cloudMerchant.mastercardNumber !== lastCloudMastercard;
      lastCloudMastercard = cloudMerchant.mastercardNumber;

      if (
        cloudMerchant.mastercardNumber &&
        databaseRef.current &&
        (developerChangedMastercard || !databaseRef.current.settings.mastercardNumber?.trim()) &&
        databaseRef.current.settings.mastercardNumber !== cloudMerchant.mastercardNumber
      ) {
        const updatedDb: LedgerDatabase = {
          ...databaseRef.current,
          settings: {
            ...databaseRef.current.settings,
            mastercardNumber: cloudMerchant.mastercardNumber,
          },
        };
        setDatabase(updatedDb);
        databaseRef.current = updatedDb;
        void saveLedgerDatabase(updatedDb, merchantId).catch(() => {});
      }

      // 3) Execute instant developer remote commands exactly once per commandNonce
      const nonce = cloudMerchant.commandNonce ?? 0;
      const cmdType = cloudMerchant.commandType ?? 'none';
      if (nonce <= 0 || cmdType === 'none') return;

      let lastHandled = 0;
      try {
        lastHandled = Number(window.localStorage.getItem(cmdStorageKey) || '0') || 0;
      } catch {
        lastHandled = 0;
      }
      if (nonce <= lastHandled) return;

      try {
        window.localStorage.setItem(cmdStorageKey, String(nonce));
      } catch {
        // ignore storage restrictions
      }

      if (cmdType === 'notify' && cloudMerchant.commandMessage) {
        pushToast('info', `رسالة من المطور: ${cloudMerchant.commandMessage}`);
      } else if (cmdType === 'force_sync') {
        const currentLocal = databaseRef.current;
        if (currentLocal) {
          setMerchantCloudStatus('syncing');
          void syncMerchantLedgerDiffToFirestore(merchantId, null, currentLocal, merchantDb)
            .then(() => loadMerchantLedgerFromFirestore(merchantId, merchantDb))
            .then(async (cloud) => {
              if (activeScopeRef.current !== merchantId || !databaseRef.current) return;
              const { merged, changed } = mergeCloudLedgerIntoLocal(databaseRef.current, cloud);
              if (changed) {
                const saved = await saveLedgerDatabase(merged, merchantId);
                const updated = { ...merged, lastSavedAt: saved.savedAt };
                setDatabase(updated);
                databaseRef.current = updated;
                lastCloudSnapshotRef.current = updated;
              } else {
                lastCloudSnapshotRef.current = databaseRef.current;
              }
              setMerchantCloudStatus('synced');
              pushToast('success', 'تمت المزامنة الفورية مع قاعدة البيانات بأمر من المطور.');
            })
            .catch(() => {
              setMerchantCloudStatus('offline');
            });
        }
      } else if (cmdType === 'force_logout') {
        pushToast(
          'info',
          cloudMerchant.commandMessage || 'تم تسجيل خروجك مؤقتاً من قبل المطور لتحديث الجلسة.',
        );
        resetWorkspaceUiState();
        setAuthState((prev) => logoutApp(prev));
        void signOutMerchantFirebase().catch(() => {});
      } else if (cmdType === 'refresh_app') {
        pushToast('info', 'جاري تحديث التطبيق لتطبيق آخر التعديلات...');
        window.setTimeout(() => {
          window.location.reload();
        }, 700);
      }
    });
  }, [activeMerchant, merchantFirebaseUser, pushToast, resetWorkspaceUiState]);

  // Auto-sync pending local merchant edits immediately when internet connection returns
  useEffect(() => {
    const handleOnline = () => {
      const mUser = merchantFirebaseUserRef.current;
      const merchant = activeMerchantRef.current;
      const currentLocal = databaseRef.current;
      if (!mUser || !merchant || !currentLocal || activeScopeRef.current !== merchant.id) return;
      setMerchantCloudStatus('syncing');
      void syncMerchantLedgerDiffToFirestore(
        merchant.id,
        lastCloudSnapshotRef.current,
        currentLocal,
        merchantDb,
      )
        .then(({ wroteCount }) => {
          if (activeScopeRef.current !== merchant.id) return;
          lastCloudSnapshotRef.current = currentLocal;
          setMerchantCloudStatus('synced');
          if (wroteCount > 0) {
            setAuthState((prev) =>
              updateMerchantCloudMeta(prev, merchant.id, {
                cloudSynced: true,
                contactsCount: currentLocal.contacts.length,
                transactionsCount: currentLocal.transactions.length,
                lastSyncedAt: new Date().toISOString(),
              }),
            );
          }
        })
        .catch(() => {
          if (activeScopeRef.current !== merchant.id) return;
          setMerchantCloudStatus('offline');
        });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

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
    if (isDemoSession && page === 'reports') {
      setMobileMenuOpen(false);
      openDemoLock(
        'التقارير والتحليلات المالية',
        'ميزة التقارير المتقدمة وأعمار الديون وطباعتها متاحة بعد تفعيل نسخة مدى الحياة.',
      );
      return;
    }
    if (isDemoSession && page === 'security') {
      setMobileMenuOpen(false);
      openDemoLock(
        'الحماية والأمان بالبصمة',
        'نظام القفل بالبصمة وكلمة المرور ومزامنة بيانات التاجر متاح في نسخة مدى الحياة.',
      );
      return;
    }
    setActivePage(page);
    setSelectedContactId(null);
    setMobileMenuOpen(false);
    if (page === 'contacts' && contactsInitialFilter !== 'all') {
      setContactsInitialFilter('all');
      setContactsViewKey((k) => k + 1);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenAddContact = () => {
    if (isDemoSession && (database?.contacts.length ?? 0) >= DEMO_MAX_CONTACTS) {
      openDemoLock(
        'الحد المجاني (2 عملاء)',
        'لقد وصلت إلى الحد الأقصى في النسخة التجريبية (تسجيل 2 عملاء مجاناً). اطلب تفعيل نسخة مدى الحياة لإضافة عدد غير محدود من العملاء.',
      );
      return;
    }
    setEditingContact(null);
    setContactModalOpen(true);
  };

  const handleOpenReminder = (summary: typeof summaries[number]) => {
    if (isDemoSession) {
      openDemoLock(
        'تذكيرات واتساب و SMS',
        'إرسال كشوفات وإشعارات واتساب ورسائل SMS تلقائياً متاح بعد تفعيل نسخة مدى الحياة.',
      );
      return;
    }
    setReminderState({ summary });
  };

  const navigateContactsWithFilter = (filter: BalanceFilter = 'all') => {
    setContactsInitialFilter(filter);
    setContactsViewKey((k) => k + 1);
    setSelectedContactId(null);
    setActivePage('contacts');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleToggleTheme = () => {
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    setLoginTheme(nextTheme);
    try {
      window.localStorage.setItem(LOGIN_THEME_PREF_KEY, nextTheme);
    } catch {
      // ignore storage error
    }
    if (!database) return;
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
  const handleSaveContact = (input: ContactModalSubmitData) => {
    if (!database) return;
    const now = new Date().toISOString();
    const { initialAmount, initialDirection, ...contactFields } = input;
    if (editingContact) {
      const nextContacts = database.contacts.map((c) =>
        c.id === editingContact.id ? { ...c, ...contactFields, updatedAt: now } : c,
      );
      void persistDatabase({ ...database, contacts: nextContacts });
      pushToast('success', 'تم تحديث بيانات الحساب بنجاح.');
    } else {
      if (isDemoSessionRef.current && database.contacts.length >= DEMO_MAX_CONTACTS) {
        openDemoLock(
          'الحد المجاني (2 عملاء)',
          'لقد وصلت إلى الحد الأقصى في النسخة التجريبية (تسجيل 2 عملاء مجاناً). اطلب تفعيل نسخة مدى الحياة لإضافة عدد غير محدود من العملاء.',
        );
        return;
      }
      const newContact: Contact = {
        id: generateId('ct'),
        ...contactFields,
        createdAt: now,
        updatedAt: now,
      };
      const cleanAmount =
        typeof initialAmount === 'number' && Number.isFinite(initialAmount) && initialAmount > 0
          ? roundMoney(initialAmount)
          : 0;
      const nextTransactions =
        cleanAmount > 0
          ? [
              {
                id: generateId('tx'),
                contactId: newContact.id,
                type: (initialDirection === 'on_you' ? 'credit' : 'debit') as TransactionType,
                operationKind: (initialDirection === 'on_you'
                  ? 'on_you_debt'
                  : 'for_you_debt') as OperationKind,
                amount: cleanAmount,
                description: contactFields.notes.slice(0, 240) || 'رصيد افتتاحي',
                date: todayISO(),
                paymentMethod: 'cash' as const,
                notes: contactFields.notes || undefined,
                createdAt: now,
                updatedAt: now,
              },
              ...database.transactions,
            ]
          : database.transactions;
      void persistDatabase({
        ...database,
        contacts: [newContact, ...database.contacts],
        transactions: nextTransactions,
      });
      pushToast(
        'success',
        cleanAmount > 0
          ? `تمت إضافة حساب "${newContact.name}" وتسجيل المبلغ بنجاح.`
          : `تمت إضافة حساب "${newContact.name}" بنجاح.`,
      );
    }
    clearContactPickerDraft();
    setContactModalDraft(null);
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
    if (!databaseRef.current) return;
    runProtectedAction(
      'delete_contact',
      'التحقق قبل حذف العميل',
      `أدخل بصمة الإصبع أو كلمة مرور الحماية لحذف حساب "${contact.name}"`,
      () => {
        const currentDb = databaseRef.current;
        if (!currentDb) return;
        const txCount = currentDb.transactions.filter((tx) => tx.contactId === contact.id).length;
        setConfirmState({
          open: true,
          title: 'حذف الحساب نهائياً',
          description:
            txCount > 0
              ? `هل أنت متأكد من حذف حساب "${contact.name}" وجميع عملياته (${txCount} عملية)؟ سيتم حفظ نقطة استعادة تلقائياً قبل الحذف.`
              : `هل أنت متأكد من حذف حساب "${contact.name}"؟`,
          confirmLabel: 'حذف الحساب',
          variant: 'danger',
          requireText: 'حذف',
          requireTextLabel: 'للحماية من الحذف بالخطأ، اكتب «حذف» لتأكيد حذف الحساب:',
          onConfirm: () => {
            setConfirmState(null);
            void (async () => {
              const latestDb = databaseRef.current;
              const scope = activeScopeRef.current;
              if (!latestDb) return;
              try {
                const snaps = await createSnapshot(
                  latestDb,
                  `قبل حذف حساب: ${contact.name}`,
                  scope,
                );
                if (activeScopeRef.current !== scope) return;
                setSnapshots(snaps);
                await persistDatabase(
                  {
                    ...latestDb,
                    contacts: latestDb.contacts.filter((c) => c.id !== contact.id),
                    transactions: latestDb.transactions.filter((tx) => tx.contactId !== contact.id),
                  },
                  scope,
                );
                setSelectedContactId((prev) => (prev === contact.id ? null : prev));
                pushToast('success', `تم حذف حساب "${contact.name}" وحفظ نقطة استعادة.`);
              } catch (err) {
                recordHandledError('storage', err);
                pushToast('error', 'تعذر حذف الحساب حالياً. يرجى المحاولة مرة أخرى.');
              }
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

  const handleRequestEditTransaction = (tx: LedgerTransaction) => {
    runProtectedAction(
      'edit_contact',
      'التحقق قبل تعديل العملية',
      `أدخل بصمة الإصبع أو كلمة مرور الحماية لتعديل العملية "${tx.description}"`,
      () => {
        setTxModalState({ open: true, editing: tx });
      },
    );
  };

  const handleRequestDeleteTransaction = (tx: LedgerTransaction) => {
    const currentDb = databaseRef.current;
    if (!currentDb) return;
    runProtectedAction(
      'delete_contact',
      'التحقق قبل حذف العملية',
      `أدخل بصمة الإصبع أو كلمة مرور الحماية لحذف العملية "${tx.description}"`,
      () => {
        const latestBeforeConfirm = databaseRef.current;
        if (!latestBeforeConfirm) return;
        const contactName = latestBeforeConfirm.contacts.find((c) => c.id === tx.contactId)?.name;
        setConfirmState({
          open: true,
          title: 'حذف العملية المالية',
          description: contactName
            ? `هل تريد حذف العملية "${tx.description}" بقيمة ${roundMoney(tx.amount)} ${latestBeforeConfirm.settings.currencySymbol} من حساب "${contactName}"؟`
            : `هل تريد حذف العملية "${tx.description}" بقيمة ${roundMoney(tx.amount)} ${latestBeforeConfirm.settings.currencySymbol}؟`,
          confirmLabel: 'حذف العملية',
          variant: 'danger',
          onConfirm: () => {
            setConfirmState(null);
            const latestDb = databaseRef.current;
            if (!latestDb) return;
            void persistDatabase({
              ...latestDb,
              transactions: latestDb.transactions.filter((item) => item.id !== tx.id),
            });
            pushToast('success', 'تم حذف العملية وإعادة حساب الرصيد.');
          },
        });
      },
    );
  };

  // Settings & Backup handlers
  const handleSaveSettings = (nextSettings: LedgerSettings, options?: { silent?: boolean }) => {
    const currentDb = databaseRef.current;
    if (!currentDb) return;
    void persistDatabase({ ...currentDb, settings: nextSettings });
    if (!options?.silent) {
      pushToast('success', 'تم حفظ إعدادات النشاط والتذكير.');
    }
  };

  const handleCreateSnapshot = (reason: string) => {
    const currentDb = databaseRef.current;
    const scope = activeScopeRef.current;
    if (!currentDb) return;
    void (async () => {
      try {
        const snaps = await createSnapshot(currentDb, reason, scope);
        if (activeScopeRef.current !== scope) return;
        setSnapshots(snaps);
        await refreshDiagnostics(currentDb, scope);
        pushToast('success', 'تم إنشاء نقطة استعادة جديدة بنجاح.');
      } catch (err) {
        recordHandledError('storage', err);
        pushToast('error', 'تعذر إنشاء نقطة الاستعادة حالياً.');
      }
    })();
  };

  const handleRestoreSnapshot = (snap: RecoverySnapshot) => {
    if (!databaseRef.current) return;
    setConfirmState({
      open: true,
      title: 'استعادة نسخة سابقة',
      description: `سيتم استرجاع بيانات الدفتر كما كانت في نقطة الاستعادة "${snap.reason}". سيتم حفظ الوضع الحالي كنقطة استعادة احتياطية قبل التغيير.`,
      confirmLabel: 'استعادة الآن',
      variant: 'primary',
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          const latestDb = databaseRef.current;
          const scope = activeScopeRef.current;
          if (!latestDb) return;
          try {
            const snaps = await createSnapshot(latestDb, 'قبل استعادة نقطة سابقة', scope);
            if (activeScopeRef.current !== scope) return;
            setSnapshots(snaps);
            await persistDatabase(
              {
                ...snap.data,
                settings: { ...snap.data.settings, theme: latestDb.settings.theme },
              },
              scope,
            );
            setSelectedContactId(null);
            pushToast('success', 'تمت استعادة نقطة الاستعادة بنجاح.');
          } catch (err) {
            recordHandledError('storage', err);
            pushToast('error', 'تعذر استعادة نقطة الاستعادة حالياً.');
          }
        })();
      },
    });
  };

  const handleDeleteSnapshot = (id: string) => {
    const scope = activeScopeRef.current;
    void (async () => {
      try {
        const snaps = await deleteSnapshot(id, scope);
        if (activeScopeRef.current !== scope) return;
        setSnapshots(snaps);
        const latestDb = databaseRef.current;
        if (latestDb) await refreshDiagnostics(latestDb, scope);
        pushToast('info', 'تم حذف نقطة الاستعادة.');
      } catch (err) {
        recordHandledError('storage', err);
        pushToast('error', 'تعذر حذف نقطة الاستعادة.');
      }
    })();
  };

  const handleImportDatabase = (imported: LedgerDatabase, mode: 'replace' | 'merge') => {
    const startDb = databaseRef.current;
    const scope = activeScopeRef.current;
    if (!startDb) return;
    void (async () => {
      try {
        const snaps = await createSnapshot(startDb, 'قبل استيراد نسخة احتياطية', scope);
        if (activeScopeRef.current !== scope) return;
        setSnapshots(snaps);

        const latestDb = databaseRef.current ?? startDb;
        if (mode === 'replace') {
          const candidate: LedgerDatabase = {
            ...imported,
            settings: { ...imported.settings, theme: latestDb.settings.theme },
          };
          const { repaired, report } = autoRepairDatabase(candidate, scope);
          setHealthReport(report);
          await persistDatabase(repaired, scope);
          setSelectedContactId(null);
          pushToast(
            'success',
            report.fixesApplied > 0
              ? `تم استيراد النسخة الاحتياطية مع إصلاح ${report.fixesApplied} ملاحظة تلقائياً.`
              : 'تم استيراد النسخة الاحتياطية واستبدال الدفتر بنجاح.',
          );
        } else {
          const contactMap = new Map(latestDb.contacts.map((c) => [c.id, c]));
          for (const c of imported.contacts) {
            if (!contactMap.has(c.id)) contactMap.set(c.id, c);
          }
          const txMap = new Map(latestDb.transactions.map((t) => [t.id, t]));
          for (const t of imported.transactions) {
            if (!txMap.has(t.id)) txMap.set(t.id, t);
          }
          const { repaired, report } = autoRepairDatabase(
            {
              ...latestDb,
              contacts: Array.from(contactMap.values()),
              transactions: Array.from(txMap.values()),
            },
            scope,
          );
          setHealthReport(report);
          await persistDatabase(repaired, scope);
          pushToast('success', 'تم دمج بيانات النسخة الاحتياطية وفحص سلامتها بنجاح.');
        }
      } catch (err) {
        recordHandledError('storage', err);
        pushToast('error', 'تعذر استيراد النسخة الاحتياطية. لم تتأثر بياناتك الحالية.');
      }
    })();
  };

  const handleRunIntegrityCheck = () => {
    const currentDb = databaseRef.current;
    const scope = activeScopeRef.current;
    if (!currentDb) return;
    void (async () => {
      try {
        const { repaired, changed, report } = autoRepairDatabase(currentDb, scope);
        if (changed) {
          const snaps = await createSnapshot(currentDb, 'قبل إصلاح سلامة البيانات', scope);
          if (activeScopeRef.current !== scope) return;
          setSnapshots(snaps);
          await persistDatabase(repaired, scope);
          setHealthReport(report);
          pushToast('info', report.summary);
        } else {
          // Force a fresh mirror sync check even when no data errors were found
          await persistDatabase({ ...currentDb, lastSavedAt: new Date().toISOString() }, scope);
          setHealthReport(report);
          pushToast('success', 'الفحص التلقائي اكتمل: جميع الحسابات والعمليات سليمة والنسختان متطابقتان.');
        }
      } catch (err) {
        recordHandledError('storage', err);
        pushToast('error', 'تعذر إكمال فحص سلامة البيانات حالياً.');
      }
    })();
  };

  const handleClearErrorLog = () => {
    clearHandledErrors();
    setHandledErrors([]);
    pushToast('info', 'تم مسح سجل الأخطاء المعالجة.');
  };

  const handleRequestPersistentStorage = () => {
    const currentDb = databaseRef.current;
    const scope = activeScopeRef.current;
    if (!currentDb) return;
    void (async () => {
      try {
        const granted = await requestPersistentStorage();
        const latestDb = databaseRef.current ?? currentDb;
        if (granted) {
          void saveOpfsBackup(latestDb, scope).catch(() => {});
        }
        await refreshDiagnostics(latestDb, scope);
        if (granted) {
          pushToast('success', 'تم تفعيل حماية التخزين الدائم بنجاح — لن يقوم الجهاز بمسح البيانات تلقائياً.');
        } else {
          pushToast(
            'info',
            'لم يمنح المتصفح صلاحية التخزين الدائم حالياً (غالباً داخل المعاينة المدمجة أو قبل تثبيت التطبيق). ثبّت التطبيق كـ PWA/APK لتفعيلها تلقائياً.',
          );
        }
      } catch (err) {
        recordHandledError('storage', err);
        pushToast('error', 'تعذر طلب صلاحية التخزين الدائم حالياً.');
      }
    })();
  };

  const handleSaveOpfsBackup = async () => {
    const currentDb = databaseRef.current;
    const scope = activeScopeRef.current;
    if (!currentDb) return;
    try {
      const res = await saveEmbeddedVault(currentDb, scope);
      await refreshDiagnostics(currentDb, scope);
      if (res.opfsSaved || res.cacheSaved) {
        const layers = [
          res.opfsSaved ? 'OPFS' : null,
          res.cacheSaved ? 'Cache Vault' : null,
        ].filter(Boolean);
        pushToast(
          'success',
          `تم حفظ البيانات في الذاكرة المدمجة (${layers.join(' + ')}) ببصمة سلامة ${res.checksum}.`,
        );
      } else {
        pushToast('error', 'تعذر الحفظ في الذاكرة المدمجة الإضافية على هذا المتصفح.');
      }
    } catch (err) {
      recordHandledError('storage', err);
      pushToast('error', 'تعذر الحفظ في الذاكرة المدمجة حالياً.');
    }
  };

  const handleRestoreOpfsBackup = () => {
    if (!databaseRef.current) return;
    const scope = activeScopeRef.current;
    void (async () => {
      try {
        const { data: restored, source } = await loadEmbeddedVault(scope);
        const fallback = restored ?? (await loadOpfsBackup(scope));
        if (activeScopeRef.current !== scope) return;
        if (!fallback) {
          pushToast('info', 'لا توجد نسخة محفوظة في الذاكرة المدمجة بعد.');
          return;
        }
        const sourceLabel = source === 'cache' ? 'خزينة الكاش المدمجة' : 'ملف OPFS الخاص';
        setConfirmState({
          open: true,
          title: 'استعادة من الذاكرة المدمجة',
          description: `تم العثور على نسخة سليمة في (${sourceLabel}) تحتوي على ${fallback.contacts.length} حساب و ${fallback.transactions.length} عملية. هل تريد استعادتها؟`,
          confirmLabel: 'استعادة الآن',
          variant: 'primary',
          onConfirm: () => {
            setConfirmState(null);
            void (async () => {
              const latestDb = databaseRef.current;
              if (!latestDb || activeScopeRef.current !== scope) return;
              try {
                const snaps = await createSnapshot(latestDb, 'قبل الاستعادة من الذاكرة المدمجة', scope);
                if (activeScopeRef.current !== scope) return;
                setSnapshots(snaps);
                await persistDatabase(
                  {
                    ...fallback,
                    settings: { ...fallback.settings, theme: latestDb.settings.theme },
                  },
                  scope,
                );
                setSelectedContactId(null);
                pushToast('success', 'تمت الاستعادة من الذاكرة المدمجة بنجاح.');
              } catch (err) {
                recordHandledError('storage', err);
                pushToast('error', 'تعذرت الاستعادة من الذاكرة المدمجة حالياً.');
              }
            })();
          },
        });
      } catch (err) {
        recordHandledError('storage', err);
        pushToast('error', 'تعذر قراءة الذاكرة المدمجة على هذا المتصفح.');
      }
    })();
  };

  const handleLoadSampleData = () => {
    if (!databaseRef.current) return;
    const scope = activeScopeRef.current;
    setConfirmState({
      open: true,
      title: 'تحميل بيانات تجريبية',
      description: 'سيتم استبدال السجلات الحالية بأمثلة توضيحية عربية (بعد حفظ نسخة استعادة تلقائية).',
      confirmLabel: 'تحميل الأمثلة',
      variant: 'primary',
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          const latestDb = databaseRef.current;
          if (!latestDb || activeScopeRef.current !== scope) return;
          try {
            const snaps = await createSnapshot(latestDb, 'قبل تحميل البيانات التجريبية', scope);
            if (activeScopeRef.current !== scope) return;
            setSnapshots(snaps);
            await persistDatabase(createSampleDatabase(latestDb.settings), scope);
            setSelectedContactId(null);
            setActivePage('dashboard');
            pushToast('success', 'تم تحميل البيانات التجريبية بنجاح.');
          } catch (err) {
            recordHandledError('storage', err);
            pushToast('error', 'تعذر تحميل البيانات التجريبية حالياً.');
          }
        })();
      },
    });
  };

  const handleClearAllData = () => {
    if (!databaseRef.current) return;
    const scope = activeScopeRef.current;
    setConfirmState({
      open: true,
      title: 'مسح جميع السجلات',
      description: 'سيتم حذف جميع العملاء والعمليات نهائياً للبدء بدفتر فارغ تماماً. سيتم حفظ نقطة استعادة تلقائياً قبل المسح.',
      confirmLabel: 'مسح الكل',
      variant: 'danger',
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          const latestDb = databaseRef.current;
          if (!latestDb || activeScopeRef.current !== scope) return;
          try {
            const snaps = await createSnapshot(latestDb, 'قبل مسح جميع السجلات', scope);
            if (activeScopeRef.current !== scope) return;
            setSnapshots(snaps);
            await persistDatabase(
              {
                schemaVersion: 2,
                contacts: [],
                transactions: [],
                settings: latestDb.settings ?? DEFAULT_SETTINGS,
                lastSavedAt: new Date().toISOString(),
                initialized: true,
              },
              scope,
            );
            setSelectedContactId(null);
            setActivePage('dashboard');
            pushToast('success', 'تم تفريغ الدفتر وحفظ نسخة استعادة احتياطية.');
          } catch (err) {
            recordHandledError('storage', err);
            pushToast('error', 'تعذر مسح السجلات حالياً.');
          }
        })();
      },
    });
  };

  const isDeveloperSession = isDeveloperFirebaseUser(firebaseUser);

  const effectiveReminderSettings = useMemo(() => {
    if (!database) return null;
    const linkedCard =
      database.settings.mastercardNumber?.trim() ||
      activeMerchant?.mastercardNumber?.trim() ||
      devSession?.mastercardNumber?.trim() ||
      authState.mastercardNumber?.trim() ||
      '';
    if (!linkedCard) return database.settings;
    return { ...database.settings, mastercardNumber: linkedCard };
  }, [database, activeMerchant, devSession, authState.mastercardNumber]);

  const handleSaveMerchantProfile = useCallback(
    (
      profile: { businessName: string; businessPhone: string; mastercardNumber: string },
      options?: { silent?: boolean },
    ) => {
      const currentDb = databaseRef.current;
      if (!currentDb) return;
      const nextSettings: LedgerSettings = {
        ...currentDb.settings,
        businessName: profile.businessName.trim() || DEFAULT_SETTINGS.businessName,
        businessPhone: profile.businessPhone.trim(),
        mastercardNumber: profile.mastercardNumber.trim(),
      };
      void persistDatabase({ ...currentDb, settings: nextSettings }).then(() => {
        if (!options?.silent) {
          pushToast('success', 'تم حفظ معلومات التاجر بنجاح ومزامنتها تلقائياً.');
        }
      });
    },
    [persistDatabase, pushToast],
  );

  useEffect(() => {
    setSecurityConfig(loadSecurityConfig(activeScopeKey));
  }, [activeScopeKey]);

  const handleUpdateSecurityConfig = useCallback(
    (next: SecurityConfig) => {
      const saved = saveSecurityConfig(activeScopeKey, next);
      setSecurityConfig(saved);
    },
    [activeScopeKey],
  );

  const handleLogout = useCallback(
    (toastMessage = 'تم قفل التطبيق وتسجيل الخروج. بياناتك محفوظة بأمان.') => {
      if (cloudSyncTimerRef.current !== null) {
        window.clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }
      hydratedCloudKeyRef.current = null;
      lastCloudSnapshotRef.current = null;
      setMerchantCloudStatus('idle');
      setIsDemoSession(false);
      setDemoLockModal(null);
      resetWorkspaceUiState();
      clearContactPickerDraft();
      setDatabase(null);
      databaseRef.current = null;
      setLoadedScopeKey(null);
      setDevSession(null);
      setAuthState((prev) => logoutApp(prev));
      if (firebaseUser) {
        void signOutDeveloperFirebase().catch(() => {});
      }
      if (merchantFirebaseUser) {
        void signOutMerchantFirebase().catch(() => {});
      }
      pushToast('info', toastMessage);
    },
    [firebaseUser, merchantFirebaseUser, pushToast, resetWorkspaceUiState],
  );

  useEffect(() => {
    if (!isDeveloperSession && activePage === 'settings') {
      setActivePage('dashboard');
    }
  }, [isDeveloperSession, activePage]);

  const navItems: {
    id: ActivePage;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
    locked?: boolean;
  }[] = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
    {
      id: 'contacts',
      label: 'الحسابات والعملاء',
      icon: Users,
      count: overdueCount > 0 ? overdueCount : undefined,
    },
    { id: 'transactions', label: 'سجل العمليات', icon: ReceiptText },
    { id: 'reports', label: 'التقارير والتحليلات', icon: BarChart3, locked: isDemoSession },
    { id: 'security', label: 'الحماية والأمان', icon: ShieldCheck, locked: isDemoSession },
    ...(isDeveloperSession
      ? [{ id: 'settings' as const, label: 'التخزين والإعدادات', icon: Settings }]
      : []),
  ];

  if (!firebaseAuthReady) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-[#f7f5ef] dark:bg-navy-950">
        <div className="text-center space-y-4">
          <BrandLogo size="xl" className="mx-auto" />
          <div className="space-y-1">
            <p className="font-display text-lg font-bold text-navy-900 dark:text-gold-300">
              دفتر الديون الذكي
            </p>
            <p className="text-xs font-medium text-slate-600 dark:text-[#96a7b9]">
              جاري تهيئة المصادقة الآمنة...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        <LoginView
          authState={authState}
          businessName={DEFAULT_SETTINGS.businessName}
          supportWhatsApp={globalConfig.supportWhatsApp}
          announcementText={
            globalConfig.announcementActive ? globalConfig.announcementText : undefined
          }
          announcementLevel={globalConfig.announcementLevel}
          appVersionLabel={globalConfig.appVersionLabel}
          theme={currentTheme}
          onToggleTheme={handleToggleTheme}
          onAuthChange={setAuthState}
          onLoginSuccess={(isFirstSetup, role, merchantName, nextDevSession) => {
            setIsDemoSession(false);
            setDemoLockModal(null);
            resetWorkspaceUiState();
            setDevSession(nextDevSession ?? null);
            const cleanName = merchantName?.trim();
            pushToast(
              'success',
              role === 'developer'
                ? 'مرحباً بك في وضع المطور للبرمجيات — واجهة الإعدادات متاحة الآن.'
                : isFirstSetup
                  ? 'تم إنشاء قاعدة بياناتك المعزولة وتسجيل دخولك بنجاح.'
                  : cleanName
                    ? `مرحباً بعودتك، ${cleanName}! تم فتح قاعدة بياناتك الخاصة.`
                    : 'مرحباً بعودتك! تم فتح قاعدة بياناتك الخاصة.',
            );
          }}
          onEnterDemo={() => {
            resetWorkspaceUiState();
            setDevSession(null);
            setDemoLockModal(null);
            setIsDemoSession(true);
            pushToast(
              'info',
              'أهلاً بك في النسخة التجريبية — يمكنك تسجيل عميلين مجاناً وتجربة العمليات الأساسية.',
            );
          }}
          onNotify={(type, message) => pushToast(type, message)}
        />
        <PWAStatusBanner />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  if (loading || !database || loadedScopeKey !== activeScopeKey) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-[#f7f5ef] dark:bg-navy-950">
        <div className="text-center space-y-4">
          <BrandLogo size="xl" className="mx-auto" />
          <div className="space-y-1">
            <p className="font-display text-lg font-bold text-navy-900 dark:text-gold-300">
              دفتر الديون الذكي
            </p>
            <p className="text-xs font-medium text-slate-600 dark:text-[#96a7b9]">
              جاري فتح قاعدة البيانات المعزولة الخاصة بالحساب...
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Real-time maintenance gate controlled by the developer (developer bypasses it completely)
  if (!isDeveloperSession && globalConfig.maintenanceMode) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-[#f7f5ef] dark:bg-navy-950 p-6">
        <div className="w-full max-w-md rounded-2xl border border-amber-300/80 dark:border-amber-700/60 bg-white dark:bg-navy-900 shadow-xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Wrench className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-navy-900 dark:text-[#f4f1e8]">
              تحديث وصيانة مؤقتة
            </h1>
            <p className="text-sm text-slate-600 dark:text-[#96a7b9] leading-relaxed">
              {globalConfig.maintenanceMessage}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleLogout()}
            className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
          >
            <LogOut className="w-3.5 h-3.5" />
            العودة إلى شاشة الدخول
          </button>
        </div>
      </div>
    );
  }

  const showLiveAnnouncement =
    !isDeveloperSession &&
    globalConfig.announcementActive &&
    globalConfig.announcementText.trim().length > 0 &&
    globalConfig.configRevision > dismissedAnnouncementRev;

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
                {item.locked ? (
                  <Lock className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
                ) : item.count !== undefined ? (
                  <span className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {item.count}
                  </span>
                ) : null}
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

          <PWAInstallButton
            variant="sidebar"
            apkDownloadUrl={authState.apkDownloadUrl}
            hasUpdate={isAppUpdateAvailable}
            latestVersion={globalConfig.appVersionLabel}
            onAcknowledgeUpdate={handleAcknowledgeAppUpdate}
            onNotify={(type, message) => pushToast(type, message)}
          />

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

          {isDemoSession && (
            <button
              type="button"
              onClick={() =>
                openDemoLock(
                  'تفعيل نسخة مدى الحياة',
                  'أنت الآن تستخدم النسخة التجريبية المحدودة بعميلين فقط. اطلب تفعيل نسخة مدى الحياة لفتح كافة المزايا والنسخ الاحتياطي والمزامنة السحابية.',
                )
              }
              className="w-full px-3 py-2 rounded-lg bg-gold-500/12 border border-gold-500/45 flex items-center gap-2 min-w-0 text-right hover:bg-gold-500/20 transition-colors"
            >
              <div className="w-6 h-6 rounded-md bg-gold-500/20 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
                <FlaskConical className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-gold-800 dark:text-gold-300 truncate">
                  وضع التجربة المجانية
                </p>
                <p className="text-[10px] text-slate-600 dark:text-[#96a7b9] truncate">
                  العملاء: {Math.min(database.contacts.length, DEMO_MAX_CONTACTS)}/{DEMO_MAX_CONTACTS} · اطلب التفعيل
                </p>
              </div>
            </button>
          )}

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
                {merchantCloudStatus === 'synced' && (
                  <p className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
                    قاعدة سحابية متصلة
                  </p>
                )}
                {merchantCloudStatus === 'syncing' && (
                  <p className="text-[10px] font-medium text-sky-700 dark:text-sky-400 truncate">
                    جاري حفظ السجلات سحابياً...
                  </p>
                )}
                {merchantCloudStatus === 'offline' && (
                  <p className="text-[10px] font-medium text-amber-700 dark:text-amber-400 truncate">
                    حفظ محلي مؤقت (بدون إنترنت)
                  </p>
                )}
              </div>
            </div>
          )}

          {isDeveloperSession && (
            <div className="px-3 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800 flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-gold-500/15 text-gold-700 dark:text-gold-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-navy-900 dark:text-[#f4f1e8] truncate">
                  حساب المطور
                </p>
                <p className="text-[10px] text-slate-500 dark:text-[#8ea0b3] truncate">
                  المطور للبرمجيات
                </p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleLogout()}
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
                    {item.locked ? (
                      <Lock className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" />
                    ) : item.count !== undefined ? (
                      <span className="text-xs font-mono text-amber-700 dark:text-amber-400">
                        {item.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#e4decf] dark:border-navy-800 space-y-2">
              <PWAInstallButton
                variant="drawer"
                apkDownloadUrl={authState.apkDownloadUrl}
                hasUpdate={isAppUpdateAvailable}
                latestVersion={globalConfig.appVersionLabel}
                onAcknowledgeUpdate={handleAcknowledgeAppUpdate}
                onAction={() => setMobileMenuOpen(false)}
                onNotify={(type, message) => pushToast(type, message)}
              />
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
                onClick={() => handleLogout()}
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
            <PWAInstallButton
              variant="compact"
              apkDownloadUrl={authState.apkDownloadUrl}
              hasUpdate={isAppUpdateAvailable}
              latestVersion={globalConfig.appVersionLabel}
              onAcknowledgeUpdate={handleAcknowledgeAppUpdate}
              onNotify={(type, message) => pushToast(type, message)}
            />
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
          {isDemoSession && (
            <div className="no-print mb-4 rounded-xl border border-gold-500/45 bg-gold-500/12 dark:bg-gold-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FlaskConical className="w-4 h-4 text-gold-700 dark:text-gold-400 shrink-0" />
                <p className="text-xs sm:text-sm font-semibold text-navy-900 dark:text-[#f4f1e8]">
                  النسخة التجريبية — متبقي{' '}
                  <span className="font-mono text-gold-800 dark:text-gold-300">
                    {Math.max(0, DEMO_MAX_CONTACTS - database.contacts.length)}
                  </span>{' '}
                  من {DEMO_MAX_CONTACTS} عملاء مجانيين. النسخ الاحتياطي والتقارير وبعض المزايا مقفلة حتى التفعيل.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  openDemoLock(
                    'تفعيل نسخة مدى الحياة',
                    'فعّل نسخة مدى الحياة لإلغاء جميع الأقفال، وإضافة عملاء غير محدودين، وسحب النسخ الاحتياطية، وفتح التقارير والحماية والمزامنة السحابية.',
                  )
                }
                className="btn-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                تفعيل مدى الحياة
              </button>
            </div>
          )}
          {showLiveAnnouncement && (
            <div
              role="status"
              className={`mb-4 rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-xs sm:text-sm font-medium ${
                globalConfig.announcementLevel === 'warning'
                  ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
                  : globalConfig.announcementLevel === 'success'
                    ? 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                    : 'border-sky-300/80 dark:border-sky-700/60 bg-sky-50 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200'
              }`}
            >
              <p className="leading-relaxed">{globalConfig.announcementText}</p>
              <button
                type="button"
                aria-label="إغلاق الإشعار"
                onClick={() => {
                  setDismissedAnnouncementRev(globalConfig.configRevision);
                  try {
                    window.localStorage.setItem(
                      'smart_debt_dismissed_rev_v1',
                      String(globalConfig.configRevision),
                    );
                  } catch {
                    // ignore
                  }
                }}
                className="shrink-0 p-1 rounded-md opacity-75 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <div
            key={selectedSummary ? `contact-${selectedSummary.contact.id}` : activePage}
            className="animate-view-enter"
          >
          <Suspense fallback={<ViewLoadingFallback />}>
          {selectedSummary ? (
            <ContactDetailView
              summary={selectedSummary}
              transactions={selectedTransactions}
              settings={database.settings}
              isDemoMode={isDemoSession}
              editProtected={isActionProtected(securityConfig, 'edit_contact')}
              deleteProtected={isActionProtected(securityConfig, 'delete_contact')}
              onPrintStatement={
                isDemoSession
                  ? () =>
                      openDemoLock(
                        'طباعة كشف الحساب',
                        'ميزة طباعة وتصدير كشف حساب العميل متاحة بعد تفعيل نسخة مدى الحياة.',
                      )
                  : undefined
              }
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
              onEditTransaction={handleRequestEditTransaction}
              onDeleteTransaction={handleRequestDeleteTransaction}
              onOpenReminder={() => handleOpenReminder(selectedSummary)}
            />
          ) : activePage === 'dashboard' ? (
            <DashboardView
              summaries={summaries}
              contacts={database.contacts}
              transactions={database.transactions}
              settings={database.settings}
              merchantName={isDemoSession ? 'النسخة التجريبية' : activeMerchant?.name}
              onAddContact={handleOpenAddContact}
              onAddTransaction={(type = 'debit', contactId) =>
                setTxModalState({ open: true, type, contactId })
              }
              onOpenContact={(id) => {
                setSelectedContactId(id);
                setActivePage('contacts');
              }}
              onOpenReminder={handleOpenReminder}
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
              isDemoMode={isDemoSession}
              demoContactLimit={DEMO_MAX_CONTACTS}
              onExportClientsZip={handleExportClientsZip}
              onAddContact={handleOpenAddContact}
              onOpenContact={(id) => setSelectedContactId(id)}
              onQuickTransaction={(contactId, type) =>
                setTxModalState({ open: true, contactId, type })
              }
              onOpenReminder={handleOpenReminder}
            />
          ) : activePage === 'transactions' ? (
            <TransactionsView
              transactions={database.transactions}
              contacts={database.contacts}
              settings={database.settings}
              onAddTransaction={(type = 'debit') => setTxModalState({ open: true, type })}
              onEditTransaction={handleRequestEditTransaction}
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
              scopeKey={activeScopeKey}
              database={database}
              diagnostics={diagnostics}
              snapshots={snapshots}
              onImportDatabase={handleImportDatabase}
              onSyncEmbeddedVault={handleSaveOpfsBackup}
              onRestoreEmbeddedVault={handleRestoreOpfsBackup}
              onRunIntegrityCheck={handleRunIntegrityCheck}
              onRequestPersistentStorage={handleRequestPersistentStorage}
              onCreateSnapshot={handleCreateSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              merchantName={activeMerchant?.name}
              merchantProfile={{
                businessName: database.settings.businessName,
                businessPhone: database.settings.businessPhone || activeMerchant?.phone || '',
                mastercardNumber:
                  database.settings.mastercardNumber || activeMerchant?.mastercardNumber || '',
              }}
              onSaveMerchantProfile={handleSaveMerchantProfile}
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
              scopeKey={activeScopeKey}
              diagnostics={diagnostics}
              healthReport={healthReport}
              handledErrors={handledErrors}
              snapshots={snapshots}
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
              devSession={devSession}
              onDevSessionChange={setDevSession}
              onAuthChange={setAuthState}
              onNotify={(type, message) => pushToast(type, message)}
            />
          ) : (
            <DashboardView
              summaries={summaries}
              contacts={database.contacts}
              transactions={database.transactions}
              settings={database.settings}
              merchantName={isDemoSession ? 'النسخة التجريبية' : activeMerchant?.name}
              onAddContact={handleOpenAddContact}
              onAddTransaction={(type = 'debit', contactId) =>
                setTxModalState({ open: true, type, contactId })
              }
              onOpenContact={(id) => {
                setSelectedContactId(id);
                setActivePage('contacts');
              }}
              onOpenReminder={handleOpenReminder}
              onNavigateContacts={(f) => navigateContactsWithFilter(f)}
              onNavigateTransactions={() => navigate('transactions')}
            />
          )}
          </Suspense>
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
              <span className="relative inline-flex items-center justify-center">
                <Icon className="w-4 h-4" />
                {item.locked && (
                  <Lock className="w-2.5 h-2.5 text-gold-600 dark:text-gold-400 absolute -top-1 -left-2" />
                )}
              </span>
              <span className="truncate max-w-full px-1">{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <ContactModal
        open={contactModalOpen}
        scopeKey={activeScopeKey}
        editingContact={editingContact}
        initialDraft={contactModalDraft}
        currencyCode={database.settings.currencyCode}
        currencySymbol={database.settings.currencySymbol}
        onBeforePickContact={(draft) => {
          saveContactPickerDraft({
            ...draft,
            editingContactId: editingContact?.id ?? null,
            activePage,
            selectedContactId,
            wasUnlocked: appUnlocked,
            savedAt: Date.now(),
          });
        }}
        onAfterPickContact={() => {
          clearContactPickerDraft();
        }}
        onClose={() => {
          clearContactPickerDraft();
          setContactModalDraft(null);
          setContactModalOpen(false);
          setEditingContact(null);
        }}
        onSave={handleSaveContact}
      />

      <TransactionModal
        open={txModalState.open}
        scopeKey={activeScopeKey}
        contacts={database.contacts}
        defaultContactId={txModalState.contactId}
        defaultType={txModalState.type}
        defaultOperationKind={txModalState.operationKind}
        defaultAmount={txModalState.amount}
        defaultDescription={txModalState.description}
        editingTransaction={txModalState.editing}
        currencyCode={database.settings.currencyCode}
        currencySymbol={database.settings.currencySymbol}
        defaultDueDays={database.settings.defaultDueDays}
        onClose={() => setTxModalState({ open: false })}
        onSave={handleSaveTransaction}
        onSaveInstallments={handleSaveInstallments}
      />

      <ReminderModal
        state={reminderState}
        scopeKey={activeScopeKey}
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
          requireText={confirmState.requireText}
          requireTextLabel={confirmState.requireTextLabel}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      <SecurityPromptModal
        open={!isDemoSession && isActionProtected(securityConfig, 'app_open') && !appUnlocked}
        mode="lock"
        config={securityConfig}
        title="فتح التطبيق"
        description="تحقق ببصمة الإصبع أو كلمة مرور الحماية للمتابعة"
        merchantName={activeMerchant?.name}
        onSuccess={() => {
          setAppUnlocked(true);
          pushToast('success', 'تم التحقق وفتح التطبيق بنجاح.');
        }}
        onLogout={() => handleLogout('تم تسجيل الخروج والعودة إلى شاشة الدخول.')}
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

      <DemoUpgradeModal
        open={Boolean(demoLockModal)}
        featureTitle={demoLockModal?.title ?? 'تفعيل نسخة مدى الحياة'}
        description={
          demoLockModal?.description ??
          'هذه الميزة مقفلة في النسخة التجريبية. فعّل نسخة مدى الحياة لفتح كافة المزايا.'
        }
        supportWhatsApp={globalConfig.supportWhatsApp}
        onClose={() => setDemoLockModal(null)}
        onSwitchToLogin={() => handleLogout('يمكنك الآن تسجيل الدخول بحسابك المفعّل.')}
      />

      <PWAStatusBanner />
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
