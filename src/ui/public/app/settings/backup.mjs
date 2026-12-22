/**
 * Backups and the reminder to make one. The planner lives only in this
 * browser, so Daymile nudges you to download a copy every few days.
 */
import { addDays } from '../../../../model/shared/calendar.mjs';
import { householdContentFromSnapshot } from '../../../../model/household/snapshot.mjs';
import { contentFromSnapshot } from '../../../../model/planner/snapshot.mjs';
import { tripsContentFromSnapshot } from '../../../../model/trips/snapshot.mjs';
import { formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences, restorePreferences } from '../core/preferences.mjs';
import { allHouseholds, replaceHouseholds } from '../household/household-store.mjs';
import { replaceTrips, tripsForBackup } from '../trips/trips-store.mjs';
import { refresh, replacePlanner, store } from '../core/store.mjs';

const LAST_BACKUP = 'daymile-last-backup';
const FIRST_SEEN = 'daymile-first-seen';
const SNOOZED_UNTIL = 'daymile-backup-snoozed';

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Storage is optional. */ } };

const lastBackup = () => read(LAST_BACKUP);

/**
 * The backup file: the planner (with notes and fitness), the households next to it once there are some
 * (`households`; `household` is the open one, as older versions read it), the trips and the device settings.
 */
export function backupJson(data = store.data) {
  const households = allHouseholds();
  const trips = tripsForBackup();
  return JSON.stringify({ ...data, ...(households.length ? { household: households[0], households } : {}), ...(trips?.trips.length ? { trips } : {}), preferences: preferences() }, null, 2);
}

/** Downloads the whole planner as JSON and remembers the day. */
export function downloadBackup() {
  const link = document.createElement('a');
  link.download = 'daymile-' + store.data.today + '.json';
  link.href = URL.createObjectURL(new Blob([backupJson()], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  write(LAST_BACKUP, store.data.today);
}

const daysSince = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Whether anything was entered that would be lost with the browser data (the examples do not count). */
export const hasOwnData = (data) => ['tasks', 'routines', 'goals', 'events'].some((list) => data[list].some((entry) => !entry.sample)) ||
  data.notes.length > 0 || data.fitness.plans.length > 0 ||
  [data.fitness.weights, data.fitness.steps].some((days) => Object.keys(days).length > 0) ||
  allHouseholds().some((household) => household.articles.some((article) => !article.sample)) || (tripsForBackup()?.trips.length ?? 0) > 0;

/** Days since the last backup (or since Daymile was first used here), or null when no reminder is due. */
function backupDue(data) {
  const interval = preferences().backupReminder;
  if (!data || !interval) return null;
  if (!hasOwnData(data)) return null;
  if (!read(FIRST_SEEN)) write(FIRST_SEEN, data.today);
  const snoozed = read(SNOOZED_UNTIL);
  if (snoozed && snoozed > data.today) return null;
  const since = lastBackup() ?? read(FIRST_SEEN);
  const days = daysSince(since, data.today);
  return days >= interval ? days : null;
}

export function snoozeBackupReminder(data) {
  write(SNOOZED_UNTIL, addDays(data.today, Math.min(7, preferences().backupReminder || 7)));
}

/** The reminder card shown on Today. */
export function backupNotice(data) {
  const days = backupDue(data);
  if (days === null) return '';
  const when = lastBackup() ?
    t('Your last backup was ' + days + ' days ago.', 'Deine letzte Sicherung ist ' + days + ' Tage her.') :
    t('You have not made a backup yet.', 'Du hast noch keine Sicherung gemacht.');
  return html`<section class="backup-notice" role="note">
    <span class="tile-icon">${raw(icon('download'))}</span>
    <div><strong>${when}</strong><p class="hint">${t('Your planner is stored only in this browser. A backup protects it if the browser data is cleared.',
      'Dein Planer liegt nur in diesem Browser. Eine Sicherung schützt ihn, falls die Browserdaten gelöscht werden.')}</p></div>
    <div class="backup-actions">
      <button type="button" class="button primary small" data-action="backup-now">${t('Back up now', 'Jetzt sichern')}</button>
      <button type="button" class="button ghost small" data-action="backup-later">${t('Later', 'Später')}</button>
    </div>
  </section>`;
}

/** "Last backup: 1 Dec 2026" for the settings. */
export function lastBackupLabel() {
  const date = lastBackup();
  return date ? t('Last backup: ', 'Letzte Sicherung: ') + formatDate(date) : t('No backup yet.', 'Noch keine Sicherung.');
}

/** Whether the device can hand a file to other apps (e.g. "Save to Files" or a cloud drive on a phone). */
export function canShareBackup() {
  if (typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') return false;
  try {
    return navigator.canShare({ files: [new File(['{}'], 'daymile.json', { type: 'application/json' })] });
  } catch {
    return false;
  }
}

/** Opens the share sheet with the backup file; resolves true once it was handed over. */
export async function shareBackup() {
  const file = new File([backupJson()], 'daymile-' + store.data.today + '.json', { type: 'application/json' });
  try {
    await navigator.share({ files: [file], title: 'Daymile' });
  } catch (error) {
    if (error?.name === 'AbortError') return false;
    throw error;
  }
  write(LAST_BACKUP, store.data.today);
  return true;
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
  await replacePlanner(content);
  if (households.length) await replaceHouseholds(households);
  if (trips) await replaceTrips(trips);
  if (settings) restorePreferences(settings);
  await refresh();
}
