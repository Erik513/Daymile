/** The sections Data (backups) and About. */
import { activeTrip, trips } from '../trips/trips-store.mjs';
import { tripName } from '../trips/names.mjs';
import { flag, formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { store } from '../core/store.mjs';
import { hasExamples } from '../planner/examples.mjs';
import { KEEP_DAYS, listAutoBackups } from './autobackup.mjs';
import { canShareBackup, lastBackupLabel } from './backup.mjs';
import { installState } from './install.mjs';
import { panels, preferenceSelect, settingRow, settingsGroup } from './parts.mjs';

/** Fills the list of automatic copies (read from the browser's database). */
export async function fillAutoBackups() {
  const target = panels.querySelector('#auto-backups');
  if (!target) return;
  let copies = [];
  try { copies = await listAutoBackups(); } catch { copies = null; }
  if (!panels.contains(target)) return;
  if (copies === null) {
    target.innerHTML = html`<p class="hint">${t('Automatic copies are not available in this browser.', 'Automatische Kopien sind in diesem Browser nicht verfügbar.')}</p>`;
    return;
  }
  target.innerHTML = copies.length ? '<ul class="auto-backup-list">' + copies.map(({ date, savedAt, size }) => html`<li>
      <span><strong>${formatDate(date)}</strong> <span class="hint">${new Date(savedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + ' · ' + Math.max(1, Math.round(size / 1024)) + ' KB'}</span></span>
      <span class="auto-backup-actions"><button type="button" class="button secondary small" data-auto-download="${date}">${raw(icon('download'))}${t('Download', 'Herunterladen')}</button>
      <button type="button" class="button ghost small" data-auto-restore="${date}">${t('Restore', 'Wiederherstellen')}</button></span></li>`).join('') + '</ul>' :
    html`<p class="hint">${t('The first copy appears a few seconds after your next change.', 'Die erste Kopie erscheint wenige Sekunden nach deiner nächsten Änderung.')}</p>`;
}

export function dataPanel() {
  const note = html`<p class="scope-note">${raw(icon('info'))}${t('Your planner is stored only in this browser on this device. Clearing the browser data deletes it.',
    'Dein Planer ist nur in diesem Browser auf diesem Gerät gespeichert. Wer die Browserdaten löscht, löscht ihn mit.')}</p>`;
  const restore = settingRow(t('Restore backup', 'Sicherung einspielen'),
    t('Replaces everything in this browser with the backup, e.g. to move from your computer to your phone.',
      'Ersetzt alles in diesem Browser durch die Sicherung, z. B. um vom PC aufs Handy umzuziehen.'),
    html`<button type="button" class="button secondary" data-restore>${raw(icon('upload'))}${t('Choose file', 'Datei wählen')}</button>
      <input type="file" id="restore-file" accept=".json,application/json" hidden>`);
  if (!store.data) return note + restore;
  return note + settingsGroup('backup', t('Backup', 'Sicherung'), settingRow(t('Download backup', 'Sicherung herunterladen'), t('Everything you entered, with your settings, as one file.', 'Alles, was du eingetragen hast, samt Einstellungen, als eine Datei.') + ' ' + lastBackupLabel(),
    html`<button type="button" class="button secondary" data-export>${raw(icon('download'))}${t('Download', 'Herunterladen')}</button>`) +
    (canShareBackup() ? settingRow(t('Share backup', 'Sicherung teilen'), t('Send the backup to Files, a cloud drive or another app.', 'Schicke die Sicherung an Dateien, einen Cloud-Speicher oder eine andere App.'),
      html`<button type="button" class="button secondary" data-share-backup>${raw(icon('upload'))}${t('Share', 'Teilen')}</button>`) : '') +
    restore +
    settingRow(t('Backup reminder', 'Sicherungs-Erinnerung'), t('A note on Today when your last backup is this old.', 'Ein Hinweis auf „Heute“, wenn die letzte Sicherung so alt ist.'),
      preferenceSelect('backupReminder', { 30: t('Every 30 days', 'Alle 30 Tage'), 14: t('Every 14 days', 'Alle 14 Tage'), 7: t('Every 7 days', 'Alle 7 Tage'), 0: t('Off', 'Aus') }), 'pref-backupReminder'), { first: true }) +
    settingsGroup('copies', t('Automatic copies', 'Automatische Kopien'), html`<p class="hint">${t('Daymile keeps a copy of the last ' + KEEP_DAYS + ' days in this browser, e.g. to undo a mistake. They disappear when the browser data is cleared, so they do not replace a downloaded backup.',
        'Daymile behält in diesem Browser eine Kopie der letzten ' + KEEP_DAYS + ' Tage, z. B. um einen Fehler rückgängig zu machen. Sie verschwinden, wenn die Browserdaten gelöscht werden, und ersetzen deshalb keine heruntergeladene Sicherung.')}</p>
      <div id="auto-backups"></div>`) +
    settingsGroup('calendar', t('Calendar', 'Kalender'), settingRow(t('Export events', 'Termine exportieren'),
      t('All events as a calendar file (.ics) for the calendar of your phone or computer.', 'Alle Termine als Kalenderdatei (.ics) für den Kalender von Handy oder Computer.'),
      html`<button type="button" class="button secondary" data-calendar-export>${raw(icon('download'))}${t('Download', 'Herunterladen')}</button>`) +
      settingRow(t('Import events', 'Termine importieren'),
        t('Adds the events of a calendar file. What you have stays.', 'Fügt die Termine einer Kalenderdatei hinzu. Deine bleiben erhalten.'),
        html`<button type="button" class="button secondary" data-calendar-import>${raw(icon('upload'))}${t('Choose file', 'Datei wählen')}</button>`)) +
    settingsGroup('fitness-files', 'Fitness', settingRow(t('Import data', 'Daten importieren'),
      t('Body weight, steps and marks from a CSV or text file. You see first what it holds.', 'Körpergewicht, Schritte und Markierungen aus einer CSV- oder Textdatei. Du siehst vorher, was darin steht.'),
      html`<button type="button" class="button secondary" data-fitness-import>${raw(icon('upload'))}${t('Choose file', 'Datei wählen')}</button>`) +
      settingRow(t('Export data', 'Daten exportieren'), t('CSV for spreadsheets, JSON with everything including the plans.', 'CSV für Tabellenkalkulationen, JSON mit allem, auch den Plänen.'),
        html`<div class="button-row"><button type="button" class="button secondary" data-fitness-export="csv">${raw(icon('download'))}CSV</button>
          <button type="button" class="button secondary" data-fitness-export="json">${raw(icon('download'))}JSON</button></div>`)) +
    settingsGroup('trip-files', t('Trips', 'Reisen'), settingRow(t('Import a trip', 'Reise importieren'), t('A trip file; it is added as a new trip.', 'Eine Reise-Datei; sie kommt als neue Reise dazu.'),
      html`<button type="button" class="button secondary" data-trip-file-import>${raw(icon('upload'))}${t('Choose file', 'Datei wählen')}</button>`) +
      (trips.data?.trips.length ? settingRow(t('Export a trip', 'Reise exportieren'), t('One trip as a file, without its ticks.', 'Eine Reise als Datei, ohne Abgehaktes.'),
        html`<div class="button-row"><select id="export-trip" aria-label="${t('Trip', 'Reise')}">${raw(trips.data.trips.map((trip) => html`<option value="${trip.id}"${flag('selected', trip === activeTrip())}>${tripName(trip)}</option>`).join(''))}</select>
          <button type="button" class="button secondary" data-trip-file-export>${raw(icon('download'))}${t('Download', 'Herunterladen')}</button></div>`) : ''));
}

function installRow() {
  const state = installState();
  if (state === 'installed') return '';
  return settingRow(t('Install as app', 'Als App installieren'),
    t('Start Daymile from your home screen, even offline. Step-by-step for Android, iPhone and computer.',
      'Daymile vom Startbildschirm starten, auch offline. Schritt für Schritt für Android, iPhone und Computer.'),
    html`<button type="button" class="button primary" data-install>${raw(icon('download'))}${t('Show guide', 'Anleitung')}</button>`);
}

export function aboutPanel() {
  const examples = hasExamples();
  return html`<div class="about-brand"><img src="./mark.svg" width="48" height="48" alt=""><div><strong>Daymile</strong>
      <p class="hint">${t('Personal planner for tasks, routines, goals and events.', 'Persönlicher Planer für Aufgaben, Routinen, Ziele und Termine.')}</p></div></div>
    ${raw(installRow())}
    ${raw(examples ? settingRow(t('Example entries', 'Beispieleinträge'), t('Remove the built-in examples. Edited examples are kept.', 'Entfernt die mitgelieferten Beispiele. Bearbeitete bleiben erhalten.'),
      html`<button type="button" class="button secondary" data-clear-examples>${t('Remove examples', 'Beispiele entfernen')}</button>`) : '')}
    ${raw(settingRow(t('Reset this device', 'Gerät zurücksetzen'), t('Restore language, appearance and layout defaults in this browser.', 'Setzt Sprache, Darstellung und Layout in diesem Browser zurück.'),
      html`<button type="button" class="button ghost" data-reset-preferences>${t('Reset', 'Zurücksetzen')}</button>`))}`;
}
