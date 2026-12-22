/**
 * The trips area: the trip with its stay and route (outbound and return journey, legs, meeting
 * point and stopovers), its to-do and shopping lists and its packing list. Three pages behind one
 * switch, like the household; the bar also shows which trip is open (a tap opens the list of trips).
 * Fields save when they are left; the times on the way are recalculated at once.
 */
import { newId } from '../../../../model/ids.mjs';
import { html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { editDialog, openEdit, renderEditDialog } from './edit-dialog.mjs';
import { listsPage, packingPage } from './lists.mjs';
import { findItem, itemTitle, JOURNEY_TITLES, LIST_TITLES, tripName, withUndo } from './names.mjs';
import { routePage } from './route.mjs';
import { openTripsMenu, renderTripsMenu } from './trips-menu.mjs';
import { activeTrip, changeTrips, trips } from './trips-store.mjs';
import { areaBar, restoreButton, segmented } from '../ui/blocks.mjs';
import { openDateDialog } from '../ui/date-dialog.mjs';
import { confirmAction, notify } from '../ui/dialogs.mjs';

/** The pages of the trips area, in the order of its switch. */
export const TRIP_PAGES = ['trips', 'trip-lists', 'trip-packing'];

export const tripsInfo = () => ({
  icon: 'trip', title: t('Trips', 'Reisen'),
  description: t('Plan a trip: route, to-dos, shopping and packing.', 'Plane eine Reise: Route, To-dos, Einkauf und Packliste.')
});

/** For the header ring: ticked entries of the to-do, shopping and packing lists of the open trip. */
export function tripsProgress() {
  return activeTrip()?.progress ?? { done: 0, total: 0 };
}

/* ----- The switch with the trip picker ----- */

function tripBar(active, trip) {
  const titles = { trips: t('Trip', 'Reise'), 'trip-lists': t('Lists', 'Listen'), 'trip-packing': t('Packing', 'Packliste') };
  return areaBar(segmented({ label: t('Trips', 'Reisen'), action: 'plan-page', key: 'page', active, className: 'plan-switch',
    options: TRIP_PAGES.map((key) => [key, titles[key]]) }) + html`
    <button type="button" class="button secondary household-picker" data-action="trips-menu" aria-haspopup="dialog" title="${t('Your trips', 'Deine Reisen')}">${raw(icon('trip'))}<span>${tripName(trip)}</span>${raw(icon('chevron'))}</button>`, 'household-bar trip-bar');
}

/* ----- The page ----- */

function firstTrip() {
  return html`<section class="card welcome trip-welcome">
    <span class="tile-icon trip">${raw(icon('trip'))}</span>
    <h2>${t('Plan your first trip', 'Plane deine erste Reise')}</h2>
    <p class="hint">${t('Route and stay, to-dos, shopping and packing list in one place. Everything stays on this device.', 'Route und Unterkunft, To-dos, Einkauf und Packliste an einem Ort. Alles bleibt auf diesem Gerät.')}</p>
    <form autocomplete="off" class="shopping-add" data-trip-form="create">
      <label class="sr-only" for="trip-create">${t('Destination', 'Reiseziel')}</label>
      <input id="trip-create" name="destination" maxlength="200" autocomplete="off" placeholder="${t('Where are you going? e.g. Lisbon', 'Wohin geht es? z. B. Lissabon')}">
      <button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Plan trip', 'Reise anlegen')}</span></button>
    </form>
  </section>`;
}

/** The trips page `key`, or a loading state until the trips are read. */
export function tripsPage(key, today) {
  const data = trips.data;
  if (!data) {
    return trips.loadError ? html`<div class="card welcome"><h2>${t('The trips could not be loaded', 'Die Reisen konnten nicht geladen werden')}</h2><p class="hint">${trips.loadError}</p>${raw(restoreButton())}</div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading …', 'Wird geladen …')}"><div></div><div></div></div>`;
  }
  const trip = activeTrip(data);
  if (!trip) return firstTrip();
  const page = { trips: () => routePage(trip, today), 'trip-lists': () => listsPage(trip), 'trip-packing': () => packingPage(trip) }[key]();
  return tripBar(key, trip) + html`<div class="trip-page" data-trip="${trip.id}">${raw(page)}</div>`;
}

/** Keeps the dialogs in step with the data (another tab, an undo). */
export function renderTripsDialogs() {
  if (editDialog.open) renderEditDialog();
  renderTripsMenu();
}

/* ----- Actions on the pages ----- */

/** Runs a change of the open trip; `command` gets the trip id. */
const onTrip = (build) => (dataset) => {
  const trip = activeTrip();
  if (!trip) return;
  return changeTrips({ tripId: trip.id, ...build(dataset, trip) }, true);
};

function journeyLeg(trip, { journey, leg }) {
  return trip[journey]?.legs.find(({ id }) => id === leg);
}

/** Saves what the calendar changed (unchanged dates are left out). */
async function saveDates(commands) {
  const changed = commands.filter(Boolean);
  if (!changed.length) return;
  try {
    for (const command of changed) await changeTrips(command, true);
    notify(t('Saved', 'Gespeichert'));
  } catch (error) {
    notify(error.message, 'error');
  }
}

/** Click actions of the trip pages (wired up in app.mjs together with the planner's). */
export const tripsActions = {
  'trips-menu': openTripsMenu,
  'trip-check': onTrip(({ list, id }, trip) => ({ action: 'checkItem', list, itemId: id, done: !findItem(trip, list, id)?.item.done })),
  'trip-item-edit': ({ list, id }) => openEdit({ type: 'item', list, id }),
  'trip-category-edit': ({ id }) => openEdit({ type: 'category', id }),
  'trip-category-new': () => openEdit({ type: 'category' }),
  'trip-suggestions'() {
    const trip = activeTrip();
    if (trip) return withUndo(trip, { action: 'addSuggestions', tripId: trip.id }, t('Example entries inserted', 'Beispieleinträge eingefügt'));
  },
  'trip-item-move': onTrip(({ id, direction }) => ({ action: 'moveItem', list: 'packing', itemId: id, direction: Number(direction) })),
  'trip-item-delete'({ id }) {
    const trip = activeTrip();
    const found = trip && findItem(trip, 'packing', id);
    if (!found) return;
    const name = itemTitle(found.item);
    confirmAction({
      title: t('Delete entry?', 'Eintrag löschen?'), text: t('“' + name + '” is taken off the packing list.', '„' + name + '“ wird von der Packliste genommen.'),
      confirmLabel: t('Delete', 'Löschen'),
      apply: async () => { await withUndo(trip, { action: 'removeItem', tripId: trip.id, list: 'packing', itemId: id }, t('“' + name + '” deleted', '„' + name + '“ gelöscht')); return true; }
    });
  },
  'trip-clear'({ list }) {
    const trip = activeTrip();
    if (trip) return withUndo(trip, { action: 'clearList', tripId: trip.id, list }, t(LIST_TITLES()[list] + ' emptied', LIST_TITLES()[list] + ' geleert'));
  },
  'trip-dates'({ journey }) {
    const trip = activeTrip();
    if (!trip) return;
    const side = (name) => ({ label: JOURNEY_TITLES()[name], empty: t('open', 'offen') });
    openDateDialog({
      title: t('Outbound and return', 'Hin- und Rückfahrt'), sides: [side('outbound'), side('return')], active: journey === 'return' ? 'end' : 'start',
      start: trip.outbound.date, end: trip.return.date,
      onSave: (start, end) => saveDates([['outbound', trip.outbound.date, start], ['return', trip.return.date, end]]
        .map(([name, before, date]) => before !== date && { action: 'setJourneyDate', tripId: trip.id, journey: name, date }))
    });
  },
  'trip-stay-dates'({ side }) {
    const trip = activeTrip();
    if (!trip) return;
    openDateDialog({
      title: t('Check-in and check-out', 'Check-in und Check-out'), active: side,
      sides: [{ label: t('Check-in', 'Check-in'), empty: t('open', 'offen') }, { label: t('Check-out', 'Check-out'), empty: t('open', 'offen') }],
      start: trip.checkin, end: trip.checkout,
      onSave: (start, end) => saveDates([['checkin', trip.checkin, start], ['checkout', trip.checkout, end]]
        .map(([name, before, value]) => before !== value && { action: 'setField', tripId: trip.id, field: name, value }))
    });
  },
  'trip-meet-add': onTrip(({ journey }) => ({ action: 'addMeet', journey })),
  'trip-meet-check': onTrip(({ journey }, trip) => ({ action: 'updateMeet', journey, fields: { done: !trip[journey].meet?.done } })),
  'trip-meet-remove'({ journey }) {
    const trip = activeTrip();
    if (trip) return withUndo(trip, { action: 'removeMeet', tripId: trip.id, journey }, t('Meeting point removed', 'Treffpunkt entfernt'));
  },
  async 'trip-leg-add'({ journey }) {
    const trip = activeTrip();
    if (!trip) return;
    const id = newId();
    const after = trip[journey].legs.at(-1)?.id;
    if (await changeTrips({ action: 'addLeg', tripId: trip.id, journey, id, ...(after ? { after } : {}) }, true)) {
      const leg = activeTrip()?.[journey].legs.find((candidate) => candidate.id === id);
      document.querySelector('#trip-leg-' + journey + '-' + id + '-' + (leg?.from ? 'to' : 'from'))?.focus();
    }
  },
  'trip-leg-check': onTrip((dataset, trip) => ({ action: 'updateLeg', journey: dataset.journey, legId: dataset.leg, fields: { done: !journeyLeg(trip, dataset)?.done } })),
  'trip-leg-move': onTrip(({ journey, leg, direction }) => ({ action: 'moveLeg', journey, legId: leg, direction: Number(direction) })),
  'trip-leg-remove'({ journey, leg }) {
    const trip = activeTrip();
    const index = trip?.[journey].legs.findIndex(({ id }) => id === leg) ?? -1;
    if (index >= 0) return withUndo(trip, { action: 'removeLeg', tripId: trip.id, journey, legId: leg }, t('Leg ' + (index + 1) + ' removed', 'Etappe ' + (index + 1) + ' entfernt'));
  },
  'trip-stop-add': onTrip(({ journey, leg }) => ({ action: 'addStop', journey, legId: leg })),
  'trip-stop-check': onTrip((dataset, trip) => ({ action: 'updateStop', journey: dataset.journey, legId: dataset.leg, fields: { done: !journeyLeg(trip, dataset)?.stop?.done } })),
  'trip-stop-remove'({ journey, leg }) {
    const trip = activeTrip();
    if (trip) return withUndo(trip, { action: 'removeStop', tripId: trip.id, journey, legId: leg }, t('Stopover removed', 'Zwischenstopp entfernt'));
  },
  'trip-return-from-outbound'() {
    const trip = activeTrip();
    if (!trip) return;
    const command = { action: 'returnFromOutbound', tripId: trip.id };
    return trip.return.legs.length ? withUndo(trip, command, t('Return replaced by the reversed outbound journey', 'Rückfahrt durch die umgekehrte Hinfahrt ersetzt')) : changeTrips(command, true);
  }
};
