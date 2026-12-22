/**
 * The documents Daymile keeps, all in one place: which key holds what and how it is checked. The storage is
 * handed in (`localStorage` today); another place to keep the documents is chosen here.
 */
import { browserRepository, STORAGE_KEY } from './browser-repository.mjs';
import { householdIndex } from './household-index.mjs';
import { isHouseholdContent } from './household-schema.mjs';
import { isTripsContent } from './trips-schema.mjs';
import { TRIPS_KEY, tripsStorage } from './trips-storage.mjs';

/** @param {Storage} storage */
export function documents(storage) {
  return {
    planner: { key: STORAGE_KEY, repository: browserRepository(storage) },
    /** One document per household; `index` knows which exist. */
    household: {
      index: householdIndex(storage),
      repository: (key) => browserRepository(storage, { key, isContent: isHouseholdContent })
    },
    trips: { key: TRIPS_KEY, repository: browserRepository(storage, { key: TRIPS_KEY, isContent: isTripsContent }), ...tripsStorage(storage) }
  };
}
