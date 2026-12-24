import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {initInstallPrompt} from './lib/installPrompt.ts';
import './index.css';

// Capture native beforeinstallprompt immediately before React mounts.
initInstallPrompt();

// Register minimal zero-cache install-only service worker reliably regardless of load timing.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext) {
  const registerInstallSw = () => {
    void navigator.serviceWorker
      .register('/sw.js', {scope: '/', updateViaCache: 'none'})
      .catch(() => {
        // Ignore registration failures in restricted iframe/WebView contexts.
      });
  };

  if (document.readyState === 'complete') {
    registerInstallSw();
  } else {
    window.addEventListener('load', registerInstallSw, {once: true});
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
