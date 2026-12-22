/** The list of trips: open, add, delete, export, import and share them. */
import { newId } from '../../../../model/shared/ids.mjs';
import { tripFromLegacy } from '../../../../model/trips/legacy.mjs';
import { flag, formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { setPreference } from '../core/preferences.mjs';
import { storedTrip, tripName } from './names.mjs';
import { qrSvg } from './qrcode.mjs';
import { shareLink, textOfCode } from './share-code.mjs';
import { activeTrip, changeTrips, openTrip, trips } from './trips-store.mjs';
import { confirmAction, notify, notifyUndo } from '../ui/dialogs.mjs';

/* ----- The list of trips ----- */

const menu = document.querySelector('#trips-menu');

function tripDatesLabel(trip) {
  if (!trip.start) return t('No dates yet', 'Noch ohne Datum');
  return trip.end && trip.end !== trip.start ? formatDate(trip.start) + ' – ' + formatDate(trip.end) : formatDate(trip.start);
}

/** What the share section of the menu shows: the link and its QR code (set by "Link & QR code"). */
let shared;

export function renderTripsMenu() {
  if (!menu.open || !trips.data) return;
  const active = activeTrip();
  const sorted = [...trips.data.trips].sort((a, b) => (b.start || '9999').localeCompare(a.start || '9999'));
  menu.querySelector('.dialog-body').innerHTML = html`<ul class="household-choices trip-choices">${raw(sorted.map((trip) => html`<li>
      <button type="button" class="household-choice" data-trip-open="${trip.id}" aria-pressed="${trip === active}">${raw(icon('trip'))}<span><strong>${tripName(trip)}</strong><small>${tripDatesLabel(trip)}</small></span>${raw(trip === active ? icon('check') : '')}</button>
      <button type="button" class="icon-button danger" data-trip-delete="${trip.id}" aria-label="${t('Delete ', 'Löschen: ') + tripName(trip)}">${raw(icon('remove'))}</button>
    </li>`).join(''))}</ul>
    <form autocomplete="off" class="panel stack" data-trip-form="create">
      <label class="field">${t('New trip', 'Neue Reise')}<input name="destination" maxlength="200" autocomplete="off" placeholder="${t('Destination, e.g. Lisbon', 'Reiseziel, z. B. Lissabon')}"></label>
      <div class="form-footer"><button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Plan trip', 'Reise anlegen')}</span></button></div>
    </form>
    <section class="panel stack trip-transfer">
      <h3 class="subhead">${t('Export & import', 'Export & Import')}</h3>
      <div class="button-row">
        <button type="button" class="button secondary" data-trip-export${flag('disabled', !active)}>${raw(icon('download'))}<span>${t('Export this trip', 'Diese Reise exportieren')}</span></button>
        <button type="button" class="button secondary" data-trip-import-file>${raw(icon('upload'))}<span>${t('Import from file', 'Aus Datei importieren')}</span></button>
        <input type="file" id="trip-import-file" accept=".json,application/json,text/plain" hidden>
      </div>
      <details class="paste-import"><summary>${t('Paste text instead', 'Stattdessen Text einfügen')}</summary>
        <label class="field"><span class="sr-only">${t('Exported trip', 'Exportierte Reise')}</span><textarea id="trip-import-text" rows="3" maxlength="400000" placeholder="{ … }"></textarea></label>
        <div class="form-footer"><button type="button" class="button primary" data-trip-import-text>${t('Import', 'Importieren')}</button></div></details>
      <p class="hint">${t('Files from Daymile and from the former trip planner can be imported. Ticks are not shared.', 'Dateien aus Daymile und aus dem früheren Reiseplaner lassen sich importieren. Abhaken wird nicht mitgeteilt.')}</p>
    </section>
    <section class="panel stack trip-share">
      <h3 class="subhead">${t('Share', 'Teilen')}</h3>
      <div class="button-row"><button type="button" class="button secondary" data-trip-share${flag('disabled', !active)}>${raw(icon('share'))}<span>${t('Link & QR code', 'Link & QR-Code')}</span></button></div>
      ${raw(shared ? html`<label class="field">${t('Link to this trip', 'Link zu dieser Reise')}<input readonly id="trip-share-link" value="${shared.link}"></label>
        <div class="button-row"><button type="button" class="button secondary" data-trip-copy-link>${raw(icon('copy'))}<span>${t('Copy link', 'Link kopieren')}</span></button></div>
        ${raw(shared.svg ? html`<div class="qr-box" role="img" aria-label="${t('QR code of the trip', 'QR-Code der Reise')}">${raw(shared.svg)}</div>
          <p class="hint">${t('Scan it with the camera of another device: Daymile opens and offers to add the trip.', 'Mit der Kamera eines anderen Geräts scannen: Daymile öffnet sich und bietet an, die Reise hinzuzufügen.')}</p>` :
          html`<p class="hint">${t('Too much data for a QR code. Use the link or a file instead.', 'Zu viele Daten für einen QR-Code. Nimm stattdessen den Link oder eine Datei.')}</p>`)}` : html`<p class="hint">${t('Creates a link and a QR code that add a copy of this trip on another device. Ticks are not included.', 'Erzeugt einen Link und einen QR-Code, die auf einem anderen Gerät eine Kopie dieser Reise hinzufügen. Abgehakt-Stände sind nicht dabei.')}</p>`)}
    </section>`;
}

/** The open trip as a file: the same format `importTripText` reads. */
function exportTrip() {
  const trip = activeTrip();
  if (!trip) return;
  const { progress, start, end, ...stored } = trip;
  const link = document.createElement('a');
  link.download = 'daymile-reise-' + (trip.destination || 'neu').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') + '.json';
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ daymile: 'trip', version: 1, trip: stored }, null, 2)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  notify(t('Trip exported', 'Reise exportiert'));
}

