/** Offline support (service worker) and "install as app". */

const listeners = new Set();
let deferredPrompt;

/**
 * Registers the service worker when Daymile is served over http(s); a local file cannot use one.
 * The development version (npm run dev) never caches, so it always shows the latest build.
 */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  if (globalThis.DAYMILE_DEV) {
    navigator.serviceWorker.getRegistrations().then((registrations) => registrations.forEach((registration) => registration.unregister()));
  } else {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* Daymile still works online. */ });
  }
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  for (const listener of listeners) listener();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = undefined;
  for (const listener of listeners) listener();
});

export const onInstallChange = (listener) => listeners.add(listener);

/** 'installed' | 'available' (the browser offers a prompt) | 'manual' (use the browser menu). */
export function installState() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return 'installed';
  return deferredPrompt ? 'available' : 'manual';
}

export async function install() {
  if (!deferredPrompt) return false;
  const prompt = deferredPrompt;
  deferredPrompt = undefined;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  for (const listener of listeners) listener();
  return outcome === 'accepted';
}
