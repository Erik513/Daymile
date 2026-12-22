/** The trip itself: where you stay, how you get there and back. */
import { daysBetween } from '../../../../model/calendar.mjs';
import { TRAVEL_MODES } from '../../../../model/trips/defaults.mjs';
import { arrivals, clockOf, journeySummary, meetEnd, stopUntil } from '../../../../model/trips/journey.mjs';
import { flag, formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { JOURNEY_TITLES } from './names.mjs';
import { checkButton, clockLabel, durationLabel, field, foldCard, input, mapLink, mapsRoute, mapsSearch, webLink } from './parts.mjs';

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
  const head = html`<div class="card-title"><span class="tile-icon trip">${raw(icon('trip'))}</span><h2>${t('Trip & stay', 'Reise & Unterkunft')}</h2></div>
      <span class="badge" id="trip-countdown" data-live data-status="${when ? 'open' : ''}"${flag('hidden', !when)}>${when}</span>`;
  return foldCard('info', 'trip-card', head, html`<div class="trip-fields">
      ${raw(field(t('Destination', 'Reiseziel'), f('destination', t('Destination', 'Reiseziel'), { placeholder: t('e.g. Lisbon', 'z. B. Lissabon') })))}
      ${raw(field(t('Accommodation', 'Unterkunft'), f('lodging', t('Accommodation', 'Unterkunft'))))}
      <div class="field wide"><label for="trip-field-lodgingUrl">${t('Link to the accommodation', 'Link zur Unterkunft')}</label>
        <div class="trip-with-button">${raw(f('lodgingUrl', t('Link to the accommodation', 'Link zur Unterkunft'), { type: 'url', placeholder: 'https://…', extra: ' inputmode="url" spellcheck="false" autocapitalize="off"' }))}
          ${raw(link ? html`<a class="icon-button" href="${link}" target="_blank" rel="noopener noreferrer" aria-label="${t('Open the link', 'Link öffnen')}" title="${t('Open the link', 'Link öffnen')}">${raw(icon('external'))}</a>` : '')}</div></div>
      <div class="field wide"><label for="trip-field-address">${t('Address', 'Adresse')}</label>
        <div class="trip-with-button">${raw(f('address', t('Address', 'Adresse')))}${raw(trip.address ? mapLink(mapsSearch(trip.address), t('Show on the map', 'Auf der Karte zeigen')) : '')}</div></div>
      <div class="field wide"><span>${t('Check-in and check-out', 'Check-in und Check-out')}</span>${raw(dateButton('trip-stay-dates',
        t('Check-in and check-out date', 'Datum von Check-in und Check-out'), period(trip.checkin, trip.checkout)))}</div>
      <div class="grid-pair wide">${raw(field(t('Check-in from', 'Check-in ab'), f('checkinTime', t('Check-in time', 'Check-in-Uhrzeit'), { type: 'time' })))}
        ${raw(field(t('Check-out by', 'Check-out bis'), f('checkoutTime', t('Check-out time', 'Check-out-Uhrzeit'), { type: 'time' })))}</div>
      <p class="form-error wide" id="trip-stay-warning" data-live role="status"${flag('hidden', !stayWarning)}>${stayWarning ? t('Check-out is before check-in.', 'Der Check-out liegt vor dem Check-in.') : ''}</p>
      ${raw(field(t('Notes', 'Notizen'), f('notes', t('Notes', 'Notizen'), { type: 'textarea' }), 'wide'))}
    </div>`);
}

/** A date (or period) as a button that opens the calendar. */
const dateButton = (action, label, text, journey = '') => html`<button type="button" class="date-button" data-action="${action}" data-journey="${journey}" aria-label="${label}">
  ${raw(icon('calendar'))}<span>${text || t('Choose a date', 'Datum wählen')}</span></button>`;

const period = (first, last) => [first, last].filter(Boolean).map((date) => formatDate(date)).join(' – ');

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
      ${raw(field(t('Arrival', 'Ankunft'), input({ ...base, name: 'arrival', type: 'time', value: arrival === null ? '' : clockOf(arrival).time, label: t('Arrival of ', 'Ankunft von ') + label })))}
      ${raw(field(t('Duration', 'Dauer'), input({ ...base, name: 'duration', type: 'duration', value: leg.duration, label: t('Duration of ', 'Dauer von ') + label })))}
      ${raw(field(t('Transport', 'Verkehrsmittel'), input({ ...base, name: 'mode', value: leg.mode, label: t('Transport of ', 'Verkehrsmittel von ') + label, placeholder: t('e.g. train', 'z. B. Bahn'), extra: ' list="trip-modes"' })))}
      ${raw(field(t('Note', 'Notiz'), input({ ...base, name: 'note', value: leg.note ?? '', label: t('Note on ', 'Notiz zu ') + label, placeholder: t('e.g. booking number, seat', 'z. B. Buchungsnummer, Platz') }), 'wide'))}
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
  const head = html`<div class="card-title"><span class="tile-icon trip">${raw(icon(name === 'outbound' ? 'right' : 'left'))}</span><h2>${JOURNEY_TITLES()[name]}</h2></div>
      <div class="card-actions">${raw(reverse)}</div>`;
  return foldCard(name, 'trip-card trip-journey', head, html`<p class="row-text trip-summary" id="trip-summary-${name}" data-live>${summaryText(journey)}</p>
    <div class="trip-fields"><div class="field wide"><span>${t('Date', 'Datum')}</span>${raw(dateButton('trip-dates',
        t('Date of the ', 'Datum der ') + JOURNEY_TITLES()[name], journey.date ? formatDate(journey.date) : '', name))}</div>
      <p class="form-error" id="trip-${name}-warning" data-live role="status"${flag('hidden', !backwards)}>${backwards ? t('The return is before the outbound journey.', 'Die Rückfahrt liegt vor der Hinfahrt.') : ''}</p></div>
    ${raw(empty)}
    ${raw(journey.meet ? meetBlock(trip, name, journey.meet) : '')}
    ${raw(legs)}
    <div class="trip-add">
      ${raw(journey.meet ? '' : html`<button type="button" class="button ghost" data-action="trip-meet-add" data-journey="${name}">${raw(icon('pin'))}<span>${t('Meeting point', 'Treffpunkt')}</span></button>`)}
      <button type="button" class="button secondary" data-action="trip-leg-add" data-journey="${name}">${raw(icon('plus'))}<span>${t('Leg', 'Etappe')}</span></button>
    </div>`);
}

const modeList = () => html`<datalist id="trip-modes">${raw(TRAVEL_MODES.map(([german, english]) => html`<option value="${t(english, german)}"></option>`).join(''))}</datalist>`;

export function routePage(trip, today) {
  return infoCard(trip, today) + journeyCard(trip, 'outbound') + journeyCard(trip, 'return') + modeList();
}
