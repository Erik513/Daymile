/**
 * Reminders that work without a server:
 *  - a counter on the app icon (Badging API) with the number of entries left for today
 *  - a short summary the first time Daymile is opened on a planner day
 * Real push notifications at a set time need a server and come later.
 */
import { notify } from '../ui/dialogs.mjs';
import { t } from '../core/i18n.mjs';
import { preferences } from '../core/preferences.mjs';
import { dueNotes } from '../notes/notes.mjs';
import { todayEntries } from './today-page.mjs';

const SUMMARY_KEY = 'daymile-last-summary';
const badgeSupported = 'setAppBadge' in navigator;
let lastBadge;

export const appBadgeSupported = () => badgeSupported;

/** Shows the number of entries still to do today on the app icon (installed app only). */
export function updateAppBadge(data) {
  if (!badgeSupported) return;
  const count = data && preferences().appBadge ? todayEntries(data).remaining : 0;
  if (count === lastBadge) return;
  lastBadge = count;
  const request = count ? navigator.setAppBadge(count) : navigator.clearAppBadge();
  request.catch(() => { /* The browser may refuse badges, e.g. when the app is not installed. */ });
}

function summaryText({ now, overdue, soon }) {
  if (!now.length) {
    return soon.length ?
      t('Nothing due today. ' + soon.length + ' due soon.', 'Heute ist nichts fällig. ' + soon.length + ' bald fällig.') :
      t('Nothing due today. Enjoy your day!', 'Heute ist nichts fällig. Genieß den Tag!');
  }
  const things = now.length === 1 ? t('1 thing', '1 Sache') : t(now.length + ' things', now.length + ' Dinge');
  const late = overdue ? t(', ' + overdue + ' of them overdue', ', davon ' + overdue + ' überfällig') : '';
  return t('Today: ' + things + ' to do' + late + '.', 'Heute: ' + things + ' zu tun' + late + '.');
}

/** Shows a one-line overview the first time Daymile opens on a new planner day (`show` false: only counts the day as done). */
export function showDailySummary(data, show = true) {
  if (!data || !preferences().dailySummary) return;
  let last;
  try { last = localStorage.getItem(SUMMARY_KEY); } catch { /* Storage is optional. */ }
  if (last === data.today) return;
  try { localStorage.setItem(SUMMARY_KEY, data.today); } catch { /* Show it anyway. */ }
  if (!show) return;
  const entries = todayEntries(data);
  const notes = preferences().pageNotes ? dueNotes(data).length : 0;
  const reminded = notes ? ' ' + (notes === 1 ? t('1 note reminder.', '1 Notiz-Erinnerung.') : t(notes + ' note reminders.', notes + ' Notiz-Erinnerungen.')) : '';
  notify(summaryText(entries) + reminded, entries.overdue ? 'warning' : 'info', 7000);
}
