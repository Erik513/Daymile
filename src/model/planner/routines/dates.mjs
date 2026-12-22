/** On which dates a routine falls: intervals, weekdays and days of the month, pauses and the date before. */
import { addDays, addMonths, daysBetween, isoWeekday, monthsBetween } from '../../shared/calendar.mjs';

export const ROUTINE_UNITS = ['days', 'weeks', 'months', 'years'];
export const REPEAT_MODES = ['fixed', 'afterCompletion'];
export const MAX_PAUSES = 12;
export const MAX_ADJUSTMENTS = 60;
/** Moves, skips and pauses older than this are dropped when a routine is saved. */
export const HISTORY_DAYS = 60;
const SCAN_LIMIT = 400;

export const DUE_MODES = ['end', 'start'];
export const MAX_TIMES = 8;
export const MONTH_LAST_DAY = -1;

/** Routines whose occurrences are single days picked by a rule (weekdays or month rules). */
export const isDayBased = (routine) => Boolean(routine.weekdays?.length || routine.monthDays?.length || routine.monthWeekday);
export const isRelative = (routine) => !isDayBased(routine) && routine.repeat === 'afterCompletion';
export const dueAtStart = (routine) => !isDayBased(routine) && !isRelative(routine) && routine.due === 'start';

/* ----- Pauses ----- */

export const pauseAt = (routine, date) => routine.pauses?.find(({ from, to }) => from <= date && date <= to);
export const isPaused = (routine, date) => Boolean(pauseAt(routine, date));

/** First date on or after `date` that is not inside a pause. */
export function afterPauses(routine, date) {
  let day = date;
  for (let pause = pauseAt(routine, day); pause; pause = pauseAt(routine, day)) day = addDays(pause.to, 1);
  return day;
}

/** Number of paused days between `from` and `to` (inclusive). */
export function pausedDays(routine, from, to) {
  return (routine.pauses ?? []).reduce((sum, pause) => {
    const start = pause.from > from ? pause.from : from;
    const end = pause.to < to ? pause.to : to;
    return start <= end ? sum + daysBetween(start, end) + 1 : sum;
  }, 0);
}

/* ----- Intervals ----- */

/** `date` advanced by `count` intervals of the routine. */
export function advance(routine, date, count = 1) {
  const steps = routine.every * count;
  if (routine.unit === 'weeks') return addDays(date, steps * 7);
  if (routine.unit === 'months') return addMonths(date, steps);
  if (routine.unit === 'years') return addMonths(date, steps * 12);
  return addDays(date, steps);
}

/** Start of the fixed period with index `index` (counted from the start date, no drift for months). */
export const periodStart = (routine, index) => advance(routine, routine.start, index);

/** Index of the fixed period containing `date` (date ≥ start). */
export function periodIndex(routine, date) {
  let index;
  if (routine.unit === 'months' || routine.unit === 'years') {
    const months = routine.every * (routine.unit === 'years' ? 12 : 1);
    index = Math.floor(monthsBetween(routine.start, date) / months);
  } else {
    index = Math.floor(daysBetween(routine.start, date) / (routine.every * (routine.unit === 'weeks' ? 7 : 1)));
  }
  while (index > 0 && periodStart(routine, index) > date) index--;
  while (periodStart(routine, index + 1) <= date) index++;
  return index;
}

/* ----- Weekday occurrences ----- */

const movedFrom = (routine, date) => routine.moves?.some(({ from }) => from === date);
export const movedTo = (routine, date) => routine.moves?.some(({ to }) => to === date);
const mondayOf = (date) => addDays(date, 1 - isoWeekday(date));
const lastDayOfMonth = (date) => Number(addDays(addMonths(date.slice(0, 8) + '01', 1), -1).slice(8));
const matchesInterval = (offset, every) => ((offset % every) + every) % every === 0;

/** Whether the day rule of the routine picks `date` (ignoring moves, start, end and pauses). */
export function naturalWeekday(routine, date) {
  const every = routine.every ?? 1;
  if (routine.weekdays?.length) {
    return routine.weekdays.includes(isoWeekday(date)) &&
      matchesInterval(daysBetween(mondayOf(routine.start), mondayOf(date)) / 7, every);
  }
  if (!matchesInterval(monthsBetween(routine.start, date), every)) return false;
  const day = Number(date.slice(8));
  const last = lastDayOfMonth(date);
  if (routine.monthDays?.length) {
    return routine.monthDays.some((monthDay) => monthDay === MONTH_LAST_DAY ? day === last : Math.min(monthDay, last) === day);
  }
  const { nth, weekday } = routine.monthWeekday;
  return isoWeekday(date) === weekday && (nth === MONTH_LAST_DAY ? day + 7 > last : Math.ceil(day / 7) === nth);
}

/** Whether a weekday routine has an occurrence on `date` (ignoring start, end and pauses). */
export function weekdayOccurrence(routine, date) {
  return movedTo(routine, date) || (naturalWeekday(routine, date) && !movedFrom(routine, date));
}

export function lastWeekdayOccurrence(routine) {
  if (!routine.end) return null;
  for (let day = routine.end, n = 0; n < SCAN_LIMIT && day >= routine.start; n++, day = addDays(day, -1)) {
    if (weekdayOccurrence(routine, day) && !isPaused(routine, day)) return day;
  }
  return null;
}

/** Next weekday occurrence strictly after `date` (and not before start), or null after the end. */
export function nextWeekdayOccurrence(routine, date) {
  let day = addDays(date < routine.start ? addDays(routine.start, -1) : date, 1);
  for (let n = 0; n < SCAN_LIMIT; n++, day = addDays(day, 1)) {
    if (routine.end && day > routine.end && !movedTo(routine, day)) return null;
    if (weekdayOccurrence(routine, day) && !isPaused(routine, day)) return day;
  }
  return null;
}

/* ----- Previous occurrence (for milestone streaks) ----- */

export const skipped = (routine, occurrence) => routine.skips?.includes(occurrence);

/** The occurrence before `current`, ignoring paused and skipped ones so they do not break a streak. */
export function previousOccurrence(routine, current) {
  if (isRelative(routine)) return routine.lastDone && routine.lastDone !== current ? routine.lastDone : (routine.previousDone ?? null);
  if (isDayBased(routine)) {
    let day = addDays(current, -1);
    for (let n = 0; n < SCAN_LIMIT; n++, day = addDays(day, -1)) {
      if (weekdayOccurrence(routine, day) && !isPaused(routine, day) && !skipped(routine, day)) return day;
    }
    return null;
  }
  const { extension } = routine;
  // A postponed period keeps its original start while the rhythm after it moved by `extension.shift` days.
  let index = extension?.occurrence === current ? periodIndex(routine, extension.dueOn) - 1 :
    periodIndex(routine, current) - 1;
  for (let n = 0; n < SCAN_LIMIT; n++, index--) {
    let start = periodStart(routine, index);
    if (extension?.shift && start === addDays(extension.occurrence, extension.shift)) start = extension.occurrence;
    const end = start === extension?.occurrence ? extension.dueOn : addDays(periodStart(routine, index + 1), -1);
    if (!skipped(routine, start) && pausedDays(routine, start, end) < daysBetween(start, end) + 1) return start;
  }
  return null;
}
