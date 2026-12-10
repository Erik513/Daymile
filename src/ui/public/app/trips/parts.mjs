/** Small parts the trip pages are built from: times, map links, text fields, folding cards and tick boxes. */
import { formatDuration } from '../../../../model/trips/journey.mjs';
import { flag, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { remember, remembered } from '../core/remember.mjs';

/* ----- Small parts ----- */

/** "about 14:28" with "+1 day" when it is on a later day. */
export function clockLabel({ time, days }) {
  return time + (days ? ' (+' + days + ' ' + (days === 1 ? t('day', 'Tag') : t('days', 'Tage')) + ')' : '');
}
export function durationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours && rest ? t(hours + ' h ' + rest + ' min', hours + ' Std. ' + rest + ' Min.') : hours ? t(hours + ' h', hours + ' Std.') : t(rest + ' min', rest + ' Min.');
}

export const mapsSearch = (place) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place);
export const mapsRoute = (from, to, mode) => {
  const travel = /auto|taxi|mitfahr|car|carpool/i.test(mode) ? 'driving' : /bahn|zug|bus|fähre|train|ferry|tram|metro/i.test(mode) ? 'transit' :
    /fuß|foot|walk/i.test(mode) ? 'walking' : /rad|bike/i.test(mode) ? 'bicycling' : '';
  return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(from) + '&destination=' + encodeURIComponent(to) + (travel ? '&travelmode=' + travel : '');
};
export const mapLink = (href, label) => html`<a class="icon-button trip-map" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}">${raw(icon('pin'))}</a>`;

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
export function input({ kind, name, journey = '', leg = '', type = 'text', value = '', label, placeholder = '', extra = '' }) {
  const id = ['trip', kind, journey, leg, name].filter(Boolean).join('-');
  const attributes = html`id="${id}" data-trip-input="${kind}" data-name="${name}" data-journey="${journey}" data-leg="${leg}" aria-label="${label}"`;
  // A box of fixed width that grows with its text (fitTextareas).
  if (type === 'textarea') return html`<textarea ${raw(attributes)} class="auto-grow" rows="2" maxlength="4000">${value}</textarea>`;
  if (type === 'duration') {
    return html`<input ${raw(attributes)} inputmode="decimal" autocomplete="off" maxlength="8" placeholder="0:00" value="${value == null ? '' : formatDuration(value)}" title="${t('Hours:minutes, e.g. 1:30', 'Stunden:Minuten, z. B. 1:30')}">`;
  }
  const control = html`<input ${raw(attributes)} type="${type}" autocomplete="off" value="${value}"${raw(placeholder ? html` placeholder="${placeholder}"` : '')}${raw(extra)}>`;
  // Dates and times show their symbol, so they are recognisable as such before anything is tapped.
  return type === 'date' || type === 'time' ? html`<span class="picker-input">${raw(icon(type === 'date' ? 'calendar' : 'clock'))}${raw(control)}</span>` : control;
}

/** Lets every notes box grow with what is in it (no scrollbar, no fixed size). */
export function fitTextareas(root = document) {
  for (const area of root.querySelectorAll('textarea.auto-grow')) {
    area.style.height = 'auto';
    area.style.height = area.scrollHeight + 2 + 'px';
  }
}
document.addEventListener('input', (event) => { if (event.target.matches?.('textarea.auto-grow')) fitTextareas(event.target.parentElement); });

/* ----- Folding cards ----- */

/** Which cards of the trip are open (by key), on this device; open unless folded. */
const folds = remembered('tripFolds', {});
export const isOpen = (key) => folds[key] ?? true;
document.querySelector('#view-content')?.addEventListener('toggle', (event) => {
  const key = event.target.dataset?.tripFold;
  if (key === undefined) return;
  folds[key] = event.target.open;
  remember('tripFolds', folds);
  if (event.target.open) fitTextareas(event.target);
}, true);

/** A card whose parts fold in and out: the head is the button. */
export const foldCard = (key, className, head, body) => html`<details class="card list-card trip-fold ${className}" data-trip-fold="${key}"${flag('open', isOpen(key))}>
  <summary class="card-head">${raw(head)}</summary>${raw(body)}</details>`;

export const field = (label, control, className = '') => html`<label class="field${raw(className ? ' ' + className : '')}">${label}${raw(control)}</label>`;

export const checkButton = (action, done, label, attributes) => html`<button type="button" class="check${raw(done ? ' is-done' : '')}" data-action="${action}" ${raw(attributes)} aria-pressed="${done}" aria-label="${label}"><span class="check-box">${raw(done ? icon('check') : '')}</span></button>`;
