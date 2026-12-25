import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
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
      void updateSW(true).catch((error: unknown) => {
        console.warn('Unable to apply the available app update.', error);
      });
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const checkForUpdates = () => {
        if (navigator.onLine && document.visibilityState === 'visible') {
          void registration.update().catch((error: unknown) => {
            console.warn('Unable to check for app updates.', error);
          });
        }
      };

      window.addEventListener('online', checkForUpdates);
      document.addEventListener('visibilitychange', checkForUpdates);
      window.setInterval(checkForUpdates, 5 * 60 * 1000);
      checkForUpdates();
    },
    onRegisterError(error) {
      console.warn('Unable to register the app service worker.', error);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
