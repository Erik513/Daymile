/**
 * Automatic safety copies. Once changes settle, Daymile keeps the planner of
 * the day in this browser's database (IndexedDB), for the last seven days.
 * They protect against mistakes (a wrong restore or delete); they cannot
 * replace a downloaded backup, because clearing the browser data removes both.
 */
import { backupJson } from './backup.mjs';
import { household } from '../household/household-store.mjs';
import { trips } from '../trips/trips-store.mjs';

const DATABASE = 'daymile-auto-backups';
const STORE = 'days';
/** How many days are kept. */
export const KEEP_DAYS = 7;
/** Wait this long after the last change before saving the copy. */
const SETTLE_MS = 4000;

const available = () => typeof indexedDB !== 'undefined';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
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

const hasOwnData = (data) => ['tasks', 'routines', 'goals', 'events'].some((list) => data[list].some((entry) => !entry.sample)) ||
  Object.keys(data.fitness?.weights ?? {}).length > 0 || (data.fitness?.plans.length ?? 0) > 0 ||
  (household.data?.articles.some((article) => !article.sample) ?? false) || (trips.data?.trips.length ?? 0) > 0;

/** Stores today's copy and drops the ones beyond the last seven days. */
async function saveAutoBackup(data) {
  if (!available() || !data || !hasOwnData(data)) return false;
  await transaction('readwrite', (store) => store.put({ date: data.today, savedAt: Date.now(), json: backupJson(data) }));
  const dates = (await transaction('readonly', (store) => store.getAllKeys())).sort();
  const old = dates.slice(0, Math.max(0, dates.length - KEEP_DAYS));
  if (old.length) await transaction('readwrite', (store) => { for (const date of old) store.delete(date); });
  return true;
}

let timer;
/** Saves a copy shortly after the last change; failures (private mode, full disk) stay silent. */
export function scheduleAutoBackup(data) {
  clearTimeout(timer);
  timer = setTimeout(() => { saveAutoBackup(data).catch(() => {}); }, SETTLE_MS);
}

/** `[{ date, savedAt, size }]`, newest first. */
export async function listAutoBackups() {
  if (!available()) return [];
  const copies = await transaction('readonly', (store) => store.getAll());
  return copies.map(({ date, savedAt, json }) => ({ date, savedAt, size: json.length })).sort((a, b) => b.date.localeCompare(a.date));
}

/** The copy of `date` as a file, or null. */
export async function readAutoBackup(date) {
  const copy = await transaction('readonly', (store) => store.get(date));
  return copy ? new File([copy.json], 'daymile-' + date + '.json', { type: 'application/json' }) : null;
}
