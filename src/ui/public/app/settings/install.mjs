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

/**
 * A normal browser tab cannot see that the app is installed, so this device remembers it: from the installed app itself
 * (on Android and computers it shares its storage with the browser) or from the installation.
 */
const INSTALLED_KEY = 'daymile.installed';
let installed = false;

const notify = () => { for (const listener of listeners) listener(); };

function remember(value) {
  installed = value;
  try {
    if (value) localStorage.setItem(INSTALLED_KEY, '1');
    else localStorage.removeItem(INSTALLED_KEY);
  } catch { /* Without storage it only holds until the page closes. */ }
  notify();
}

/** The window display modes of an installed app. */
const APP_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'].map((mode) => matchMedia('(display-mode: ' + mode + ')'));
const runsAsApp = () => navigator.standalone === true || APP_MODES.some((mode) => mode.matches);

try { installed = localStorage.getItem(INSTALLED_KEY) === '1'; } catch { /* See above. */ }
if (runsAsApp()) remember(true);
// "Open in app" moves a tab into the app window without loading it again.
for (const mode of APP_MODES) mode.addEventListener('change', () => (runsAsApp() ? remember(true) : notify()));
window.addEventListener('storage', (event) => {
  if (event.key === INSTALLED_KEY) { installed = event.newValue === '1'; notify(); }
});
// Chromium browsers can also say so themselves, for an installation made before Daymile remembered it.
navigator.getInstalledRelatedApps?.().then((apps) => { if (apps.length) remember(true); }).catch(() => {});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  // The browser only offers to install what is not installed: the app has been removed again.
  remember(false);
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = undefined;
  remember(true);
});

export const onInstallChange = (listener) => listeners.add(listener);

/** 'installed' | 'available' (the browser offers a prompt) | 'manual' (use the browser menu). */
export function installState() {
  if (installed || runsAsApp()) return 'installed';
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
