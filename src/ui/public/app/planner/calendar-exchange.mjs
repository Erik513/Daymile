/** Moving events between Daymile and another calendar as a calendar file (.ics). */
import { eventKey, isPast, readCalendarFile, toCalendarFile } from '../../../../model/planner/calendar-file.mjs';
import { t } from '../core/i18n.mjs';
import { change, store } from '../core/store.mjs';
import { toggle } from '../ui/blocks.mjs';
import { confirmAction, notify } from '../ui/dialogs.mjs';
import { downloadTextFile } from '../ui/download.mjs';

export function exportCalendar(events, name = 'daymile-' + store.data.today) {
  if (!events.length) return notify(t('There are no events yet.', 'Es gibt noch keine Termine.'));
  downloadTextFile(name.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.ics', toCalendarFile(events), 'text/calendar');
}

/** Shows what a file holds and adds the events that are not there yet. */
export async function importCalendar(file) {
  try {
    if (file.size > 5_000_000) throw new Error(t('This file is too large.', 'Diese Datei ist zu groß.'));
    const { events, simplified } = readCalendarFile(await file.text(), store.data.timeZone);
    const known = new Set(store.data.events.map(eventKey));
    const fresh = events.filter((event) => !known.has(eventKey(event)));
    const coming = fresh.filter((event) => !isPast(event, store.data.today));
    const past = fresh.length - coming.length;
    if (!events.length) throw new Error(t('No events found in this file.', 'In dieser Datei wurden keine Termine gefunden.'));
    if (!fresh.length) return notify(t('All events of this file are already there.', 'Alle Termine dieser Datei sind schon da.'));
    const text = [
      t('New upcoming events: ' + coming.length + '.', 'Neue kommende Termine: ' + coming.length + '.'),
      events.length - fresh.length ? t('Already there: ' + (events.length - fresh.length) + '.', 'Schon vorhanden: ' + (events.length - fresh.length) + '.') : '',
      simplified ? t('Repetitions read as one date only: ' + simplified + '.', 'Wiederholungen, die nur als einzelner Termin gelesen werden: ' + simplified + '.') : ''
    ].filter(Boolean).join(' ');
    confirmAction({
      title: t('Import events?', 'Termine importieren?'),
      text,
      option: past ? toggle({ attributes: 'data-with-past', checked: !coming.length, text: t('Also past events (' + past + ')', 'Auch vergangene Termine (' + past + ')') }) : '',
      confirmLabel: t('Import', 'Importieren'),
      adds: true,
      async apply() {
        const chosen = document.querySelector('#confirm-option [data-with-past]')?.checked ? fresh : coming;
        if (!await change({ action: 'importEvents', events: chosen }, true)) return false;
        notify(t('Events imported: ', 'Importierte Termine: ') + chosen.length);
        return true;
      }
    });
  } catch (error) {
    notify(error.message, 'error');
  }
}
