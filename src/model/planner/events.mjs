/**
 * Events (appointments): a date, all day or from–to a time, optionally over several days and repeating every
 * week, month or year. Events are only shown; they are not done or overdue.
 *
 *   { date, endDate?, startTime?, endTime?, location?, recurrence?, every?, until? }
 *
 * `endDate` only for events over several days; without `startTime` the event lasts all day.
 * `every` (2 and more) repeats every second, third … week, month or year; `until` is the last day an occurrence may start on.
 * A weekly event can take place on several weekdays (`weekdays`, 1 = Monday, including that of `date`).
 * A monthly event repeats on the same day of the month, or with `monthlyBy` on the same weekday ('weekday': the 2nd
 * Tuesday; 'lastWeekday': the last one). Single dates of a repeating event can be cancelled (`skips: [date]`) or moved
 * (`moves: [{ from, to }]`); `from` is always the date the rule gives.
 */
import { addDays, addMonths, daysBetween, isoWeekday, monthsBetween } from '../shared/calendar.mjs';
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';

const RECURRENCES = ['weekly', 'monthly', 'yearly'];
/** How many months one step of a recurrence is (weekly counts in days). */
const MONTHS = { monthly: 1, yearly: 12 };

/** Validates the input of an event; returns the event to store. */
export function eventFields(common, input, entry) {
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
  // Several days of the week ("Monday and Wednesday"); the first date's own day always belongs to them.
  const chosen = recurrence === 'weekly' && !(endDate && endDate !== date) ?
    field.weekdays((Object.hasOwn(input, 'weekdays') ? input.weekdays : entry?.weekdays) ?? null) : null;
  const weekdays = chosen && [...new Set([...chosen, isoWeekday(date)])].sort((a, b) => a - b);
  const monthlyBy = recurrence === 'monthly' ? monthRule(date, Object.hasOwn(input, 'monthlyBy') ? input.monthlyBy : entry?.monthlyBy) : '';
  return keepExceptions({
    ...(entry?.skips ? { skips: entry.skips } : {}),
    ...(entry?.moves ? { moves: entry.moves } : {}),
    ...(monthlyBy ? { monthlyBy } : {}),
    ...(weekdays?.length > 1 ? { weekdays } : {}),
    ...common, date,
    ...(endDate && endDate !== date ? { endDate } : {}),
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(location ? { location } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(every > 1 ? { every } : {}),
    ...(until ? { until } : {})
  });
}

/** Whether `date` is in the last seven days of its month, so it is the last of its weekday. */
export const isLastWeekday = (date) => addDays(date, 7).slice(0, 7) !== date.slice(0, 7);

/** The monthly rule that fits `date`: '' for the day of the month; a 29th and later can only be "the last". */
export function monthRule(date, wanted) {
  if (!wanted) return '';
  if (wanted !== 'weekday' && wanted !== 'lastWeekday') throw new PlannerError('Choose how the event repeats.', 'Wähle, wie sich der Termin wiederholt.');
  if (Number(date.slice(8)) > 28) return 'lastWeekday';
  return wanted === 'lastWeekday' && !isLastWeekday(date) ? 'weekday' : wanted;
}

/** The start of the `n`-th occurrence (0 = the first). */
function occurrenceStart(event, n) {
  if (event.recurrence === 'weekly') return addDays(event.date, 7 * (event.every ?? 1) * n);
  const months = MONTHS[event.recurrence] * (event.every ?? 1) * n;
  if (!event.monthlyBy) return addMonths(event.date, months);
  const first = addMonths(event.date.slice(0, 8) + '01', months);
  const weekday = isoWeekday(event.date);
  if (event.monthlyBy === 'lastWeekday') {
    const last = addDays(addMonths(first, 1), -1);
    return addDays(last, -((isoWeekday(last) - weekday + 7) % 7));
  }
  return addDays(first, (weekday - isoWeekday(first) + 7) % 7 + 7 * (Math.ceil(Number(event.date.slice(8)) / 7) - 1));
}

/** The occurrences `{ start, end }` that touch the days `from`–`to`, without cancelled and with moved dates. */
export function eventOccurrences(event, from, to) {
  const ruled = ruledOccurrences(event, from, to);
  if (!event.skips && !event.moves) return ruled;
  const gone = new Set([...event.skips ?? [], ...(event.moves ?? []).map((move) => move.from)]);
  const length = event.endDate ? daysBetween(event.date, event.endDate) : 0;
  const moved = (event.moves ?? []).map((move) => ({ start: move.to, end: addDays(move.to, length) }))
    .filter(({ start, end }) => start <= to && end >= from);
  return ruled.filter(({ start }) => !gone.has(start)).concat(moved).sort((a, b) => a.start.localeCompare(b.start));
}

/** Whether the rule of a repeating event puts an occurrence on `date`. */
const isRuled = (event, date) => ruledOccurrences(event, date, date).some(({ start }) => start === date);

/** Drops exceptions that no longer belong to a date of the rule (e.g. after the series moved to another weekday). */
export function keepExceptions(event) {
  const skips = event.recurrence ? (event.skips ?? []).filter((date) => isRuled(event, date)) : [];
  const moves = event.recurrence ? (event.moves ?? []).filter((move) => isRuled(event, move.from)) : [];
  if (skips.length) event.skips = skips;
  else delete event.skips;
  if (moves.length) event.moves = moves;
  else delete event.moves;
  return event;
}

const noSuchDate = () => new PlannerError('There is no such date in this series.', 'Diesen Termin gibt es in der Serie nicht.');

/** The date the rule gives for the occurrence shown on `shown` (which may have been moved there). */
function ruleDate(event, shown) {
  const move = event.moves?.find(({ to }) => to === shown);
  if (move) return move.from;
  if (!event.recurrence || !isRuled(event, shown) || event.skips?.includes(shown) || event.moves?.some(({ from }) => from === shown)) throw noSuchDate();
  return shown;
}

/** Cancels the one date shown on `occurrence`, or with `skip` false brings back the date of the rule `occurrence`. */
export function skipEventDate(event, { occurrence, skip }) {
  if (skip) {
    const date = ruleDate(event, occurrence);
    event.moves = event.moves?.filter(({ from }) => from !== date);
    event.skips = [...event.skips ?? [], date];
  } else {
    event.skips = event.skips?.filter((date) => date !== occurrence);
    event.moves = event.moves?.filter(({ from }) => from !== occurrence);
  }
  keepExceptions(event);
}

/** Moves the one date shown on `occurrence` to the day `to`; the series stays. */
export function moveEventDate(event, { occurrence, to }) {
  const target = field.date(to, ['The date', 'Das Datum'], true);
  const date = ruleDate(event, occurrence);
  if (target === occurrence) throw new PlannerError('Choose another date.', 'Wähle ein anderes Datum.');
  event.moves = (event.moves ?? []).filter(({ from }) => from !== date);
  if (target !== date) event.moves.push({ from: date, to: target });
  keepExceptions(event);
}

/** The occurrences as the rule alone gives them. */
function ruledOccurrences(event, from, to) {
  if (event.weekdays) {
    // One weekly series per weekday, each starting with the first such day from `date` on.
    const { weekdays, ...series } = event;
    const monday = addDays(event.date, 1 - isoWeekday(event.date));
    return weekdays.flatMap((day) => {
      let first = addDays(monday, day - 1);
      if (first < event.date) first = addDays(first, 7 * (event.every ?? 1));
      return ruledOccurrences({ ...series, date: first }, from, to);
    }).sort((a, b) => a.start.localeCompare(b.start));
  }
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
