/**
 * Which households exist in this browser and which one is open. Each household is its own document (see
 * browser-repository.mjs); this index is a small extra entry `{ active, keys }` next to them. The storage
 * (`localStorage` or an object with getItem/setItem/removeItem) is handed in.
 */
import { isHouseholdContent } from './household-schema.mjs';

/** The first household; further ones are stored under `daymile-household-<id>`. */
export const HOUSEHOLD_KEY = 'daymile-household';
/** The key of the index itself. */
export const HOUSEHOLDS_KEY = 'daymile-households';

/** @param {Storage} storage */
export function householdIndex(storage) {
  return {
    /** The households and the open one; a damaged or missing index gives just the first household. */
    read() {
      let index;
      try { index = JSON.parse(storage.getItem(HOUSEHOLDS_KEY)); } catch { index = null; }
      // Only household documents (never the index itself), each once.
      const listed = Array.isArray(index?.keys) ? [...new Set(index.keys)] : [];
      const keys = listed.length && listed.every((key) => typeof key === 'string' && key.startsWith(HOUSEHOLD_KEY) && key !== HOUSEHOLDS_KEY) ? listed : [HOUSEHOLD_KEY];
      return { keys, active: keys.includes(index?.active) ? index.active : keys[0] };
    },
    write({ active, keys }) {
      try { storage.setItem(HOUSEHOLDS_KEY, JSON.stringify({ active, keys })); } catch { /* The first household still works. */ }
    },
    /** Deletes the stored document of a household. */
    remove(key) {
      try { storage.removeItem(key); } catch { /* Already gone. */ }
    },
    /** The stored content of a household as it is saved, or null when it is missing or damaged. */
    content(key) {
      try {
        const content = JSON.parse(storage.getItem(key))?.content;
        return isHouseholdContent(content) ? content : null;
      } catch { return null; }
    },
    /** Whether `key` is the index (for the storage event of other tabs). */
    isIndexKey: (key) => key === HOUSEHOLDS_KEY
  };
}
