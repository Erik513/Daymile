/**
 * A reminder on Today for an upcoming or running trip. The trip planner keeps
 * its data in this browser (`trip-planner-v1`); Daymile only reads it.
 */
import { formatDate, html, raw } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';

const KEY = 'trip-planner-v1';
/** How many days ahead a trip is announced. */
const ANNOUNCE_DAYS = 14;

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

function readTrip() {
  try {
    const state = JSON.parse(localStorage.getItem(KEY));
    return state && typeof state === 'object' ? state : null;
  } catch {
    return null;
  }
}

/** What the planner knows about the trip: destination, first and last day and how much is ticked. */
export function tripSummary(state) {
  const info = state?.info ?? {};
  const dates = [info.outDate, info.checkin, info.retDate, info.checkout].filter(isDate).sort();
  if (!dates.length) return null;
  const lists = [state.todos, state.shop, ...(Array.isArray(state.cats) ? state.cats.map((cat) => cat?.items) : [])].filter(Array.isArray);
  const items = lists.flat().filter((item) => item && typeof item === 'object');
  return {
    destination: String(info.destination ?? '').trim(),
    start: dates[0],
    end: dates.at(-1),
    done: items.filter((item) => item.d).length,
    total: items.length
  };
}

export function tripReminder(data) {
  const trip = tripSummary(readTrip());
  if (!trip || trip.end < data.today) return '';
  const until = daysBetween(data.today, trip.start);
  if (until > ANNOUNCE_DAYS) return '';
  const running = until <= 0;
  const when = running ? t('You are on the road until ', 'Du bist unterwegs bis ') + formatDate(trip.end) :
    until === 0 ? t('Today', 'Heute') : until === 1 ? t('Tomorrow', 'Morgen') : t('In ' + until + ' days', 'In ' + until + ' Tagen');
  const open = trip.total - trip.done;
  const prepare = running || !trip.total ? '' : open ? t(open + ' of ' + trip.total + ' items still open', open + ' von ' + trip.total + ' Punkten noch offen') :
    t('Everything is ready', 'Alles ist vorbereitet');
  const title = trip.destination ? t('Trip to ', 'Reise nach ') + trip.destination : t('Your trip', 'Deine Reise');
  return html`<section class="trip-reminder" role="note">
    <span class="tile-icon trip">${raw(icon('trip'))}</span>
    <div><strong>${title}</strong><p class="hint">${[when + (running ? '' : ' · ' + formatDate(trip.start)), prepare].filter(Boolean).join(' · ')}</p></div>
    <a class="button secondary small" href="#trips">${t('Open', 'Öffnen')}</a>
  </section>`;
}

