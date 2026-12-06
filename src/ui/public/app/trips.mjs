/**
 * The trips area: the trip with its stay and route (outbound and return journey, legs, meeting
 * point and stopovers), its to-do and shopping lists and its packing list. Three pages behind one
 * switch, like the household; the bar also shows which trip is open (a tap opens the list of trips).
 * Fields save when they are left; the times on the way are recalculated at once.
 */
import { daysBetween } from '../../../model/calendar.mjs';
import { ENGLISH_NAMES, TRAVEL_MODES } from '../../../model/trips/defaults.mjs';
import { arrivals, clockOf, formatDuration, journeySummary, meetEnd, parseDuration, stopUntil } from '../../../model/trips/journey.mjs';
import { notify, notifyUndo } from './dialogs.mjs';
import { flag, formatDate, html, raw } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { activeTrip, changeTrips, openTrip, trips } from './trips-store.mjs';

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

const JOURNEY_TITLES = () => ({ outbound: t('Outbound', 'Hinfahrt'), return: t('Return', 'Rückfahrt') });
const LIST_TITLES = () => ({ todos: t('To-dos', 'To-dos'), shopping: t('Shopping', 'Einkauf'), packing: t('Packing list', 'Packliste') });

/** The name of a trip as shown: its destination, else "New trip". */
export const tripName = (trip) => trip.destination || t('New trip', 'Neue Reise');
/** Untouched suggestions and default categories are shown in the app's language. */
const itemTitle = (item) => item.key ? t(ENGLISH_NAMES['item:' + item.key] ?? item.title, item.title) : item.title;
const categoryName = (category) => category.key ? t(ENGLISH_NAMES['category:' + category.key] ?? category.name, category.name) : category.name;

/** The stored form of a trip from the snapshot, for undo. */
const storedTrip = ({ progress, start, end, ...trip }) => structuredClone(trip);

/** Runs `command` and offers to take it back by putting the whole trip back as it was. */
async function withUndo(trip, command, message) {
  const before = storedTrip(trip);
  if (!await changeTrips(command, true)) return;
  notifyUndo(message, () => changeTrips({ action: 'restoreTrip', trip: before }, true), t('Restored', 'Wiederhergestellt'));
}

/* ----- Small parts ----- */

/** "about 14:28" with "+1 day" when it is on a later day. */
function clockLabel({ time, days }) {
  return time + (days ? ' (+' + days + ' ' + (days === 1 ? t('day', 'Tag') : t('days', 'Tage')) + ')' : '');
}
function durationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours && rest ? t(hours + ' h ' + rest + ' min', hours + ' Std. ' + rest + ' Min.') : hours ? t(hours + ' h', hours + ' Std.') : t(rest + ' min', rest + ' Min.');
}

const mapsSearch = (place) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place);
const mapsRoute = (from, to, mode) => {
  const travel = /auto|taxi|mitfahr|car|carpool/i.test(mode) ? 'driving' : /bahn|zug|bus|fähre|train|ferry|tram|metro/i.test(mode) ? 'transit' :
    /fuß|foot|walk/i.test(mode) ? 'walking' : /rad|bike/i.test(mode) ? 'bicycling' : '';
  return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(from) + '&destination=' + encodeURIComponent(to) + (travel ? '&travelmode=' + travel : '');
};
const mapLink = (href, label) => html`<a class="icon-button trip-map" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}">${raw(icon('pin'))}</a>`;

