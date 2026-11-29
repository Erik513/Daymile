/**
 * Client-side state and synchronisation.
 *
 * Talks either to the self-hosted `/api/planner` endpoint or, on GitHub Pages,
 * runs the planner model in the browser against Google Drive.
 * Views subscribe with `onChange` and re-render from `store.data`.
 */
import { language, t } from './i18n.mjs';

const googleConfig = document.querySelector('meta[name="daymile-google-client-id"]');
export const drive = googleConfig ? (await import('./drive.mjs')).googleDrive(googleConfig.content) : null;
export const localPreview = !drive && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);

export const store = {
  data: undefined,
  /** connecting | online | offline | saving | check | connect */
  syncMode: 'connecting',
  loadError: false,
  storageBusy: false,
  pending: undefined,
  syncRun: undefined
};

const listeners = { data: new Set(), status: new Set() };
export const onChange = (listener) => listeners.data.add(listener);
export const onStatus = (listener) => listeners.status.add(listener);
const emit = (type) => { for (const listener of listeners[type]) listener(store); };

export function setStatus(mode) {
  store.syncMode = mode;
  emit('status');
}

export function setData(data) {
  store.data = data;
  emit('data');
}

export const busy = () => store.storageBusy || Boolean(store.pending);

/** Translates storage error codes into a user-facing message. */
export function storageError(error) {
  if (error.translated) return error.message;
  if (error.name === 'PlannerError') return t(error.message, error.germanMessage);
  return {
    authorization_required: t('Reconnect Google Drive to continue.', 'Verbinde Google Drive erneut, um fortzufahren.'),
    authorization_cancelled: t('Google Drive access was cancelled or denied.', 'Der Zugriff auf Google Drive wurde abgebrochen oder verweigert.'),
    google_unavailable: t('Google sign-in could not load. Reload this page.', 'Die Google-Anmeldung konnte nicht geladen werden. Lade diese Seite neu.'),
    workspace_exists: t('This account already has Daymile data. The import left it intact.',
      'Dieses Konto enthält bereits Daymile-Daten. Beim Import wurde nichts überschrieben.'),
    invalid_workspace: t('This file is not a valid Daymile backup.', 'Diese Datei ist keine gültige Daymile-Sicherung.'),
    duplicate_workspace: t('Google Drive contains more than one Daymile file.', 'Google Drive enthält mehr als eine Daymile-Datei.')
  }[error.message] ?? t('Could not reach Google Drive. Please try again.', 'Google Drive ist gerade nicht erreichbar. Versuche es erneut.');
}

const translated = (message) => Object.assign(new Error(message), { translated: true });

async function request(command) {
  if (drive) {
    try { return await (command ? drive.change(command) : drive.read()); }
    catch (error) { throw translated(storageError(error)); }
  }
  const options = { signal: AbortSignal.timeout(12000), headers: { 'Accept-Language': language() } };
  if (command) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(command);
  }
  let response;
  let result;
  try {
    response = await fetch('api/planner', options);
    result = await response.json();
  } catch {
    throw translated(t('Could not reach Daymile. Please try again.', 'Daymile ist gerade nicht erreichbar. Bitte versuche es erneut.'));
  }
  if (!response.ok) throw translated(result.message);
  return result;
}

const disconnected = () => Boolean(drive && !drive.connected());

/** True if `next` should replace the shown data (newer revision, new day or changed statuses). */
function isNewer(next, force) {
  const { data } = store;
  if (force || !data || next.revision > data.revision) return true;
  if (next.revision !== data.revision) return false;
  return next.today > data.today || ['tasks', 'routines', 'goals'].some((list) =>
    next[list].some((entry, index) => entry.status !== data[list][index]?.status));
}

/**
 * Reloads the workspace. Resolves to `true` when the latest data is shown.
 * With `force`, errors are thrown to the caller instead of only updating the status.
 */
export function refresh(force = false) {
  if (store.syncRun) return store.syncRun;
  if (store.pending) return Promise.resolve(false);
  if (disconnected()) {
    setStatus('connect');
    emit('data');
    return Promise.resolve(false);
  }
  store.syncRun = (async () => {
    try {
      const result = await request();
      if (!store.pending && isNewer(result, force)) {
        store.loadError = false;
        setData(result);
      }
      if (!store.pending) setStatus('online');
      return !store.pending;
    } catch (error) {
      setStatus(disconnected() ? 'connect' : 'offline');
      if (!store.data) {
        store.loadError = true;
        emit('data');
      }
      if (force) throw error;
      return false;
    } finally {
      store.syncRun = undefined;
    }
  })();
  return store.syncRun;
}

/**
 * Sends a change command. Returns `false` if another change is in flight
 * (unless `queue` is set, then it waits). Throws with a user-facing message.
 */
export async function change(command, queue = false) {
  if (store.pending && !queue) return false;
  while (store.pending) await store.pending.catch(() => {});
  store.pending = request(command);
  setStatus('saving');
  try {
    setData(await store.pending);
    setStatus('online');
    return true;
  } catch (error) {
    setStatus(disconnected() ? 'connect' : 'check');
    throw error;
  } finally {
    store.pending = undefined;
    emit('status');
  }
}

/** Runs a storage action (connect, import, …) exclusively. */
export async function withStorage(action, onError) {
  if (busy()) return;
  store.storageBusy = true;
  emit('status');
  try {
    await action();
  } catch (error) {
    onError(storageError(error));
  } finally {
    store.storageBusy = false;
    emit('status');
    if (!store.data && disconnected()) emit('data');
  }
}

export function clearData() {
  store.data = undefined;
  store.loadError = false;
  emit('data');
}
