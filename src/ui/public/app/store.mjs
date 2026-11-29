/**
 * Client-side state. Loads the planner from `/api/planner` and sends changes.
 * Views subscribe with `onChange` and re-render from `store.data`.
 */
import { language, t } from './i18n.mjs';

export const store = {
  data: undefined,
  loadError: false,
  pending: undefined,
  loading: undefined
};

const listeners = new Set();
export const onChange = (listener) => listeners.add(listener);
const emit = () => { for (const listener of listeners) listener(store); };

async function request(command) {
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
    throw new Error(t('Could not reach Daymile. Please try again.', 'Daymile ist gerade nicht erreichbar. Bitte versuche es erneut.'));
  }
  if (!response.ok) throw new Error(result.message);
  return result;
}

/** True if `next` should replace the shown data (newer revision, new day or changed statuses). */
function isNewer(next) {
  const { data } = store;
  if (!data || next.revision > data.revision) return true;
  if (next.revision !== data.revision) return false;
  return next.today > data.today || ['tasks', 'routines', 'goals'].some((list) =>
    next[list].some((entry, index) => entry.status !== data[list][index]?.status));
}

/** Reloads the planner, e.g. when the day changes or the app returns to the foreground. */
export function refresh() {
  if (store.loading) return store.loading;
  if (store.pending) return Promise.resolve();
  store.loading = (async () => {
    try {
      const result = await request();
      if (!store.pending && isNewer(result)) {
        store.loadError = false;
        store.data = result;
        emit();
      }
    } catch {
      if (!store.data) {
        store.loadError = true;
        emit();
      }
    } finally {
      store.loading = undefined;
    }
  })();
  return store.loading;
}

/**
 * Sends a change command. Returns `false` if another change is in flight
 * (unless `queue` is set, then it waits). Throws with a user-facing message.
 */
export async function change(command, queue = false) {
  if (store.pending && !queue) return false;
  while (store.pending) await store.pending.catch(() => {});
  store.pending = request(command);
  try {
    store.data = await store.pending;
    emit();
    return true;
  } finally {
    store.pending = undefined;
  }
}