/** "https://" in front of a typed address, and only http(s) links (never javascript: and the like). */
export function webLink(value) {
  let text = String(value ?? '').trim();
  if (!text) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
  try {
    const url = new URL(text);
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

/** A field of the trip. `input` names what it changes: `{ kind, name, journey?, leg? }`. */
function input({ kind, name, journey = '', leg = '', type = 'text', value = '', label, placeholder = '', extra = '' }) {
  const id = ['trip', kind, journey, leg, name].filter(Boolean).join('-');
  const attributes = html`id="${id}" data-trip-input="${kind}" data-name="${name}" data-journey="${journey}" data-leg="${leg}" aria-label="${label}"`;
  if (type === 'textarea') return html`<textarea ${raw(attributes)} rows="3" maxlength="4000">${value}</textarea>`;
  if (type === 'duration') {
    return html`<input ${raw(attributes)} inputmode="decimal" autocomplete="off" maxlength="8" placeholder="0:00" value="${value == null ? '' : formatDuration(value)}" title="${t('Hours:minutes, e.g. 1:30', 'Stunden:Minuten, z. B. 1:30')}">`;
  }
  return html`<input ${raw(attributes)} type="${type}" autocomplete="off" value="${value}"${raw(placeholder ? html` placeholder="${placeholder}"` : '')}${raw(extra)}>`;
}

const field = (label, control, className = '') => html`<label class="field${raw(className ? ' ' + className : '')}">${label}${raw(control)}</label>`;

const checkButton = (action, done, label, attributes) => html`<button type="button" class="check${raw(done ? ' is-done' : '')}" data-action="${action}" ${raw(attributes)} aria-pressed="${done}" aria-label="${label}"><span class="check-box">${raw(done ? icon('check') : '')}</span></button>`;

/* ----- The switch with the trip picker ----- */

function tripBar(active, trip) {
  const titles = { trips: t('Trip', 'Reise'), 'trip-lists': t('Lists', 'Listen'), 'trip-packing': t('Packing', 'Packliste') };
  return html`<div class="household-bar trip-bar area-bar"><div class="segmented plan-switch" role="group" aria-label="${t('Trips', 'Reisen')}">${raw(TRIP_PAGES.map((key) =>
    html`<button type="button" data-action="plan-page" data-page="${key}" aria-pressed="${key === active}">${titles[key]}</button>`).join(''))}</div>
    <button type="button" class="button secondary household-picker" data-action="trips-menu" aria-haspopup="dialog" title="${t('Your trips', 'Deine Reisen')}">${raw(icon('trip'))}<span>${tripName(trip)}</span>${raw(icon('chevron'))}</button></div>`;
}

/* ----- The trip: stay and route ----- */

/** "In 12 days", "Today", "On the road", "Over": when the trip is, seen from today. */
function countdown(trip, today) {
  if (!trip.start) return '';
  const until = daysBetween(today, trip.start);
  if (until > 1) return t('In ' + until + ' days', 'In ' + until + ' Tagen');
  if (until === 1) return t('Tomorrow', 'Morgen');
  if (until === 0) return t('Today', 'Heute');
  return trip.end >= today ? t('On the road', 'Unterwegs') : t('Over', 'Vorbei');
}

function infoCard(trip, today) {
  const f = (name, label, options = {}) => input({ kind: 'field', name, value: trip[name], label, ...options });
  const link = webLink(trip.lodgingUrl);
  const stayWarning = trip.checkin && trip.checkout && trip.checkout < trip.checkin;
  const when = countdown(trip, today);
  return html`<section class="card list-card trip-card">
    <header class="card-head"><div class="card-title"><span class="tile-icon trip">${raw(icon('trip'))}</span><h2>${t('Trip & stay', 'Reise & Unterkunft')}</h2></div>
      <span class="badge" id="trip-countdown" data-live data-status="${when ? 'open' : ''}"${flag('hidden', !when)}>${when}</span></header>
    <div class="trip-fields">
      ${raw(field(t('Destination', 'Reiseziel'), f('destination', t('Destination', 'Reiseziel'), { placeholder: t('e.g. Lisbon', 'z. B. Lissabon') })))}
      ${raw(field(t('Accommodation', 'Unterkunft'), f('lodging', t('Accommodation', 'Unterkunft'))))}
      <div class="field wide"><label for="trip-field-lodgingUrl">${t('Link to the accommodation', 'Link zur Unterkunft')}</label>
        <div class="trip-with-button">${raw(f('lodgingUrl', t('Link to the accommodation', 'Link zur Unterkunft'), { type: 'url', placeholder: 'https://…', extra: ' inputmode="url" spellcheck="false" autocapitalize="off"' }))}
          ${raw(link ? html`<a class="icon-button" href="${link}" target="_blank" rel="noopener noreferrer" aria-label="${t('Open the link', 'Link öffnen')}" title="${t('Open the link', 'Link öffnen')}">${raw(icon('external'))}</a>` : '')}</div></div>
      <div class="field wide"><label for="trip-field-address">${t('Address', 'Adresse')}</label>
        <div class="trip-with-button">${raw(f('address', t('Address', 'Adresse')))}${raw(trip.address ? mapLink(mapsSearch(trip.address), t('Show on the map', 'Auf der Karte zeigen')) : '')}</div></div>
      <div class="field"><span>${t('Check-in', 'Check-in')}</span><div class="trip-pair">${raw(f('checkin', t('Check-in date', 'Check-in-Datum'), { type: 'date' }))}${raw(f('checkinTime', t('Check-in time', 'Check-in-Uhrzeit'), { type: 'time' }))}</div></div>
      <div class="field"><span>${t('Check-out', 'Check-out')}</span><div class="trip-pair">${raw(f('checkout', t('Check-out date', 'Check-out-Datum'), { type: 'date' }))}${raw(f('checkoutTime', t('Check-out time', 'Check-out-Uhrzeit'), { type: 'time' }))}</div></div>
      <p class="form-error wide" id="trip-stay-warning" data-live role="status"${flag('hidden', !stayWarning)}>${stayWarning ? t('Check-out is before check-in.', 'Der Check-out liegt vor dem Check-in.') : ''}</p>
      ${raw(field(t('Notes', 'Notizen'), f('notes', t('Notes', 'Notizen'), { type: 'textarea' }), 'wide'))}
    </div>
  </section>`;
}

/** "08:15 – about 15:00 (6 h 45 min)", or the travel time when departures are missing. */
function summaryText(journey) {
  const summary = journeySummary(journey);
  if (summary.start) return summary.start + ' – ' + t('about ', 'ca. ') + clockLabel(summary.arrival) + ' (' + durationLabel(summary.elapsed) + ')';
  const parts = [];
  if (summary.travel) parts.push(t('Travel time about ', 'Fahrzeit ca. ') + durationLabel(summary.travel));
  if (summary.arrival) parts.push(t('arrival about ', 'Ankunft ca. ') + clockLabel(summary.arrival));
  return parts.join(' · ');
}

function meetBlock(trip, name, meet) {
  const base = { kind: 'meet', journey: name };
  const leave = meet.time && meet.duration ? meetEnd(meet) : '';
  return html`<div class="leg meet${raw(meet.done ? ' is-done' : '')}">
    <div class="leg-head">${raw(checkButton('trip-meet-check', meet.done, t('Meeting point reached', 'Treffpunkt erreicht'), html`data-journey="${name}"`))}
      <strong class="leg-title">${raw(icon('pin'))}${t('Meeting point', 'Treffpunkt')}</strong>
      <span class="leg-tools"><button type="button" class="icon-button danger" data-action="trip-meet-remove" data-journey="${name}" aria-label="${t('Remove the meeting point', 'Treffpunkt entfernen')}">${raw(icon('remove'))}</button></span></div>
    <div class="leg-grid">
      ${raw(field(t('Place', 'Ort'), input({ ...base, name: 'place', value: meet.place, label: t('Meeting point', 'Treffpunkt') }), 'wide'))}
      ${raw(field(t('Time', 'Uhrzeit'), input({ ...base, name: 'time', type: 'time', value: meet.time, label: t('Time at the meeting point', 'Uhrzeit am Treffpunkt') })))}
      ${raw(field(t('Wait', 'Wartezeit'), input({ ...base, name: 'duration', type: 'duration', value: meet.duration, label: t('Wait at the meeting point', 'Wartezeit am Treffpunkt') })))}
    </div>
    <div class="leg-foot"><span class="row-text" id="trip-meet-${name}-leave" data-live>${leave ? t('Departure about ', 'Abfahrt ca. ') + leave : ''}</span>
      ${raw(meet.place ? mapLink(mapsSearch(meet.place), t('Show on the map', 'Auf der Karte zeigen')) : '')}</div>
  </div>`;
}

function stopBlock(name, leg) {
  const stop = leg.stop;
  const base = { kind: 'stop', journey: name, leg: leg.id };
  const until = stopUntil(stop);
  return html`<div class="leg-stop${raw(stop.done ? ' is-done' : '')}">
    <div class="leg-head">${raw(checkButton('trip-stop-check', stop.done, t('Stopover done', 'Zwischenstopp erledigt'), html`data-journey="${name}" data-leg="${leg.id}"`))}
      <strong class="leg-title">${raw(icon('clock'))}${t('Stopover', 'Zwischenstopp')}</strong>
      <span class="leg-tools"><button type="button" class="icon-button danger" data-action="trip-stop-remove" data-journey="${name}" data-leg="${leg.id}" aria-label="${t('Remove the stopover', 'Zwischenstopp entfernen')}">${raw(icon('remove'))}</button></span></div>
    <div class="leg-grid">
      ${raw(field(t('Place', 'Ort'), input({ ...base, name: 'place', value: stop.place, label: t('Place of the stopover', 'Ort des Zwischenstopps') }), 'wide'))}
      ${raw(field(t('Arrival', 'Ankunft'), input({ ...base, name: 'from', type: 'time', value: stop.from, label: t('Arrival at the stopover', 'Ankunft am Zwischenstopp') })))}
      ${raw(field(t('Stay', 'Aufenthalt'), input({ ...base, name: 'duration', type: 'duration', value: stop.duration, label: t('Stay at the stopover', 'Aufenthalt am Zwischenstopp') })))}
    </div>
    <div class="leg-foot"><span class="row-text" id="trip-stop-${leg.id}-until" data-live>${until ? t('Onward about ', 'Weiter ca. ') + until : ''}</span>
      ${raw(stop.place ? mapLink(mapsSearch(stop.place), t('Show on the map', 'Auf der Karte zeigen')) : '')}</div>
  </div>`;
}

function legBlock(name, journey, leg, index, arrival) {
  const base = { kind: 'leg', journey: name, leg: leg.id };
  const number = index + 1;
  const label = t('Leg ', 'Etappe ') + number;
  const arrivalText = arrival === null ? '' : t('Arrival about ', 'Ankunft ca. ') + clockLabel(clockOf(arrival));
  return html`<div class="leg${raw(leg.done ? ' is-done' : '')}">
    <div class="leg-head">${raw(checkButton('trip-leg-check', leg.done, label + t(' done', ' erledigt'), html`data-journey="${name}" data-leg="${leg.id}"`))}
      <strong class="leg-title"><span class="leg-number">${number}</span>${leg.mode || t('Leg', 'Etappe')}</strong>
      <span class="leg-tools">
        <button type="button" class="icon-button" data-action="trip-leg-move" data-direction="-1" data-journey="${name}" data-leg="${leg.id}" aria-label="${t('Move up: ', 'Nach oben: ') + label}"${flag('disabled', index === 0)}>${raw(icon('up'))}</button>
        <button type="button" class="icon-button" data-action="trip-leg-move" data-direction="1" data-journey="${name}" data-leg="${leg.id}" aria-label="${t('Move down: ', 'Nach unten: ') + label}"${flag('disabled', index === journey.legs.length - 1)}>${raw(icon('down'))}</button>
        <button type="button" class="icon-button danger" data-action="trip-leg-remove" data-journey="${name}" data-leg="${leg.id}" aria-label="${t('Remove ', 'Entfernen: ') + label}">${raw(icon('remove'))}</button></span></div>
    <div class="leg-grid">
      ${raw(field(t('From', 'Start'), input({ ...base, name: 'from', value: leg.from, label: t('Start of ', 'Start von ') + label })))}
      ${raw(field(t('To', 'Ziel'), input({ ...base, name: 'to', value: leg.to, label: t('Destination of ', 'Ziel von ') + label })))}
      ${raw(field(t('Departure', 'Abfahrt'), input({ ...base, name: 'time', type: 'time', value: leg.time, label: t('Departure of ', 'Abfahrt von ') + label })))}
      ${raw(field(t('Duration', 'Dauer'), input({ ...base, name: 'duration', type: 'duration', value: leg.duration, label: t('Duration of ', 'Dauer von ') + label })))}
      ${raw(field(t('Transport', 'Verkehrsmittel'), input({ ...base, name: 'mode', value: leg.mode, label: t('Transport of ', 'Verkehrsmittel von ') + label, placeholder: t('e.g. train', 'z. B. Bahn'), extra: ' list="trip-modes"' }), 'wide'))}
    </div>
    <div class="leg-foot"><span class="row-text" id="trip-leg-${leg.id}-arrival" data-live>${arrivalText}</span>
      ${raw(leg.from && leg.to ? mapLink(mapsRoute(leg.from, leg.to, leg.mode), t('Route on the map', 'Route auf der Karte')) : '')}
      ${raw(leg.stop ? '' : html`<button type="button" class="button ghost small" data-action="trip-stop-add" data-journey="${name}" data-leg="${leg.id}">${raw(icon('plus'))}<span>${t('Stopover', 'Zwischenstopp')}</span></button>`)}</div>
    ${raw(leg.stop ? stopBlock(name, leg) : '')}
  </div>`;
}

function journeyCard(trip, name) {
  const journey = trip[name];
  const times = arrivals(journey);
  const legs = journey.legs.map((leg, index) => legBlock(name, journey, leg, index, times[index])).join('');
  const backwards = name === 'return' && trip.return.date && trip.outbound.date && trip.return.date < trip.outbound.date;
  const empty = !journey.meet && !journey.legs.length ?
    html`<p class="hint trip-empty">${name === 'outbound' ? t('Add the legs of your way there, e.g. train to the airport, then the flight.', 'Lege die Etappen der Hinfahrt an, z. B. Bahn zum Flughafen, dann der Flug.') :
      t('Add the legs of your way back, or take them from the outbound journey.', 'Lege die Etappen der Rückfahrt an oder übernimm sie aus der Hinfahrt.')}</p>` : '';
  const reverse = name === 'return' && trip.outbound.legs.length ?
    html`<button type="button" class="button secondary small" data-action="trip-return-from-outbound" title="${t('Reverse the outbound legs', 'Etappen der Hinfahrt umgekehrt übernehmen')}">${raw(icon('swap'))}<span>${t('From outbound', 'Aus Hinfahrt')}</span></button>` : '';
  return html`<section class="card list-card trip-card trip-journey">
    <header class="card-head"><div class="card-title"><span class="tile-icon trip">${raw(icon(name === 'outbound' ? 'right' : 'left'))}</span><h2>${JOURNEY_TITLES()[name]}</h2></div>
      <div class="card-actions">${raw(reverse)}</div></header>
    <p class="row-text trip-summary" id="trip-summary-${name}" data-live>${summaryText(journey)}</p>
    <div class="trip-fields">${raw(field(t('Date', 'Datum'), input({ kind: 'journey-date', name: 'date', journey: name, type: 'date', value: journey.date, label: t('Date of the ', 'Datum der ') + JOURNEY_TITLES()[name] })))}
      <p class="form-error" id="trip-${name}-warning" data-live role="status"${flag('hidden', !backwards)}>${backwards ? t('The return is before the outbound journey.', 'Die Rückfahrt liegt vor der Hinfahrt.') : ''}</p></div>
    ${raw(empty)}
    ${raw(journey.meet ? meetBlock(trip, name, journey.meet) : '')}
    ${raw(legs)}
    <div class="trip-add">
      ${raw(journey.meet ? '' : html`<button type="button" class="button ghost" data-action="trip-meet-add" data-journey="${name}">${raw(icon('pin'))}<span>${t('Meeting point', 'Treffpunkt')}</span></button>`)}
      <button type="button" class="button secondary" data-action="trip-leg-add" data-journey="${name}">${raw(icon('plus'))}<span>${t('Leg', 'Etappe')}</span></button>
    </div>
  </section>`;
}

const modeList = () => html`<datalist id="trip-modes">${raw(TRAVEL_MODES.map(([german, english]) => html`<option value="${t(english, german)}"></option>`).join(''))}</datalist>`;

function routePage(trip, today) {
  return infoCard(trip, today) + journeyCard(trip, 'outbound') + journeyCard(trip, 'return') + modeList();
}

/* ----- Lists: to-dos, shopping, packing ----- */

function itemRow(list, item) {
  const title = itemTitle(item);
  return html`<li class="row trip-row${raw(item.done ? ' is-done' : '')}">
    ${raw(checkButton('trip-check', item.done, title, html`data-list="${list}" data-id="${item.id}"`))}
    <div class="row-body"><button type="button" class="entry-title opens" data-action="trip-item-edit" data-list="${list}" data-id="${item.id}" aria-haspopup="dialog"><span>${title}</span></button></div>
    <span class="shopping-amount">${item.quantity ?? ''}</span>
    <button type="button" class="icon-button" data-action="trip-item-edit" data-list="${list}" data-id="${item.id}" aria-haspopup="dialog" aria-label="${t('Edit ', 'Bearbeiten: ') + title}">${raw(icon('more'))}</button>
  </li>`;
}

const counted = (items) => items.filter((item) => item.done).length + '/' + items.length;

function addForm(list, placeholder, extra = '') {
  return html`<form autocomplete="off" class="shopping-add trip-add-form${raw(extra ? ' has-select' : '')}" data-trip-form="add" data-list="${list}">
    <label class="sr-only" for="trip-add-${list}">${t('Add to ', 'Hinzufügen zu ') + LIST_TITLES()[list]}</label>
    <input id="trip-add-${list}" name="title" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="${placeholder}">
    ${raw(extra)}
    <button type="submit" class="button primary" aria-label="${t('Add', 'Hinzufügen')}">${raw(icon('plus'))}<span>${t('Add', 'Hinzufügen')}</span></button>
  </form>`;
}

const clearButton = (list, count) => count ? html`<button type="button" class="button ghost small" data-action="trip-clear" data-list="${list}" aria-label="${t('Empty the list: ', 'Liste leeren: ') + LIST_TITLES()[list]}" title="${t('Empty the list', 'Liste leeren')}">${raw(icon('remove'))}<span>${t('Empty', 'Leeren')}</span></button>` : '';

function simpleList(trip, list) {
  const items = trip[list];
  const [iconName, placeholder, emptyText] = list === 'todos' ?
    ['task', t('e.g. book the hotel', 'z. B. Hotel buchen'), t('Nothing to do yet. What has to be done before you leave?', 'Noch nichts zu tun. Was muss vor der Abfahrt erledigt werden?')] :
    ['cart', t('e.g. sun cream', 'z. B. Sonnencreme'), t('Nothing to buy yet.', 'Noch nichts zu kaufen.')];
  return html`<section class="card list-card trip-list">
    <header class="card-head"><div class="card-title"><span class="tile-icon trip">${raw(icon(iconName))}</span><h2>${LIST_TITLES()[list]}</h2><span class="count">${counted(items)}</span></div>
      <div class="card-actions">${raw(clearButton(list, items.length))}</div></header>
    ${raw(addForm(list, placeholder))}
    ${raw(items.length ? '<ul class="rows">' + items.map((item) => itemRow(list, item)).join('') + '</ul>' : html`<div class="empty">${raw(icon(iconName))}<p>${emptyText}</p></div>`)}
  </section>`;
}

const listsPage = (trip) => simpleList(trip, 'todos') + simpleList(trip, 'shopping');

/** The packing category chosen last for quick input, so several things go into the same one. */
let packingCategory = '';

function packingPage(trip) {
  const items = trip.packing.flatMap((category) => category.items);
  const empty = !items.length;
  if (!trip.packing.some(({ id }) => id === packingCategory)) packingCategory = trip.packing[0]?.id ?? '';
  const select = trip.packing.length ? html`<label class="select-field compact"><span class="sr-only">${t('Category', 'Kategorie')}</span><select name="categoryId">${raw(trip.packing.map((category) =>
    html`<option value="${category.id}"${flag('selected', category.id === packingCategory)}>${categoryName(category)}</option>`).join(''))}</select></label>` : '';
  const groups = trip.packing.map((category) => html`<h3 class="shopping-group trip-group">${categoryName(category)}<span class="count">${counted(category.items)}</span>
      <button type="button" class="icon-button" data-action="trip-category-edit" data-id="${category.id}" aria-haspopup="dialog" aria-label="${t('Edit category ', 'Kategorie bearbeiten: ') + categoryName(category)}">${raw(icon('edit'))}</button></h3>
    ${raw(category.items.length ? '<ul class="rows">' + category.items.map((item) => itemRow('packing', item)).join('') + '</ul>' : '')}`).join('');
  return html`<section class="card list-card trip-list trip-packing">
    <header class="card-head"><div class="card-title"><span class="tile-icon trip">${raw(icon('suitcase'))}</span><h2>${LIST_TITLES().packing}</h2><span class="count">${counted(items)}</span></div>
      <div class="card-actions">
        <button type="button" class="button ${empty ? 'primary' : 'secondary'} small" data-action="trip-suggestions" title="${t('Add typical things to pack', 'Typische Dinge zum Einpacken hinzufügen')}">${raw(icon('sparkle'))}<span>${t('Suggestions', 'Vorschläge')}</span></button>
        <button type="button" class="button secondary small" data-action="trip-category-new" aria-label="${t('New category', 'Neue Kategorie')}" title="${t('New category', 'Neue Kategorie')}">${raw(icon('tag'))}<span>${t('Category', 'Kategorie')}</span></button>
        ${raw(clearButton('packing', items.length))}</div></header>
    ${raw(trip.packing.length ? addForm('packing', t('e.g. swimwear', 'z. B. Badesachen'), select) : '')}
    ${raw(empty ? html`<p class="hint trip-empty">${t('Start with the suggestions: typical things to pack, sorted into categories. Remove what you do not need.', 'Starte mit den Vorschlägen: typische Dinge zum Einpacken, nach Kategorien sortiert. Was du nicht brauchst, entfernst du wieder.')}</p>` : '')}
    ${raw(trip.packing.length ? groups : html`<div class="empty">${raw(icon('suitcase'))}<p>${t('No categories yet. Add one or use the suggestions.', 'Noch keine Kategorien. Lege eine an oder nutze die Vorschläge.')}</p></div>`)}
  </section>`;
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
    return trips.loadError ? html`<div class="card welcome"><h2>${t('The trips could not be loaded', 'Die Reisen konnten nicht geladen werden')}</h2><p class="hint">${trips.loadError}</p></div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading …', 'Wird geladen …')}"><div></div><div></div></div>`;
  }
  const trip = activeTrip(data);
  if (!trip) return firstTrip();
  const page = { trips: () => routePage(trip, today), 'trip-lists': () => listsPage(trip), 'trip-packing': () => packingPage(trip) }[key]();
  return tripBar(key, trip) + html`<div class="trip-page" data-trip="${trip.id}">${raw(page)}</div>`;
}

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
  stop: (tripId, { journey, leg, name }, value) => ({ action: 'updateStop', tripId, journey, legId: leg, fields: { [name]: value } })
};

