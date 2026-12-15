/**
 * The archive of the automatic safety copies: one copy per day in the browser database, the last `keep` days.
 * The database factory (`indexedDB`) is handed in; without one the archive is unavailable and every call is empty.
 */
const DATABASE = 'daymile-auto-backups';
const STORE = 'days';
/** How many days are kept. */
export const KEEP_DAYS = 7;

/**
 * @param {IDBFactory | undefined} factory
 * @returns {{ available: boolean, save(copy: { date: string, savedAt: number, json: string }): Promise<void>,
 *   list(): Promise<{ date: string, savedAt: number, size: number }[]>, read(date: string): Promise<{ date: string, json: string } | undefined> }}
 */
export function backupArchive(factory, keep = KEEP_DAYS) {
  const available = factory !== undefined && factory !== null;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = factory.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'date' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  /** Runs `work(store)` in a transaction and resolves with its request result once the transaction is complete. */
  async function transaction(mode, work) {
    const database = await openDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const tx = database.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      database.close();
    }
  }

  return {
    available,
    /** Stores the copy of a day and drops the ones beyond the last `keep` days. */
    async save(copy) {
      if (!available) return;
      await transaction('readwrite', (store) => store.put(copy));
      const dates = (await transaction('readonly', (store) => store.getAllKeys())).sort();
      const old = dates.slice(0, Math.max(0, dates.length - keep));
      if (old.length) await transaction('readwrite', (store) => { for (const date of old) store.delete(date); });
    },
    /** `[{ date, savedAt, size }]`, newest first. */
    async list() {
      if (!available) return [];
      const copies = await transaction('readonly', (store) => store.getAll());
      return copies.map(({ date, savedAt, json }) => ({ date, savedAt, size: json.length })).sort((a, b) => b.date.localeCompare(a.date));
    },
    /** The copy of `date`, or undefined. */
    read: async (date) => available ? transaction('readonly', (store) => store.get(date)) : undefined
  };
}
