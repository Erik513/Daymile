/** What is typed on the trip pages: fields save when left, quick inputs add to a list. */
import { newId } from '../../../../model/ids.mjs';
import { parseDuration, toMinutes } from '../../../../model/trips/journey.mjs';
import { t } from '../core/i18n.mjs';
import { packing } from './lists.mjs';
import { activeTrip, changeTrips, openTrip, redrawTrips } from './trips-store.mjs';
import { notify } from '../ui/dialogs.mjs';

/* ----- Fields: saved when left ----- */

/** "130" typed on a number pad means 1:30; otherwise as `parseDuration` reads it. */
function durationOf(text) {
  const value = text.trim();
  if (/^\d{3,4}$/.test(value)) return Number(value.slice(0, -2)) * 60 + Math.min(59, Number(value.slice(-2)));
  return parseDuration(value);
}

const COMMANDS = {
  field: (tripId, { name }, value) => ({ action: 'setField', tripId, field: name, value }),
  'journey-date': (tripId, { journey }, value) => ({ action: 'setJourneyDate', tripId, journey, date: value }),
  meet: (tripId, { journey, name }, value) => ({ action: 'updateMeet', tripId, journey, fields: { [name]: value } }),
  leg: (tripId, { journey, leg, name }, value) => ({ action: 'updateLeg', tripId, journey, legId: leg, fields: { [name]: value } }),
  item: (tripId, { journey, leg, name }, value) => ({ action: 'updateItem', tripId, list: journey, itemId: leg, fields: { [name]: value } }),
  stop: (tripId, { journey, leg, name }, value) => ({ action: 'updateStop', tripId, journey, legId: leg, fields: { [name]: value } })
};

let quietRender = false;
/** True once for the draw that follows a change already visible in the page. */
export const isQuietTripRender = () => quietRender;

/** Saves a trip field that was changed; returns false if `element` is not one. */
export function saveTripField(element) {
  const { tripInput: kind } = element.dataset;
  const trip = activeTrip();
  if (!kind || !trip || !Object.hasOwn(COMMANDS, kind)) return false;
  let value = element.value;
  let { dataset } = element;
  // Tickets name the arrival, not how long it takes: it is stored as the duration from the departure on.
  if (dataset.name === 'arrival') {
    const leg = trip[dataset.journey].legs.find(({ id }) => id === dataset.leg);
    if (value && !leg?.time) {
      notify(t('Enter the departure first.', 'Trag zuerst die Abfahrt ein.'), 'error');
      element.value = '';
      return true;
    }
    // A way over more than a day keeps its full days.
    value = value ? (toMinutes(value) - toMinutes(leg.time) + 1440) % 1440 + Math.floor((leg.duration ?? 0) / 1440) * 1440 : null;
    dataset = { ...dataset, name: 'duration' };
  }
  if (element.dataset.name === 'duration') {
    value = durationOf(element.value);
    if (value === null && element.value.trim()) {
      notify(t('Enter the duration as hours and minutes, e.g. 1:30.', 'Gib die Dauer in Stunden und Minuten ein, z. B. 1:30.'), 'error');
      element.setAttribute('aria-invalid', 'true');
      return true;
    }
    element.removeAttribute('aria-invalid');
  }
  // A name or quantity typed in the list is already on screen: no redraw (it would swallow the tap that left the field).
  quietRender = kind === 'item' && element.dataset.name !== 'categoryId';
  changeTrips(COMMANDS[kind](trip.id, dataset, value), true)
    // Fields save themselves when left, so say so (ticks show it on their own).
    .then((saved) => { if (saved && element.type !== 'checkbox') notify(t('Saved', 'Gespeichert')); })
    .catch((error) => { quietRender = false; notify(error.message, 'error'); redrawTrips(); })
    .finally(() => { quietRender = false; });
  return true;
}

/* ----- Forms: quick input and the first trip ----- */

export async function submitTripForm(form, event) {
  event.preventDefault();
  try {
    if (form.dataset.tripForm === 'create') {
      const id = newId();
      if (await changeTrips({ action: 'createTrip', id, destination: form.elements.destination.value }, true)) {
        openTrip(id);
        notify(t('Trip added', 'Reise angelegt'));
      }
      return;
    }
    const trip = activeTrip();
    const title = form.elements.title.value.trim();
    if (!trip || !title) {
      form.elements.title.focus();
      return;
    }
    const { list } = form.dataset;
    if (list === 'packing') packing.categoryId = form.elements.categoryId.value;
    if (await changeTrips({ action: 'addItem', tripId: trip.id, list, title, categoryId: packing.categoryId }, true)) {
      const fresh = document.querySelector('#trip-add-' + list);
      if (fresh) {
        fresh.value = '';
        fresh.focus({ preventScroll: true });
      }
    }
  } catch (error) {
    notify(error.message, 'error');
  }
}
