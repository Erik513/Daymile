/**
 * Client-side state. The planner model runs in the browser and stores the
 * workspace in this browser's localStorage, so every device has its own data.
 * Views subscribe with `onChange` and re-render from `store.data`.
 */
import { browserRepository, STORAGE_KEY } from '../../../../data/browser-repository.mjs';
import { ENTRY_KINDS } from '../../../../model/entries.mjs';
import { plannerService } from '../../../../model/planner.mjs';
import { householdContentFromSnapshot } from '../../../../model/household/snapshot.mjs';
import { contentFromSnapshot } from '../../../../model/snapshot.mjs';
import { replaceHouseholds } from '../household/household-store.mjs';
import { tripsContentFromSnapshot } from '../../../../model/trips/snapshot.mjs';
import { replaceTrips } from '../trips/trips-store.mjs';
import { holdEntry } from './hold.mjs';
import { t } from './i18n.mjs';
import { restorePreferences } from './preferences.mjs';

const OWNER = 'owner';
const repository = browserRepository(globalThis.localStorage);
const planner = plannerService(repository);

/** The list of each kind of entry: `task` → `tasks`. */
export const KIND_LIST = ENTRY_KINDS;
/** The entry of `kind` with `id` as currently shown. */
export const entryOf = (kind, id) => (kind && store.data?.[KIND_LIST[kind]]?.find((entry) => entry.id === id)) || undefined;

export const store = {
  data: undefined,
  /** User-facing message when the stored planner cannot be read. */
  loadError: undefined,
  pending: undefined
};

const listeners = new Set();
export const onChange = (listener) => listeners.add(listener);
const emit = () => { for (const listener of listeners) listener(store); };

/** Turns model and storage errors into a translated message. */
function message(error) {
  if (error.name === 'PlannerError') return t(error.message, error.germanMessage);
  return {
    invalid_workspace: t('The saved planner data is damaged. Restore a backup under Settings → Data.',
      'Die gespeicherten Planer-Daten sind beschädigt. Spiele unter Einstellungen → Daten eine Sicherung ein.'),
    storage_full: t('The browser storage is full. Delete old entries or completed tasks.',
      'Der Browser-Speicher ist voll. Lösche alte Einträge oder erledigte Aufgaben.')
  }[error.message] ?? t('Something went wrong. Please try again.', 'Etwas ist schiefgelaufen. Bitte versuche es erneut.');
}

/** True if `next` should replace the shown data (newer revision, new day or changed statuses). */
function isNewer(next) {
  const { data } = store;
  if (!data || next.revision !== data.revision || next.today !== data.today) return true;
  return ['tasks', 'routines', 'goals'].some((list) =>
    next[list].some((entry, index) => entry.status !== data[list][index]?.status));
}

/** Reloads the planner, e.g. when the day changes or another tab saved something. */
export async function refresh() {
  if (store.pending) return;
  try {
    await planner.pruneCompletedTasks(OWNER);
    const result = await planner.read(OWNER);
    if (!store.pending && isNewer(result)) {
      store.loadError = undefined;
      store.data = result;
      emit();
    }
  } catch (error) {
    store.loadError = message(error);
    store.data = undefined;
    emit();
  }
}

/** Changes of progress; the entry behind them keeps its place in the lists for a while (see hold.mjs). */
const PROGRESS_ACTIONS = new Set(['complete', 'adjustTask', 'adjustRoutine', 'adjustGoal', 'setGoalProgress', 'toggleTime', 'toggleChecklistItem']);

/**
 * Applies a change command. Returns `false` if another change is in flight
 * (unless `queue` is set, then it waits). Throws with a user-facing message.
 */
export async function change(command, queue = false) {
  if (store.pending && !queue) return false;
  while (store.pending) await store.pending.catch(() => {});
  const before = PROGRESS_ACTIONS.has(command.action) && entryOf(command.kind, command.id);
  if (before) holdEntry(command.kind, command.id, structuredClone(before));
  store.pending = planner.change(OWNER, command);
  try {
    store.data = await store.pending;
    emit();
    return true;
  } catch (error) {
    throw new Error(message(error));
  } finally {
    store.pending = undefined;
  }
}

/**
 * Replaces all data in this browser with a downloaded backup. The households and trips come along when the
 * backup has them, and so do the device settings; older backups without them leave them as they are.
 */
export async function restoreBackup(file) {
  let content;
  let households = [];
  let trips = null;
  let settings = null;
  try {
    // Far more than a browser can store; a long history makes a backup of several megabytes.
    if (file.size > 25_000_000) throw new Error();
    const snapshot = JSON.parse(await file.text());
    content = contentFromSnapshot(snapshot);
    const stored = Array.isArray(snapshot.households) ? snapshot.households : snapshot.household ? [snapshot.household] : [];
    households = stored.map(householdContentFromSnapshot);
    if (snapshot.trips) trips = tripsContentFromSnapshot(snapshot.trips);
    if (snapshot.preferences && typeof snapshot.preferences === 'object') settings = snapshot.preferences;
  } catch {
    throw new Error(t('This file is not a valid Daymile backup.', 'Diese Datei ist keine gültige Daymile-Sicherung.'));
  }
  await repository.replace(content);
  if (households.length) await replaceHouseholds(households);
  if (trips) await replaceTrips(trips);
  if (settings) restorePreferences(settings);
  store.data = undefined;
  await refresh();
}

/** Keep several open tabs of this browser in step. */
window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) refresh();
});

/** Ask the browser not to evict the planner when storage runs low. */
navigator.storage?.persist?.().catch(() => {});
