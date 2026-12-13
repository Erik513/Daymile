/**
 * Automatic safety copies. Once changes settle, Daymile keeps the planner of
 * the day in this browser's database (IndexedDB), for the last seven days.
 * They protect against mistakes (a wrong restore or delete); they cannot
 * replace a downloaded backup, because clearing the browser data removes both.
 */
import { backupArchive, KEEP_DAYS } from '../../../../data/backup-archive.mjs';
import { backupJson, hasOwnData } from './backup.mjs';

export { KEEP_DAYS };

/** Wait this long after the last change before saving the copy. */
const SETTLE_MS = 4000;

const archive = backupArchive(globalThis.indexedDB);

/** Stores today's copy; the archive drops the ones beyond the last seven days. */
async function saveAutoBackup(data) {
  if (!archive.available || !data || !hasOwnData(data)) return false;
  await archive.save({ date: data.today, savedAt: Date.now(), json: backupJson(data) });
  return true;
}

let timer;
/** Saves a copy shortly after the last change; failures (private mode, full disk) stay silent. */
export function scheduleAutoBackup(data) {
  clearTimeout(timer);
  timer = setTimeout(() => { saveAutoBackup(data).catch(() => {}); }, SETTLE_MS);
}

/** `[{ date, savedAt, size }]`, newest first. */
export const listAutoBackups = () => archive.list();

/** The copy of `date` as a file, or null. */
export async function readAutoBackup(date) {
  const copy = await archive.read(date);
  return copy ? new File([copy.json], 'daymile-' + date + '.json', { type: 'application/json' }) : null;
}