/** Saves a trip field that was changed; returns false if `element` is not one. */
export function saveTripField(element) {
  const { tripInput: kind } = element.dataset;
  const trip = activeTrip();
  if (!kind || !trip || !Object.hasOwn(COMMANDS, kind)) return false;
  let value = element.value;
  if (element.dataset.name === 'duration') {
    value = durationOf(element.value);
    if (value === null && element.value.trim()) {
      notify(t('Enter the duration as hours and minutes, e.g. 1:30.', 'Gib die Dauer in Stunden und Minuten ein, z. B. 1:30.'), 'error');
      element.setAttribute('aria-invalid', 'true');
      return true;
    }
    element.removeAttribute('aria-invalid');
  }
  changeTrips(COMMANDS[kind](trip.id, element.dataset, value), true).catch((error) => notify(error.message, 'error'));
  return true;
}

/* ----- Forms: quick input and the first trip ----- */

export async function submitTripForm(form, event) {
  event.preventDefault();
  try {
    if (form.dataset.tripForm === 'create') {
      const id = crypto.randomUUID?.() ?? String(Date.now());
      if (await changeTrips({ action: 'createTrip', id, destination: form.elements.destination.value }, true)) openTrip(id);
      return;
    }
    const trip = activeTrip();
    const title = form.elements.title.value.trim();
    if (!trip || !title) {
      form.elements.title.focus();
      return;
    }
    const { list } = form.dataset;
    if (list === 'packing') packingCategory = form.elements.categoryId.value;
    if (await changeTrips({ action: 'addItem', tripId: trip.id, list, title, categoryId: packingCategory }, true)) {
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

/* ----- The dialog of an entry or a packing category ----- */

const editDialog = document.querySelector('#trip-edit');
const editForm = editDialog.querySelector('form');
const editError = editDialog.querySelector('#trip-edit-error');
const deleteButton = editDialog.querySelector('#trip-edit-delete');
/** What the dialog edits: `{ type: 'item', list, id }` or `{ type: 'category', id }` (no id: a new category). */
let editing;

function findItem(trip, list, id) {
  const lists = list === 'packing' ? trip.packing.map((category) => ({ category, items: category.items })) : [{ items: trip[list] }];
  for (const { category, items } of lists) {
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) return { item: items[index], category, items, index };
  }
  return null;
}

function moveButtons(index, count) {
  return html`<div class="button-row trip-move"><button type="button" class="button ghost small" data-trip-move="-1"${flag('disabled', index === 0)}>${raw(icon('up'))}<span>${t('Up', 'Nach oben')}</span></button>
    <button type="button" class="button ghost small" data-trip-move="1"${flag('disabled', index === count - 1)}>${raw(icon('down'))}<span>${t('Down', 'Nach unten')}</span></button></div>`;
}

function renderEditDialog() {
  const trip = activeTrip();
  editError.hidden = true;
  if (!trip || !editing) {
    if (editDialog.open) editDialog.close();
    return false;
  }
  const fields = editDialog.querySelector('#trip-edit-fields');
  const title = editDialog.querySelector('#trip-edit-title');
  if (editing.type === 'item') {
    const found = findItem(trip, editing.list, editing.id);
    if (!found) {
      if (editDialog.open) editDialog.close();
      return false;
    }
    const { item, category, items, index } = found;
    title.textContent = t('Edit entry', 'Eintrag bearbeiten');
    fields.innerHTML = html`<label class="field">${t('Entry', 'Eintrag')}<input name="title" required maxlength="200" autocomplete="off" value="${itemTitle(item)}"></label>
      ${raw(editing.list === 'packing' ? html`<div class="grid-2"><label class="field">${t('Quantity', 'Anzahl')} <span class="optional">${t('optional', 'optional')}</span><input name="quantity" maxlength="12" autocomplete="off" value="${item.quantity ?? ''}" placeholder="${t('e.g. 3', 'z. B. 3')}"></label>
        <label class="field">${t('Category', 'Kategorie')}<select name="categoryId">${raw(trip.packing.map((other) => html`<option value="${other.id}"${flag('selected', other === category)}>${categoryName(other)}</option>`).join(''))}</select></label></div>` : '')}
      ${raw(moveButtons(index, items.length))}`;
    deleteButton.hidden = false;
  } else {
    const index = trip.packing.findIndex(({ id }) => id === editing.id);
    const category = trip.packing[index];
    if (editing.id && !category) {
      if (editDialog.open) editDialog.close();
      return false;
    }
    title.textContent = category ? t('Edit category', 'Kategorie bearbeiten') : t('New category', 'Neue Kategorie');
    fields.innerHTML = html`<label class="field">${t('Name', 'Name')}<input name="name" required maxlength="60" autocomplete="off" value="${category ? categoryName(category) : ''}" placeholder="${t('e.g. Beach', 'z. B. Strand')}"></label>
      ${raw(category ? html`<p class="hint">${category.items.length ? t('Deleting it also deletes its ' + category.items.length + ' entries.', 'Beim Löschen gehen auch ihre ' + category.items.length + ' Einträge.') : ''}</p>` + moveButtons(index, trip.packing.length) : '')}`;
    deleteButton.hidden = !category;
  }
  return true;
}

function openEdit(target) {
  editing = target;
  if (!renderEditDialog()) return;
  editDialog.showModal();
  editDialog.querySelector('input')?.focus();
}

editForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const trip = activeTrip();
  if (!trip || !editing) return;
  const { elements } = editForm;
  try {
    let command;
    if (editing.type === 'item') {
      const fields = { title: elements.title.value };
      if (editing.list === 'packing') Object.assign(fields, { quantity: elements.quantity.value, categoryId: elements.categoryId.value });
      // An untouched suggestion keeps its key (and so its English name) when only the quantity changes.
      const found = findItem(trip, editing.list, editing.id);
      if (found && itemTitle(found.item) === fields.title.trim()) delete fields.title;
      command = { action: 'updateItem', tripId: trip.id, list: editing.list, itemId: editing.id, fields };
    } else if (editing.id) {
      const category = trip.packing.find(({ id }) => id === editing.id);
      if (category && categoryName(category) === elements.name.value.trim()) {
        editDialog.close();
        return;
      }
      command = { action: 'renameCategory', tripId: trip.id, categoryId: editing.id, name: elements.name.value };
    } else {
      const id = crypto.randomUUID?.() ?? String(Date.now());
      command = { action: 'addCategory', tripId: trip.id, id, name: elements.name.value };
      packingCategory = id;
    }
    if (await changeTrips(command, true)) editDialog.close();
  } catch (error) {
    editError.textContent = error.message;
    editError.hidden = false;
  }
});

