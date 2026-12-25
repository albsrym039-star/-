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
  onNotify?: (type: 'success' | 'info', message: string) => void;
  onAction?: () => void;
}

export function PWAInstallButton({
  variant = 'sidebar',
  apkDownloadUrl,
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

  // Hide install UI completely once running as an installed standalone PWA
  if (promptState.isInstalled) {
    return null;
  }

  const handleClick = async () => {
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
          aria-label="تثبيت التطبيق"
          title="تثبيت التطبيق"
          className="p-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
        >
          <Download className="w-4 h-4" />
        </button>
      ) : (
        <button
          type="button"
          disabled={isInstalling}
          onClick={() => void handleClick()}
          className={`btn-press w-full flex items-center justify-center gap-2 rounded-lg border transition-colors text-xs font-bold disabled:opacity-60 ${
            promptState.canPromptDirectly
              ? 'border-emerald-500/60 bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 px-3 shadow-sm'
              : 'border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 py-2 px-3'
          } ${variant === 'drawer' ? 'py-2.5' : ''}`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{isInstalling ? 'جاري التثبيت...' : 'تثبيت التطبيق'}</span>
        </button>
      )}

      <InstallAppModal
        open={modalOpen}
        apkDownloadUrl={apkDownloadUrl}
        onClose={() => {
          setModalOpen(false);
          onAction?.();
        }}
        onCopied={() => onNotify?.('success', 'تم نسخ رابط التطبيق بنجاح.')}
        onInstalled={() => {
          onNotify?.('success', 'تم تثبيت التطبيق على جهازك بنجاح!');
          onAction?.();
        }}
      />
    </>
  );
}
