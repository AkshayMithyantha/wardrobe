export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((error) => {
    console.warn('Service worker registration failed', error);
    return null;
  });
}

/** Resolves true once a service worker is active for this page (never resolves false early). */
export function serviceWorkerReady() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(false);
  return navigator.serviceWorker.ready.then(() => true);
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
