/** A reminder on Today for an upcoming or running trip (the next one, if there are several). */
import { daysBetween } from '../../../../model/shared/calendar.mjs';
import { formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { trips } from './trips-store.mjs';

/** How many days ahead a trip is announced. */
const ANNOUNCE_DAYS = 14;

export function tripReminder(data) {
  const trip = (trips.data?.trips ?? []).filter(({ start, end }) => start && end >= data.today && daysBetween(data.today, start) <= ANNOUNCE_DAYS)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  if (!trip) return '';
  const until = daysBetween(data.today, trip.start);
  const running = until <= 0;
  const when = running ? t('You are on the road until ', 'Du bist unterwegs bis ') + formatDate(trip.end) :
    until === 1 ? t('Tomorrow', 'Morgen') : t('In ' + until + ' days', 'In ' + until + ' Tagen');
  const { done, total } = trip.progress;
  const open = total - done;
  const prepare = running || !total ? '' : open ? t(open + ' of ' + total + ' items still open', open + ' von ' + total + ' Punkten noch offen') :
    t('Everything is ready', 'Alles ist vorbereitet');
  const title = trip.destination ? t('Trip to ', 'Reise nach ') + trip.destination : t('Your trip', 'Deine Reise');
  // One line; a tap opens the trip.
  return html`<button type="button" class="card today-hint trip-reminder" data-action="trip-open" data-id="${trip.id}">
    ${raw(icon('trip'))}<span><strong>${title}</strong> · ${[when + (running ? '' : ' · ' + formatDate(trip.start)), prepare].filter(Boolean).join(' · ')}</span>${raw(icon('chevron'))}
  </button>`;
}
