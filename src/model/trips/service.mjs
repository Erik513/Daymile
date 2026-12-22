/**
 * Trips service: loads the trips document from a repository (creating it on first use, with the
 * trip of the former stand-alone planner if there was one), applies commands with optimistic
 * concurrency (retrying on revision conflicts) and returns UI snapshots.
 */
import { conflict } from '../shared/errors.mjs';
import { saveWithRetry } from '../shared/retry.mjs';
import { applyTripsChange } from './commands.mjs';
import { newTrips } from './defaults.mjs';
import { tripFromLegacy } from './legacy.mjs';
import { buildTripsSnapshot } from './snapshot.mjs';

/**
 * @param {import('../../data/repository.mjs').WorkspaceRepository} repository  Stores the trips document.
 * @param {() => Date} now
 * @param {{ legacy?: () => object | null }} options  `legacy` reads the old planner's state, taken over once.
 */
export function tripsService(repository, now = () => new Date(), { legacy = () => null } = {}) {
  function create() {
    const content = newTrips();
    let trip = null;
    try { trip = tripFromLegacy(legacy(), now().toISOString()); } catch { trip = null; }
    if (trip) content.trips.push(trip);
    return content;
  }

  async function load(userId) {
    const trips = await repository.find(userId);
    if (trips) return trips;
    await repository.create(userId, create());
    return repository.find(userId);
  }

  return {
    async read(userId) {
      return buildTripsSnapshot(await load(userId));
    },

    async change(userId, command) {
      const saved = await saveWithRetry(repository, userId, () => load(userId), (content) => { applyTripsChange(content, command, { now: now() }); });
      if (saved) return buildTripsSnapshot(saved);
      throw conflict('The trips were changed at the same time. Please try again.', 'Die Reisen wurden gleichzeitig geändert. Bitte versuche es erneut.');
    }
  };
}
