import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {notifyPWAUpdateAvailable} from './components/PWAStatusBanner.tsx';
import {initInstallPrompt} from './lib/installPrompt.ts';
import './index.css';

// Capture native beforeinstallprompt immediately before React mounts.
initInstallPrompt();

// Register Workbox offline-capable PWA service worker in production builds.
if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  window.isSecureContext
) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      notifyPWAUpdateAvailable(() => updateSW(true));
    },
    onRegisterError() {
      // Ignore registration failures in restricted iframe/WebView contexts.
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