editDialog.addEventListener('click', async (event) => {
  const trip = activeTrip();
  if (!trip || !editing) return;
  const moveButton = event.target.closest('[data-trip-move]');
  try {
    if (moveButton) {
      const direction = Number(moveButton.dataset.tripMove);
      await changeTrips(editing.type === 'item' ? { action: 'moveItem', tripId: trip.id, list: editing.list, itemId: editing.id, direction } :
        { action: 'moveCategory', tripId: trip.id, categoryId: editing.id, direction }, true);
      renderEditDialog();
      return;
    }
    if (event.target.closest('#trip-edit-delete')) {
      if (editing.type === 'item') {
        const found = findItem(trip, editing.list, editing.id);
        const name = found ? itemTitle(found.item) : '';
        editDialog.close();
        await withUndo(trip, { action: 'removeItem', tripId: trip.id, list: editing.list, itemId: editing.id }, t('“' + name + '” removed', '„' + name + '“ entfernt'));
      } else {
        const category = trip.packing.find(({ id }) => id === editing.id);
        editDialog.close();
        if (category) await withUndo(trip, { action: 'removeCategory', tripId: trip.id, categoryId: category.id }, t('“' + categoryName(category) + '” deleted', '„' + categoryName(category) + '“ gelöscht'));
      }
    }
  } catch (error) {
    notify(error.message, 'error');
  }
});

