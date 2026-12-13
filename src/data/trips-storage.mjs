/** What of the stored trips is read outside the trips repository: the old trip planner's state and the content for a backup. */

/** Where the trips document is stored. */
export const TRIPS_KEY = 'daymile-trips';
/** Where the former stand-alone trip planner kept its trip; taken over once. */
const LEGACY_KEYS = ['trip-planner-v1', 'packliste-v2'];

/** @param {Storage} storage */
export function tripsStorage(storage) {
  return {
    /** The state of the former trip planner, or null. */
    readLegacy() {
      for (const key of LEGACY_KEYS) {
        try {
          const state = JSON.parse(storage.getItem(key));
          if (state && typeof state === 'object') return state;
        } catch { /* Try the next one. */ }
      }
      return null;
    },
    /** The stored trips for a backup (without what is derived), or null when there are none or they are damaged. */
    contentForBackup() {
      try {
        return JSON.parse(storage.getItem(TRIPS_KEY))?.content ?? null;
      } catch {
        return null;
      }
    }
  };
}
