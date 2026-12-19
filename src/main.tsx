import {createRoot} from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './index.css';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';

// When a new deployment replaces the service worker, reload so the page picks
// up the fresh JS/CSS bundle instead of running the previous cached build.
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloadedForNewWorker = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadedForNewWorker) return;
    reloadedForNewWorker = true;
    window.location.reload();
  });

  // Installed PWAs and long-lived tabs can go a long time without a full
  // navigation, so ask for a service-worker update on resume and periodically.
  const checkForUpdate = () => {
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
  };
  window.addEventListener('load', checkForUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') checkForUpdate();
  }, 60_000);
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