/** A trip link was opened (`#trip=…`): asks before adding the trip as a new one. */
export async function offerSharedTrip() {
  if (!location.hash.startsWith('#trip=')) return;
  const hash = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const text = await textOfCode(hash.slice(1));
    const data = JSON.parse(text);
    const name = tripName(data?.trip ?? {});
    confirmAction({ title: t('Add this trip?', 'Diese Reise hinzufügen?'),
      text: t('“' + name + '” was shared with you. It is added as a new trip.', '„' + name + '“ wurde mit dir geteilt. Sie wird als neue Reise hinzugefügt.'),
      confirmLabel: t('Add trip', 'Reise hinzufügen'),
      apply: async () => { await importTripText(text); return true; } });
  } catch (error) {
    notify(error instanceof SyntaxError ? t('This link or code is damaged.', 'Dieser Link oder Code ist beschädigt.') : error.message, 'error');
  }
}

/** Adds a trip from the text of an export (as a new trip, never over an existing one). */
async function importTripText(text) {
  let data;
  text = await textOfCode(text.trim());
  try { data = JSON.parse(text); } catch { throw new Error(t('This is not a trip file.', 'Das ist keine Reise-Datei.')); }
  const stamp = new Date().toISOString();
  const trip = data?.daymile === 'trip' && data.trip && typeof data.trip === 'object' ? structuredClone(data.trip) : tripFromLegacy(data, stamp);
  if (!trip) throw new Error(t('No trip found in this file.', 'In dieser Datei wurde keine Reise gefunden.'));
  trip.id = newId();
  try {
    await changeTrips({ action: 'restoreTrip', trip }, true);
  } catch {
    throw new Error(t('This file does not contain a valid trip.', 'Diese Datei enthält keine gültige Reise.'));
  }
  openTrip(trip.id);
  // A trip that was shared or imported must be visible, also while the area is switched off.
  setPreference('pageTrips', true);
  if (menu.open) menu.close();
  location.hash = 'trips';
  notify(t('Trip imported', 'Reise importiert'));
}

export function openTripsMenu() {
  shared = undefined;
  menu.showModal();
  renderTripsMenu();
}

menu.addEventListener('click', async (event) => {
  const open = event.target.closest('[data-trip-open]');
  if (open) {
    openTrip(open.dataset.tripOpen);
    menu.close();
    return;
  }
  if (event.target.closest('[data-trip-export]')) return exportTrip();
  if (event.target.closest('[data-trip-share]')) {
    const trip = activeTrip();
    if (!trip) return;
    const link = await shareLink(trip);
    shared = { link, svg: qrSvg(link) };
    return renderTripsMenu();
  }
  if (event.target.closest('[data-trip-copy-link]')) {
    const field = menu.querySelector('#trip-share-link');
    field.select();
    try { await navigator.clipboard.writeText(field.value); } catch { document.execCommand?.('copy'); }
    return notify(t('Link copied', 'Link kopiert'));
  }
  if (event.target.closest('[data-trip-import-file]')) return menu.querySelector('#trip-import-file').click();
  if (event.target.closest('[data-trip-import-text]')) {
    try { await importTripText(menu.querySelector('#trip-import-text').value); } catch (error) { notify(error.message, 'error'); }
    return;
  }
  const remove = event.target.closest('[data-trip-delete]');
  if (!remove) return;
  const index = trips.data.trips.findIndex(({ id }) => id === remove.dataset.tripDelete);
  const trip = trips.data.trips[index];
  if (!trip) return;
  const before = storedTrip(trip);
  try {
    if (await changeTrips({ action: 'deleteTrip', tripId: trip.id }, true)) {
      renderTripsMenu();
      notifyUndo(t('“' + tripName(trip) + '” deleted', '„' + tripName(trip) + '“ gelöscht'), () => changeTrips({ action: 'restoreTrip', trip: before, index }, true));
    }
  } catch (error) {
    notify(error.message, 'error');
  }
});

menu.addEventListener('change', async (event) => {
  if (event.target.id !== 'trip-import-file') return;
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 400_000) throw new Error(t('This file is too large.', 'Diese Datei ist zu groß.'));
    await importTripText(await file.text());
  } catch (error) {
    notify(error.message, 'error');
  }
});

menu.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.dataset.tripForm !== 'create') return;
  event.preventDefault();
  event.stopPropagation();
  const id = newId();
  try {
    if (await changeTrips({ action: 'createTrip', id, destination: form.elements.destination.value }, true)) {
      openTrip(id);
      menu.close();
      notify(t('Trip added', 'Reise angelegt'));
      // A new trip starts with where and when.
      location.hash = 'trips';
    }
  } catch (error) {
    notify(error.message, 'error');
  }
});
