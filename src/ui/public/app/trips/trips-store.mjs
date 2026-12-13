/**
 * Client-side state of the trips: one document next to the planner and the household
 * (`daymile-trips`), stored in this browser's localStorage. One trip is open at a time;
 * which one is remembered on this device. Views subscribe with `onTripsChange`.
 */
import { browserRepository } from '../../../../data/browser-repository.mjs';
import { isTripsContent } from '../../../../data/trips-schema.mjs';
import { tripToOpen } from '../../../../model/trips/active.mjs';
import { tripsService } from '../../../../model/trips/service.mjs';
import { t } from '../core/i18n.mjs';
import { remember, remembered } from '../core/remember.mjs';

export const TRIPS_KEY = 'daymile-trips';
/** Where the former stand-alone trip planner kept its trip; taken over once. */
const LEGACY_KEYS = ['trip-planner-v1', 'packliste-v2'];
const OWNER = 'owner';

function readLegacy() {
  for (const key of LEGACY_KEYS) {
    try {
      const state = JSON.parse(localStorage.getItem(key));
      if (state && typeof state === 'object') return state;
    } catch { /* Try the next one. */ }
  }
  return null;
}

const repository = browserRepository(globalThis.localStorage, { key: TRIPS_KEY, isContent: isTripsContent });
const service = tripsService(repository, undefined, { legacy: readLegacy });

export const trips = {
  data: undefined,
  /** User-facing message when the stored trips cannot be read. */
  loadError: undefined,
  pending: undefined,
  /** The planner day, see `setTripsDay`. */
  today: undefined
};

const listeners = new Set();
export const onTripsChange = (listener) => listeners.add(listener);
const emit = () => { for (const listener of listeners) listener(trips); };
/** Draws the trip pages again without a change. */
export const redrawTrips = emit;

/** The planner day (from the loaded planner, so it follows the time zone and the day change); trips never read the clock. */
export const setTripsDay = (day) => { trips.today = day; };

/** The open trip: the one chosen last on this device, else the next one coming up, else the last one. */
export const activeTrip = (data = trips.data) => tripToOpen(data?.trips, remembered('activeTrip', ''), trips.today);

export function openTrip(id) {
  remember('activeTrip', id);
  emit();
}

function message(error) {
  if (error.name === 'PlannerError') return t(error.message, error.germanMessage);
  return {
    invalid_workspace: t('The saved trips are damaged.', 'Die gespeicherten Reisen sind beschädigt.'),
    storage_full: t('The browser storage is full.', 'Der Browser-Speicher ist voll.')
  }[error.message] ?? t('Something went wrong. Please try again.', 'Etwas ist schiefgelaufen. Bitte versuche es erneut.');
}

/** Loads the trips (creating the document on first use). */
export async function refreshTrips() {
  if (trips.pending) return;
  try {
    const next = await service.read(OWNER);
    if (trips.pending || (next.revision === trips.data?.revision && next.id === trips.data?.id)) return;
    trips.data = next;
    trips.loadError = undefined;
  } catch (error) {
    trips.data = undefined;
    trips.loadError = message(error);
  }
  emit();
}

/**
 * Applies a trips command. Returns `false` if another change is in flight (unless `queue`
 * is set, then it waits). Throws with a user-facing message.
 */
export async function changeTrips(command, queue = false) {
  if (trips.pending && !queue) return false;
  while (trips.pending) await trips.pending.catch(() => {});
  trips.pending = service.change(OWNER, command);
  try {
    trips.data = await trips.pending;
    emit();
    return true;
  } catch (error) {
    throw new Error(message(error));
  } finally {
    trips.pending = undefined;
  }
}

/** The stored trips for a backup (without what is derived), or null before they are read. */
export function tripsForBackup() {
  try {
    return JSON.parse(localStorage.getItem(TRIPS_KEY))?.content ?? null;
  } catch {
    return null;
  }
}

/** Replaces the trips in this browser with those of a backup (already checked). */
export async function replaceTrips(content) {
  while (trips.pending) await trips.pending.catch(() => {});
  await repository.replace(content);
  await refreshTrips();
}

/** Keep several open tabs of this browser in step. */
window.addEventListener('storage', (event) => {
  if (event.key === TRIPS_KEY) refreshTrips();
});