/* ----- The list of trips ----- */

const menu = document.querySelector('#trips-menu');

function tripDatesLabel(trip) {
  if (!trip.start) return t('No dates yet', 'Noch ohne Datum');
  return trip.end && trip.end !== trip.start ? formatDate(trip.start) + ' – ' + formatDate(trip.end) : formatDate(trip.start);
}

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
    </form>`;
}

export function openTripsMenu() {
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
  const remove = event.target.closest('[data-trip-delete]');
  if (!remove) return;
  const index = trips.data.trips.findIndex(({ id }) => id === remove.dataset.tripDelete);
  const trip = trips.data.trips[index];
  if (!trip) return;
  const before = storedTrip(trip);
  try {
    if (await changeTrips({ action: 'deleteTrip', tripId: trip.id }, true)) {
      renderTripsMenu();
      notifyUndo(t('“' + tripName(trip) + '” deleted', '„' + tripName(trip) + '“ gelöscht'), () => changeTrips({ action: 'restoreTrip', trip: before, index }, true), t('Restored', 'Wiederhergestellt'));
    }
  } catch (error) {
    notify(error.message, 'error');
  }
});

menu.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.dataset.tripForm !== 'create') return;
  event.preventDefault();
  event.stopPropagation();
  const id = crypto.randomUUID?.() ?? String(Date.now());
  try {
    if (await changeTrips({ action: 'createTrip', id, destination: form.elements.destination.value }, true)) {
      openTrip(id);
      menu.close();
      // A new trip starts with where and when.
      location.hash = 'trips';
    }
  } catch (error) {
    notify(error.message, 'error');
  }
});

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

/** Click actions of the trip pages (wired up in app.mjs together with the planner's). */
export const tripsActions = {
  'trips-menu': openTripsMenu,
  'trip-check': onTrip(({ list, id }, trip) => ({ action: 'checkItem', list, itemId: id, done: !findItem(trip, list, id)?.item.done })),
  'trip-item-edit': ({ list, id }) => openEdit({ type: 'item', list, id }),
  'trip-category-edit': ({ id }) => openEdit({ type: 'category', id }),
  'trip-category-new': () => openEdit({ type: 'category' }),
  'trip-suggestions': onTrip(() => ({ action: 'addSuggestions' })),
  'trip-clear'({ list }) {
    const trip = activeTrip();
    if (trip) return withUndo(trip, { action: 'clearList', tripId: trip.id, list }, t(LIST_TITLES()[list] + ' emptied', LIST_TITLES()[list] + ' geleert'));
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
    const id = crypto.randomUUID?.() ?? String(Date.now());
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

