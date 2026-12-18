/**
 * Events (appointments): a date, all day or from–to a time, optionally over several days and repeating every
 * week, month or year. Events are only shown; they are not done or overdue.
 *
 *   { date, endDate?, startTime?, endTime?, location?, recurrence?, every?, until? }
 *
 * `endDate` only for events over several days; without `startTime` the event lasts all day.
 * `every` (2 and more) repeats every second, third … week, month or year; `until` is the last day an occurrence may start on.
 */
import { addDays, addMonths, daysBetween, monthsBetween } from './calendar.mjs';
import { PlannerError } from './errors.mjs';
import * as field from './fields.mjs';

const RECURRENCES = ['weekly', 'monthly', 'yearly'];
/** How many months one step of a recurrence is (weekly counts in days). */
const MONTHS = { monthly: 1, yearly: 12 };

/** Validates the input of an event; returns the event to store. */
export function eventFields(common, input) {
  const date = field.date(input.date, ['The date', 'Das Datum'], true);
  const endDate = field.date(input.endDate ?? '', ['The end date', 'Das Enddatum']);
  if (endDate && endDate < date) throw new PlannerError('The end must not be before the start.', 'Das Ende darf nicht vor dem Beginn liegen.');
  const allDay = input.allDay !== false && !input.startTime;
  const startTime = allDay ? '' : field.time(input.startTime, ['The start time', 'Die Startzeit'], true);
  const endTime = allDay ? '' : field.time(input.endTime ?? '', ['The end time', 'Die Endzeit']);
  if (endTime && (!endDate || endDate === date) && endTime <= startTime) {
    throw new PlannerError('The end must be after the start.', 'Das Ende muss nach dem Beginn liegen.');
  }
  const recurrence = input.recurrence ?? '';
  if (recurrence && !RECURRENCES.includes(recurrence)) throw new PlannerError('Choose how the event repeats.', 'Wähle, wie sich der Termin wiederholt.');
  if (recurrence === 'weekly' && endDate && daysBetween(date, endDate) >= 7) {
    throw new PlannerError('A weekly event can last at most 7 days.', 'Ein wöchentlicher Termin kann höchstens 7 Tage dauern.');
  }
  // How often it repeats and until when; both only mean something for a repeating event.
  const every = recurrence ? field.integer(input.every === '' || input.every === undefined ? 1 : input.every, 1, recurrence === 'weekly' ? 52 : 12, ['The interval', 'Das Intervall']) : 1;
  const until = recurrence ? field.date(input.until ?? '', ['The last day', 'Der letzte Tag']) : '';
  if (until && until < date) throw new PlannerError('The repetition must not end before the first date.', 'Die Wiederholung darf nicht vor dem ersten Termin enden.');
  const location = field.text(input.location ?? '', 110, ['The place', 'Der Ort']);
  return {
    ...common, date,
    ...(endDate && endDate !== date ? { endDate } : {}),
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(location ? { location } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(every > 1 ? { every } : {}),
    ...(until ? { until } : {})
  };
}

/** The start of the `n`-th occurrence (0 = the first). */
function occurrenceStart(event, n) {
  if (event.recurrence === 'weekly') return addDays(event.date, 7 * (event.every ?? 1) * n);
  return addMonths(event.date, MONTHS[event.recurrence] * (event.every ?? 1) * n);
}

/** The occurrences `{ start, end }` that touch the days `from`–`to`. */
export function eventOccurrences(event, from, to) {
  const length = event.endDate ? daysBetween(event.date, event.endDate) : 0;
  const occurrence = (start) => ({ start, end: addDays(start, length) });
  if (!event.recurrence) {
    const only = occurrence(event.date);
    return only.start <= to && only.end >= from ? [only] : [];
  }
  // Start a little before `from` so an occurrence that began earlier and still runs is included.
  const step = event.every ?? 1;
  const first = event.recurrence === 'weekly' ? Math.floor((daysBetween(event.date, from) - length) / (7 * step)) :
    Math.floor((monthsBetween(event.date, from) - Math.ceil(length / 28) - 1) / (MONTHS[event.recurrence] * step));
  const found = [];
  for (let n = Math.max(0, first); found.length < 400; n++) {
    const next = occurrence(occurrenceStart(event, n));
    if (next.start > to || (event.until && next.start > event.until)) break;
    if (next.end >= from) found.push(next);
  }
  return found;
}

/** The current or next occurrence on or after `today`, or null when the event is over. */
export function nextOccurrence(event, today) {
  if (!event.recurrence) return eventOccurrences(event, today, '9999-12-31')[0] ?? null;
  // Far enough ahead to reach the next one, also for "every 5 years".
  return eventOccurrences(event, today, addMonths(today, event.recurrence === 'yearly' ? 12 * (event.every ?? 1) + 1 : 13))[0] ?? null;
}

/** Whether the event takes place on `date`. */
export const eventOn = (event, date) => eventOccurrences(event, date, date).length > 0;
