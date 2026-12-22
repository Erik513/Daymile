/**
 * Client-side state of the trips: one document next to the planner and the household
 * (`daymile-trips`), stored in this browser's localStorage. One trip is open at a time;
 * which one is remembered on this device. Views subscribe with `onTripsChange`.
 */
import { tripToOpen } from '../../../../model/trips/active.mjs';
import { tripsService } from '../../../../model/trips/service.mjs';
import { documentStore } from '../core/document-store.mjs';
import { tripsDocument } from '../core/documents.mjs';
import { t } from '../core/i18n.mjs';
import { remember, remembered } from '../core/remember.mjs';

const OWNER = 'owner';

const service = tripsService(tripsDocument.repository, undefined, { legacy: tripsDocument.readLegacy });

export const trips = {
  data: undefined,
  /** User-facing message when the stored trips cannot be read. */
  loadError: undefined,
  pending: undefined,
  /** The planner day, see `setTripsDay`. */
  today: undefined
};

/** The planner day (from the loaded planner, so it follows the time zone and the day change); trips never read the clock. */
export const setTripsDay = (day) => { trips.today = day; };

/** The open trip: the one chosen last on this device, else the next one coming up, else the last one. */
export const activeTrip = (data = trips.data) => tripToOpen(data?.trips, remembered('activeTrip', ''), trips.today);

export function openTrip(id) {
  remember('activeTrip', id);
  redrawTrips();
}

const documentState = documentStore({
  state: trips,
  load: () => service.read(OWNER),
  save: (command) => service.change(OWNER, command),
  errors: {
    invalid_workspace: () => t('The saved trips are damaged.', 'Die gespeicherten Reisen sind beschädigt.'),
    storage_full: () => t('The browser storage is full.', 'Der Browser-Speicher ist voll.')
  }
});
export const onTripsChange = documentState.onChange;
export const redrawTrips = documentState.emit;
export const refreshTrips = documentState.refresh;
export const changeTrips = documentState.change;
const settle = documentState.settle;

/** The stored trips for a backup (without what is derived), or null before they are read. */
export const tripsForBackup = tripsDocument.contentForBackup;

/** Replaces the trips in this browser with those of a backup (already checked). */
export async function replaceTrips(content) {
  await settle();
  await tripsDocument.repository.replace(content);
  await refreshTrips();
}

/** Keep several open tabs of this browser in step. */
window.addEventListener('storage', (event) => {
  if (event.key === tripsDocument.key) refreshTrips();
});
