import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  getInstallPromptState,
  subscribeInstallPrompt,
  triggerDirectInstall,
  waitForInstallPrompt,
} from '../lib/installPrompt';
import { InstallAppModal } from './InstallAppModal';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'compact' | 'drawer';
  apkDownloadUrl?: string;
  hasUpdate?: boolean;
  latestVersion?: string;
  onAcknowledgeUpdate?: () => void;
  onNotify?: (type: 'success' | 'info', message: string) => void;
  onAction?: () => void;
}

export function PWAInstallButton({
  variant = 'sidebar',
  apkDownloadUrl,
  hasUpdate = false,
  latestVersion,
  onAcknowledgeUpdate,
  onNotify,
  onAction,
}: PWAInstallButtonProps) {
  const [promptState, setPromptState] = useState(() => getInstallPromptState());
  const [isInstalling, setIsInstalling] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    return subscribeInstallPrompt((next) => {
      setPromptState(next);
    });
  }, []);

  // Hide install UI once running as an installed standalone PWA — unless a newer update is available.
  if (promptState.isInstalled && !hasUpdate) {
    return null;
  }

  const updateTitle = latestVersion
    ? `يتوفر تحديث جديد (v${latestVersion})`
    : 'يتوفر تحديث جديد للتطبيق';

  const handleClick = async () => {
    // When a newer update is available, open the modal directly so the user sees version notes & APK update link.
    if (hasUpdate) {
      setModalOpen(true);
      return;
    }

    setIsInstalling(true);
    let ready = promptState.canPromptDirectly;
    if (!ready && !promptState.isInIframe && !promptState.isInAppBrowser) {
      ready = await waitForInstallPrompt(900);
    }
    if (ready) {
      const outcome = await triggerDirectInstall();
      setIsInstalling(false);
      if (outcome === 'accepted') {
        onNotify?.('success', 'تم تثبيت التطبيق على جهازك بنجاح!');
        onAction?.();
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }
    setIsInstalling(false);
    setModalOpen(true);
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          disabled={isInstalling}
          onClick={() => void handleClick()}
          aria-label={hasUpdate ? updateTitle : 'تثبيت التطبيق'}
          title={hasUpdate ? updateTitle : 'تثبيت التطبيق'}
          className={`relative p-2 rounded-lg border disabled:opacity-60 transition-colors ${
            hasUpdate
              ? 'border-amber-400/80 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
          }`}
        >
          <Download className="w-4 h-4" />
          {hasUpdate && (
            <span className="absolute -top-1 -left-1 flex h-3 w-3" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-80" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500 ring-2 ring-white dark:ring-navy-900" />
            </span>
          )}
        </button>
      ) : (
        <button
          type="button"
          disabled={isInstalling}
          onClick={() => void handleClick()}
          title={hasUpdate ? updateTitle : 'تثبيت التطبيق'}
          className={`relative btn-press w-full flex items-center justify-center gap-2 rounded-lg border transition-colors text-xs font-bold disabled:opacity-60 ${
            hasUpdate
              ? 'border-amber-400/80 bg-amber-500/18 hover:bg-amber-500/28 text-amber-900 dark:text-amber-200 py-2.5 px-3 shadow-sm'
              : promptState.canPromptDirectly
                ? 'border-emerald-500/60 bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 px-3 shadow-sm'
                : 'border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 py-2 px-3'
          } ${variant === 'drawer' ? 'py-2.5' : ''}`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {isInstalling
              ? 'جاري التثبيت...'
              : hasUpdate
                ? latestVersion
                  ? `تحديث متاح (v${latestVersion})`
                  : 'تحديث التطبيق'
                : 'تثبيت التطبيق'}
          </span>
          {hasUpdate && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              جديد
            </span>
          )}
        </button>
      )}

      <InstallAppModal
        open={modalOpen}
        apkDownloadUrl={apkDownloadUrl}
        hasUpdate={hasUpdate}
        latestVersion={latestVersion}
        onDownloadApk={() => {
          onAcknowledgeUpdate?.();
          onNotify?.('info', 'جاري تحميل أحدث نسخة من التطبيق...');
        }}
        onReloadUpdate={() => {
          onAcknowledgeUpdate?.();
          window.location.reload();
        }}
        onClose={() => {
          setModalOpen(false);
          onAction?.();
        }}
        onCopied={() => onNotify?.('success', 'تم نسخ رابط التطبيق بنجاح.')}
        onInstalled={() => {
          onAcknowledgeUpdate?.();
          onNotify?.('success', 'تم تثبيت التطبيق على جهازك بنجاح!');
          onAction?.();
        }}
      />
    </>
  );
}
