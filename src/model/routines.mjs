/**
 * Routines repeat in one of three ways:
 *
 *  - Day rules: one occurrence per matching day, due that day. Either
 *    selected weekdays every N weeks (`weekdays`), days of the month
 *    (`monthDays`, -1 = last day) or the nth weekday of the month
 *    (`monthWeekday`), every N months. Single occurrences can be moved to
 *    another day (`moves`) or skipped.
 *  - Fixed rhythm ("every N days/weeks/months/years"): consecutive periods
 *    counted from the start date. The occurrence is due on the last day of
 *    its period, or on its first day with `due: 'start'`. Periods can be
 *    skipped; postponing shifts the whole rhythm.
 *  - After completion: the next occurrence opens the day after the last
 *    completion and is due one interval later. An unfinished occurrence
 *    stays due until it is done. Postponing extends its deadline.
 *
 * Pauses (`pauses: [{ from, to }]`) suspend a routine: nothing is due while
 * paused, and paused or skipped occurrences do not break milestone streaks.
 * Each occurrence is identified by its start date (`schedule.current`).
 */
import { addDays, addMonths, daysBetween, isoWeekday, monthsBetween } from './calendar.mjs';
import { conflict, PlannerError } from './errors.mjs';
import * as field from './fields.mjs';
import { measurementConfig } from './measurement.mjs';
import { validSteps } from './steps.mjs';
import { writeLog } from './history.mjs';
import { activeMilestone, arrangeLevels, configureMilestones, recordMilestone, setCurrentLevel, shiftLevel, undoLastMilestone } from './milestones.mjs';

const ROUTINE_UNITS = ['days', 'weeks', 'months', 'years'];
const REPEAT_MODES = ['fixed', 'afterCompletion'];
const MAX_PAUSES = 12;
const MAX_ADJUSTMENTS = 60;
/** Moves, skips and pauses older than this are dropped when a routine is saved. */
const HISTORY_DAYS = 60;
const SCAN_LIMIT = 400;

const DUE_MODES = ['end', 'start'];
const MAX_TIMES = 8;
const MONTH_LAST_DAY = -1;

/** Routines whose occurrences are single days picked by a rule (weekdays or month rules). */
const isDayBased = (routine) => Boolean(routine.weekdays?.length || routine.monthDays?.length || routine.monthWeekday);
const isRelative = (routine) => !isDayBased(routine) && routine.repeat === 'afterCompletion';
const dueAtStart = (routine) => !isDayBased(routine) && !isRelative(routine) && routine.due === 'start';

/* ----- Pauses ----- */

const pauseAt = (routine, date) => routine.pauses?.find(({ from, to }) => from <= date && date <= to);
const isPaused = (routine, date) => Boolean(pauseAt(routine, date));

/** First date on or after `date` that is not inside a pause. */
function afterPauses(routine, date) {
  let day = date;
  for (let pause = pauseAt(routine, day); pause; pause = pauseAt(routine, day)) day = addDays(pause.to, 1);
  return day;
}

/** Number of paused days between `from` and `to` (inclusive). */
function pausedDays(routine, from, to) {
  return (routine.pauses ?? []).reduce((sum, pause) => {
    const start = pause.from > from ? pause.from : from;
    const end = pause.to < to ? pause.to : to;
    return start <= end ? sum + daysBetween(start, end) + 1 : sum;
  }, 0);
}

/* ----- Intervals ----- */

/** `date` advanced by `count` intervals of the routine. */
function advance(routine, date, count = 1) {
  const steps = routine.every * count;
  if (routine.unit === 'weeks') return addDays(date, steps * 7);
  if (routine.unit === 'months') return addMonths(date, steps);
  if (routine.unit === 'years') return addMonths(date, steps * 12);
  return addDays(date, steps);
}

/** Start of the fixed period with index `index` (counted from the start date, no drift for months). */
const periodStart = (routine, index) => advance(routine, routine.start, index);

/** Index of the fixed period containing `date` (date ≥ start). */
function periodIndex(routine, date) {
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
const movedTo = (routine, date) => routine.moves?.some(({ to }) => to === date);
const mondayOf = (date) => addDays(date, 1 - isoWeekday(date));
const lastDayOfMonth = (date) => Number(addDays(addMonths(date.slice(0, 8) + '01', 1), -1).slice(8));
const matchesInterval = (offset, every) => ((offset % every) + every) % every === 0;

/** Whether the day rule of the routine picks `date` (ignoring moves, start, end and pauses). */
function naturalWeekday(routine, date) {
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
function weekdayOccurrence(routine, date) {
  return movedTo(routine, date) || (naturalWeekday(routine, date) && !movedFrom(routine, date));
}

function lastWeekdayOccurrence(routine) {
  if (!routine.end) return null;
  for (let day = routine.end, n = 0; n < SCAN_LIMIT && day >= routine.start; n++, day = addDays(day, -1)) {
    if (weekdayOccurrence(routine, day) && !isPaused(routine, day)) return day;
  }
  return null;
}

/** Next weekday occurrence strictly after `date` (and not before start), or null after the end. */
function nextWeekdayOccurrence(routine, date) {
  let day = addDays(date < routine.start ? addDays(routine.start, -1) : date, 1);
  for (let n = 0; n < SCAN_LIMIT; n++, day = addDays(day, 1)) {
    if (routine.end && day > routine.end && !movedTo(routine, day)) return null;
    if (weekdayOccurrence(routine, day) && !isPaused(routine, day)) return day;
  }
  return null;
}

/* ----- Previous occurrence (for milestone streaks) ----- */

const skipped = (routine, occurrence) => routine.skips?.includes(occurrence);

/** The occurrence before `current`, ignoring paused and skipped ones so they do not break a streak. */
function previousOccurrence(routine, current) {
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

/* ----- Schedule ----- */

function routineMilestone(routine, current) {
  return routine.milestones?.length ?
    activeMilestone(routine.milestones, current, previousOccurrence(routine, current), true) : null;
}

function occurrenceTarget(routine, active) {
  return active ? Math.round(routine.milestones[active.index].target * field.QUANTITY_SCALE) : routine.measurement.target;
}

const waiting = (next) => ({ current: null, next, done: false, completedOn: null });

function occurrence(routine, current, next, dueOn) {
  const done = routine.lastDone === current;
  const schedule = { current, next, dueOn, done, completedOn: done ? (routine.completedOn ?? routine.lastDone) : null };
  if (skipped(routine, current)) schedule.skipped = true;
  if (routine.times?.length) schedule.timesDone = routine.timesDone?.occurrence === current ? [...routine.timesDone.done] : [];
  if (routine.checklist?.length) schedule.checklistDone = routine.checklistDone?.occurrence === current ? [...routine.checklistDone.done] : [];
  if (routine.measurement) {
    schedule.amount = routine.measurement.occurrence === current ? routine.measurement.amount : 0;
    if (routine.milestones?.length) {
      schedule.activeMilestone = routineMilestone(routine, current);
      schedule.target = occurrenceTarget(routine, schedule.activeMilestone);
    }
  }
  return schedule;
}

function paused(routine, today, next) {
  return { ...waiting(next), paused: true, pausedUntil: pauseAt(routine, today).to };
}

function weekdaySchedule(routine, today) {
  const last = lastWeekdayOccurrence(routine);
  if (routine.end && last && today > last && !(routine.moves ?? []).some(({ to }) => to >= today)) {
    return { ...waiting(null), ended: true, endedOn: last };
  }
  if (isPaused(routine, today)) return paused(routine, today, nextWeekdayOccurrence(routine, today));
  if (today >= routine.start && weekdayOccurrence(routine, today) && (!routine.end || today <= routine.end || movedTo(routine, today))) {
    return occurrence(routine, today, nextWeekdayOccurrence(routine, today), today);
  }
  const next = nextWeekdayOccurrence(routine, addDays(today < routine.start ? routine.start : today, -1));
  if (!next && routine.end) return { ...waiting(null), ended: true, endedOn: last ?? routine.end };
  return waiting(next);
}

function fixedSchedule(routine, today) {
  if (routine.end && today > routine.end) return { ...waiting(null), ended: true };
  const { extension } = routine;
  if (extension?.shift && extension.occurrence <= today) {
    // A postponed period runs until the first period of the shifted rhythm after it.
    const following = periodStart(routine, periodIndex(routine, extension.dueOn) + 1);
    if (today < following) {
      const next = routine.end && following > routine.end ? null : following;
      if (isPaused(routine, today)) return paused(routine, today, next && afterPauses(routine, next));
      return occurrence(routine, extension.occurrence, next, extension.dueOn);
    }
  }
  if (today < routine.start) return waiting(afterPauses(routine, routine.start));
  const index = periodIndex(routine, today);
  const current = periodStart(routine, index);
  const following = periodStart(routine, index + 1);
  const next = routine.end && following > routine.end ? null : following;
  if (isPaused(routine, today)) return paused(routine, today, next && afterPauses(routine, next));
  const dueOn = dueAtStart(routine) ? current : next ? addDays(next, -1) : routine.end;
  return occurrence(routine, current, next, dueOn);
}

/** For after-completion routines: start of the open occurrence. */
function relativeCurrent(routine, today) {
  if (routine.lastDone) return today <= routine.completedOn ? routine.lastDone : addDays(routine.completedOn, 1);
  return routine.anchor ?? routine.start;
}

function relativeDueOn(routine, current) {
  if (routine.extension?.occurrence === current) return routine.extension.dueOn;
  let dueOn = addDays(advance(routine, current), -1);
  // Paused days extend the deadline. Repeat until no new pause falls into the extended window.
  for (let extra = pausedDays(routine, current, dueOn), applied = 0; extra > applied; extra = pausedDays(routine, current, dueOn)) {
    dueOn = addDays(dueOn, extra - applied);
    applied = extra;
  }
  return dueOn;
}

function relativeSchedule(routine, today) {
  const current = relativeCurrent(routine, today);
  if (routine.end && current > routine.end && routine.lastDone !== current) {
    return { ...waiting(null), ended: true, endedOn: routine.lastDone ?? undefined };
  }
  if (today < current) return waiting(afterPauses(routine, current));
  const done = routine.lastDone === current;
  if (!done && isPaused(routine, today)) return paused(routine, today, null);
  let dueOn = relativeDueOn(routine, current);
  if (routine.end && dueOn > routine.end) dueOn = routine.end;
  const schedule = occurrence(routine, current, null, dueOn);
  if (done) {
    const nextStart = addDays(routine.completedOn, 1);
    schedule.next = routine.end && nextStart > routine.end ? null : nextStart;
    if (schedule.next) schedule.nextDueOn = relativeDueOn({ ...routine, extension: undefined }, nextStart);
  }
  return schedule;
}

/**
 * The occurrence of `routine` that is relevant on planner day `today`:
 * `current` (start of the active occurrence or null), `next`, `dueOn`, `done`,
 * optionally `paused`/`pausedUntil`, `skipped`, `ended`/`endedOn`, and for
 * measured routines `amount`, `target` and `activeMilestone`.
 */
export function routineSchedule(routine, today) {
  if (isDayBased(routine)) return weekdaySchedule(routine, today);
  return isRelative(routine) ? relativeSchedule(routine, today) : fixedSchedule(routine, today);
}

/* ----- Completion ----- */

export function markRoutineDone(routine, schedule, today) {
  if (isRelative(routine) && routine.lastDone !== schedule.current) {
    routine.previousDone = previousOccurrence(routine, schedule.current);
    delete routine.anchor;
    delete routine.extension;
  }
  routine.lastDone = schedule.current;
  routine.completedOn = schedule.completedOn ?? today;
}

export function markRoutineOpen(routine, schedule) {
  if (isRelative(routine) && routine.lastDone === schedule.current) routine.anchor = schedule.current;
  routine.lastDone = null;
  routine.completedOn = null;
}

/**
 * Counts the milestones of a routine again from a value per day (the steps), so days logged later or on another
 * day count too. Only for routines whose occurrences are single days; others count as each occurrence is recorded.
 */
export function recountMilestones(routine, valueOn, today) {
  const singleDays = isDayBased(routine) || (!isRelative(routine) && routine.unit === 'days' && (routine.every ?? 1) === 1);
  if (!routine.milestones?.length || !singleDays) return;
  // A switch by hand stays: only days from then on are counted again (and levels reached by counting since).
  const from = routine.milestones.map((milestone) => milestone.from ?? '').sort().at(-1);
  for (const milestone of routine.milestones) {
    if (milestone.days && !(from && milestone.reachedOn && milestone.reachedOn < from)) Object.assign(milestone, { streak: 0, lastQualifiedOn: null, reachedOn: null });
  }
  const end = routineSchedule(routine, today).current ?? today;
  let previous = null;
  for (let day = from > routine.start ? from : routine.start; day <= end; day = addDays(day, 1)) {
    if ((isDayBased(routine) && !weekdayOccurrence(routine, day)) || isPaused(routine, day) || skipped(routine, day)) continue;
    const active = activeMilestone(routine.milestones, day, previous);
    if (!active) return;
    recordMilestone(routine.milestones[active.index], day, previous, active.streak, valueOn(day) * field.QUANTITY_SCALE >= occurrenceTarget(routine, active));
    previous = day;
  }
}

/** Re-derives completion of the current occurrence from its recorded amount. */
export function updateRoutineCompletion(routine, schedule, today) {
  if (!schedule.current || routine.measurement.occurrence !== schedule.current) return;
  const active = routineMilestone(routine, schedule.current);
  const reached = routine.measurement.amount >= occurrenceTarget(routine, active);
  if (active) {
    recordMilestone(routine.milestones[active.index], schedule.current, previousOccurrence(routine, schedule.current),
      active.streak, reached);
  }
  if (reached) markRoutineDone(routine, schedule, today);
  else if (schedule.done) markRoutineOpen(routine, schedule);
}

/* ----- Editing ----- */

function configureMeasurement(routine, input, entry, sameSchedule, today) {
  const previous = entry?.measurement;
  const config = measurementConfig(input, previous);
  if (!config) return;
  // Entered as the current amount plus levels: the highest becomes the final target.
  const levels = Object.hasOwn(input, 'levels') ? arrangeLevels(input, config.target / field.QUANTITY_SCALE, false) : null;
  if (levels) {
    config.target = field.quantity(levels.final, ['The target amount', 'Die Zielmenge']);
    input = { ...input, milestones: levels.milestones };
  }
  const milestones = configureMilestones(input, entry,
    { direction: 'increase', target: config.target / field.QUANTITY_SCALE }, sameSchedule);
  if (levels) setCurrentLevel(milestones, levels.current, addDays(routineSchedule(routine, today).current ?? today, -1));
  if (milestones.length) routine.milestones = milestones;
  else delete routine.milestones;
  const schedule = routineSchedule(routine, today);
  const retained = sameSchedule ? previous : null;
  routine.measurement = {
    ...config,
    occurrence: retained?.occurrence ?? (schedule.done ? schedule.current : null),
    amount: retained?.amount ?? (schedule.done ? config.target : 0)
  };
  updateRoutineCompletion(routine, schedule, today);
}

function validPauses(value, today) {
  if (!Array.isArray(value) || value.length > MAX_PAUSES) {
    throw new PlannerError('You can add up to ' + MAX_PAUSES + ' pauses.', 'Du kannst bis zu ' + MAX_PAUSES + ' Pausen eintragen.');
  }
  const pauses = value.map((pause) => {
    const from = field.date(pause?.from, ['The pause start', 'Der Pausenbeginn'], true);
    const to = field.date(pause?.to, ['The pause end', 'Das Pausenende'], true);
    if (to < from) throw new PlannerError('A pause must end on or after its start.', 'Eine Pause muss am oder nach ihrem Beginn enden.');
    if (daysBetween(from, to) > 365) throw new PlannerError('A pause can last up to one year.', 'Eine Pause kann bis zu einem Jahr dauern.');
    return { from, to };
  }).filter(({ to }) => daysBetween(to, today) <= HISTORY_DAYS).sort((a, b) => a.from.localeCompare(b.from));
  // Merge overlapping or adjacent pauses.
  return pauses.reduce((merged, pause) => {
    const last = merged.at(-1);
    if (last && pause.from <= addDays(last.to, 1)) last.to = pause.to > last.to ? pause.to : last.to;
    else merged.push({ ...pause });
    return merged;
  }, []);
}

const recent = (date, today) => daysBetween(date, today) <= HISTORY_DAYS;

/** Several times per day, e.g. ['08:00', '20:00']; null for none. */
function validTimes(value) {
  if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return null;
  if (!Array.isArray(value) || value.length > MAX_TIMES) {
    throw new PlannerError('You can add up to ' + MAX_TIMES + ' times per day.', 'Du kannst bis zu ' + MAX_TIMES + ' Uhrzeiten pro Tag eintragen.');
  }
  return [...new Set(value.map((time) => field.time(time, ['A time of day', 'Eine Uhrzeit'], true)))].sort();
}

function validMonthDays(value) {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || !value.length || value.length > 32 ||
      value.some((day) => !Number.isInteger(day) || (day !== MONTH_LAST_DAY && (day < 1 || day > 31)))) {
    throw new PlannerError('Choose at least one valid day of the month.', 'Wähle mindestens einen gültigen Tag im Monat.');
  }
  return [...new Set(value)].sort((a, b) => (a === MONTH_LAST_DAY ? 99 : a) - (b === MONTH_LAST_DAY ? 99 : b));
}

function validMonthWeekday(value) {
  if (value === null || value === undefined) return null;
  const valid = value && [1, 2, 3, 4, MONTH_LAST_DAY].includes(value.nth) && Number.isInteger(value.weekday) &&
    value.weekday >= 1 && value.weekday <= 7;
  if (!valid) throw new PlannerError('Choose which weekday of the month.', 'Wähle, welcher Wochentag im Monat.');
  return { nth: value.nth, weekday: value.weekday };
}

/** First day from `from` to `to` that matches the day rule, or null. */
function firstRuleDay(rule, from, to) {
  for (let day = from, n = 0; day <= to && n < 800; day = addDays(day, 1), n++) {
    if (naturalWeekday(rule, day)) return day;
  }
  return null;
}

/** Validates routine input and returns the routine to store. */
export function routineFields(common, input, entry, today) {
  const supplied = (key) => Object.hasOwn(input, key) ? input[key] : (entry?.[key] ?? null);
  const weekdays = field.weekdays(supplied('weekdays'));
  const monthDays = validMonthDays(supplied('monthDays'));
  const monthWeekday = validMonthWeekday(supplied('monthWeekday'));
  if ([weekdays, monthDays, monthWeekday].filter(Boolean).length > 1) {
    throw new PlannerError('Choose one way to repeat.', 'Wähle eine Art der Wiederholung.');
  }
  const dayRule = weekdays ? 'weeks' : (monthDays || monthWeekday) ? 'months' : null;
  const maxEvery = dayRule === 'weeks' ? 52 : dayRule === 'months' ? 12 : 365;
  const every = field.integer(input.every === '' || input.every === undefined ? 1 : input.every,
    1, maxEvery, ['The interval', 'Das Intervall']);
  const unit = weekdays ? 'days' : dayRule === 'months' ? 'months' : input.unit;
  if (!ROUTINE_UNITS.includes(unit)) {
    throw new PlannerError('Choose days, weeks, months or years for the interval.', 'Wähle Tage, Wochen, Monate oder Jahre als Intervall.');
  }
  const requestedRepeat = Object.hasOwn(input, 'repeat') ? input.repeat : (entry?.repeat ?? 'fixed');
  if (!REPEAT_MODES.includes(requestedRepeat)) {
    throw new PlannerError('Choose how the routine repeats.', 'Wähle, wie sich die Routine wiederholt.');
  }
  const repeat = dayRule ? 'fixed' : requestedRepeat;
  const due = Object.hasOwn(input, 'due') ? input.due : (entry?.due ?? 'end');
  if (!DUE_MODES.includes(due)) throw new PlannerError('Choose when the routine is due.', 'Wähle, wann die Routine fällig ist.');
  const start = field.date(input.start, ['The start date', 'Das Startdatum'], true);
  const dueTime = field.time(field.entered(input, entry, 'dueTime'), ['The due time', 'Die Fälligkeitszeit']);
  const end = field.date(field.entered(input, entry, 'end'), ['The end date', 'Das Enddatum']);
  if (end && end < start) {
    throw new PlannerError('The end date must be on or after the start date.',
      'Das Enddatum muss am oder nach dem Startdatum liegen.');
  }
  if (dayRule && end && !firstRuleDay({ weekdays, monthDays, monthWeekday, every, start }, start, end)) {
    throw new PlannerError('No date between the start and end matches this rule.',
      'Zwischen Start und Ende passt kein Termin zu dieser Regel.');
  }
  const sameSchedule = entry?.every === every && entry.unit === unit && entry.start === start &&
    (entry.repeat ?? 'fixed') === repeat && (entry.weekdays ?? []).join(',') === (weekdays ?? []).join(',') &&
    (entry.monthDays ?? []).join(',') === (monthDays ?? []).join(',') &&
    JSON.stringify(entry.monthWeekday ?? null) === JSON.stringify(monthWeekday);
  const routine = {
    ...common, every, unit, weekdays, start, end, dueTime,
    lastDone: sameSchedule ? entry.lastDone : null,
    completedOn: sameSchedule ? entry.completedOn : null
  };
  if (repeat === 'afterCompletion') routine.repeat = repeat;
  if (monthDays) routine.monthDays = monthDays;
  if (monthWeekday) routine.monthWeekday = monthWeekday;
  if (!dayRule && repeat === 'fixed' && due === 'start') routine.due = due;
  const pauses = validPauses(Object.hasOwn(input, 'pauses') ? input.pauses : (entry?.pauses ?? []), today);
  if (pauses.length) routine.pauses = pauses;
  if (sameSchedule) {
    for (const key of ['anchor', 'previousDone', 'extension']) if (entry[key]) routine[key] = entry[key];
    const moves = entry.moves?.filter(({ from, to }) => recent(from, today) || recent(to, today));
    const skips = entry.skips?.filter((date) => recent(date, today));
    if (moves?.length) routine.moves = moves;
    if (skips?.length) routine.skips = skips;
  }
  const times = validTimes(Object.hasOwn(input, 'times') ? input.times : (entry?.times ?? null));
  if (times) {
    if (Object.hasOwn(input, 'measurement') ? input.measurement : entry?.measurement) {
      throw new PlannerError('Use either several times per day or an amount.', 'Nutze entweder mehrere Uhrzeiten oder eine Menge.');
    }
    routine.times = times;
    const ticked = sameSchedule && entry.timesDone ? entry.timesDone.done.filter((time) => times.includes(time)) : [];
    if (ticked.length) routine.timesDone = { occurrence: entry.timesDone.occurrence, done: ticked };
    syncTimesCompletion(routine, routineSchedule(routine, today), today);
  }
  configureMeasurement(routine, input, entry, sameSchedule, today);
  // Steps start unticked for every occurrence; the ticks of the current one survive an edit.
  const steps = validSteps(input, entry).map(({ id, title }) => ({ id, title }));
  if (steps.length) {
    if (routine.times || routine.measurement) {
      throw new PlannerError('Use either steps or several times or an amount.', 'Nutze entweder Zwischenschritte oder mehrere Uhrzeiten oder eine Menge.');
    }
    routine.checklist = steps;
    const ticked = sameSchedule && entry.checklistDone ? entry.checklistDone.done.filter((id) => steps.some((step) => step.id === id)) : [];
    if (ticked.length) routine.checklistDone = { occurrence: entry.checklistDone.occurrence, done: ticked };
  }
  // The history survives edits; a new routine starts recording today.
  routine.logSince = entry?.logSince ?? today;
  if (entry?.log) routine.log = entry.log;
  return routine;
}

/** A routine with several times per day is done once every time of the occurrence is ticked. */
function syncTimesCompletion(routine, schedule, today) {
  if (!schedule.current) return;
  const done = routine.times.every((time) => schedule.timesDone?.includes(time) ||
    (routine.timesDone?.occurrence === schedule.current && routine.timesDone.done.includes(time)));
  if (done && !schedule.done) markRoutineDone(routine, schedule, today);
  if (!done && schedule.done) markRoutineOpen(routine, schedule);
}

/** Ticks or unticks one time of the current occurrence. */
export function toggleRoutineTime(routine, { occurrence, time, done }, today) {
  const schedule = currentOccurrence(routine, today, occurrence);
  if (!routine.times?.includes(time) || typeof done !== 'boolean') throw changed();
  const ticked = new Set(schedule.timesDone);
  if (done) ticked.add(time);
  else ticked.delete(time);
  routine.timesDone = { occurrence: schedule.current, done: [...ticked].sort() };
  syncTimesCompletion(routine, { ...schedule, timesDone: routine.timesDone.done }, today);
}

/** Ticks or unticks one step of the current occurrence; the routine itself is ticked on its own. */
export function toggleRoutineStep(routine, { occurrence, itemId, done }, today) {
  const schedule = currentOccurrence(routine, today, occurrence);
  if (!routine.checklist?.some(({ id }) => id === itemId) || typeof done !== 'boolean') throw changed();
  const ticked = new Set(schedule.checklistDone);
  if (done) ticked.add(itemId);
  else ticked.delete(itemId);
  // Kept in the order of the steps.
  routine.checklistDone = { occurrence: schedule.current, done: routine.checklist.map(({ id }) => id).filter((id) => ticked.has(id)) };
}

/** Ticks or unticks all times of the current occurrence at once (the main check button). */
export function completeAllTimes(routine, schedule, done, today) {
  routine.timesDone = { occurrence: schedule.current, done: done ? [...routine.times] : [] };
  syncTimesCompletion(routine, { ...schedule, timesDone: routine.timesDone.done }, today);
}

/* ----- History ----- */

/** What the current occurrence achieved: amount, ticked times or 1 for done (0 for nothing). */
function occurrenceValue(routine, schedule) {
  if (routine.measurement) return schedule.amount ?? 0;
  if (routine.times?.length) return schedule.timesDone?.length ?? 0;
  return schedule.done ? 1 : 0;
}

/** Writes the current occurrence into the routine's history log. */
export function recordRoutineLog(routine, today) {
  const schedule = routineSchedule(routine, today);
  if (!schedule.current) return;
  routine.logSince ??= schedule.current;
  const value = occurrenceValue(routine, schedule);
  routine.log = writeLog(routine.log, schedule.current, value || null);
}

/**
 * What counted as done on `date`: the amount of the milestone that was active then (a milestone is active
 * until the day it was reached), else the final target; one time or one tick for routines without an amount.
 */
function doneValue(routine, date) {
  if (!routine.measurement) return routine.times?.length || 1;
  const milestone = routine.milestones?.find(({ reachedOn }) => !reachedOn || reachedOn >= date);
  return milestone ? Math.round(milestone.target * field.QUANTITY_SCALE) : routine.measurement.target;
}

/** The amount that counted as done on `date` (in thousandths): the milestone active then, else the final target. */
export const routineTargetOn = (routine, date) => doneValue(routine, date);

/**
 * The last `count` occurrences up to today, newest first:
 * `{ date, value, target, state: 'done' | 'partial' | 'missed' | 'open' | 'unknown' }`.
 * 'open' is today's unfinished occurrence; 'unknown' is before recording began.
 */
export function routineHistory(routine, today, count = 12) {
  const log = routine.log ?? {};
  const since = routine.logSince ?? today;
  const schedule = routineSchedule(routine, today);
  const dates = [];
  if (isRelative(routine)) {
    dates.push(...Object.keys(log).sort().reverse().filter((date) => date <= today));
    if (schedule.current && !dates.includes(schedule.current)) dates.unshift(schedule.current);
  } else {
    let occurrence = schedule.current ?? previousOccurrence(routine, addDays(today, 1));
    while (occurrence && dates.length < count) {
      if (occurrence <= today) dates.push(occurrence);
      occurrence = previousOccurrence(routine, occurrence);
    }
  }
  // Dates before the routine starts are not occurrences (a routine that has not begun has no history yet).
  return dates.filter((date) => date >= routine.start).slice(0, count).map((date) => {
    const target = doneValue(routine, date);
    const value = log[date] ?? (routine.lastDone === date ? target : 0);
    let state = value >= target ? 'done' : value > 0 ? 'partial' : 'missed';
    if (state === 'missed' && date === schedule.current) state = 'open';
    if (state === 'missed' && date < since) state = 'unknown';
    return { date, value, target, state };
  });
}

const ROUTINE_CHANGED = ['This routine changed. Please try again.', 'Diese Routine wurde geändert. Bitte versuche es erneut.'];
const changed = () => conflict(...ROUTINE_CHANGED);

/** Throws (with `message`, by default "This routine changed") unless `occurrence` is still the active occurrence of the routine. */
export function currentOccurrence(routine, today, occurrence, [english, german] = ROUTINE_CHANGED) {
  const schedule = routineSchedule(routine, today);
  if (!schedule.current || schedule.current !== occurrence) throw new PlannerError(english, german, 409);
  return schedule;
}

/* ----- Skipping, postponing and pausing ----- */

/** The occurrence a quick action applies to: the active one, or else the next one. */
function targetOccurrence(routine, today, occurrence) {
  const schedule = routineSchedule(routine, today);
  if (schedule.current === occurrence) return { schedule, active: true };
  if (schedule.next === occurrence && !schedule.current) return { schedule, active: false };
  throw changed();
}

function limitAdjustments(list) {
  if (list.length > MAX_ADJUSTMENTS) {
    throw new PlannerError('This routine has too many changed dates.', 'Diese Routine hat zu viele geänderte Termine.');
  }
}

/** Marks an occurrence as skipped (or restores it). Not available for after-completion routines. */
export function skipOccurrence(routine, { occurrence, skip = true }, today) {
  if (isRelative(routine)) {
    throw new PlannerError('Routines that repeat after completion cannot skip a date. Postpone it instead.',
      'Routinen, die nach Erledigung neu starten, können nicht übersprungen werden. Verschiebe sie stattdessen.');
  }
  if (typeof skip !== 'boolean') throw changed();
  const { schedule } = targetOccurrence(routine, today, occurrence);
  if (skip && schedule.done) throw conflict('This date is already done.', 'Dieser Termin ist bereits erledigt.');
  const skips = (routine.skips ?? []).filter((date) => date !== occurrence && recent(date, today));
  if (skip) skips.push(occurrence);
  limitAdjustments(skips);
  if (skips.length) routine.skips = skips.sort();
  else delete routine.skips;
}

function shiftDate(date, days) {
  return date ? addDays(date, days) : date;
}

/** Moves recorded milestone progress along when the whole schedule shifts, so streaks continue. */
function shiftProgress(routine, fromDate, days) {
  for (const milestone of routine.milestones ?? []) {
    if (!milestone.reachedOn && milestone.lastQualifiedOn) milestone.lastQualifiedOn = shiftDate(milestone.lastQualifiedOn, days);
  }
  if (routine.measurement?.occurrence && routine.measurement.occurrence >= fromDate) {
    routine.measurement.occurrence = shiftDate(routine.measurement.occurrence, days);
  }
}

function moveWeekdayOccurrences(routine, occurrences, days, today) {
  const moves = (routine.moves ?? []).filter(({ from, to }) => recent(from, today) || recent(to, today));
  const leaving = new Set(occurrences);
  const targets = occurrences.map((date) => addDays(date, days));
  for (const target of targets) {
    const taken = !leaving.has(target) && weekdayOccurrence(routine, target);
    if (target < today || taken || isPaused(routine, target) || (routine.end && target > routine.end)) {
      throw new PlannerError('That day already has a date or is not available.', 'An diesem Tag gibt es schon einen Termin oder er ist nicht verfügbar.');
    }
  }
  const updated = moves.filter(({ to }) => !leaving.has(to));
  occurrences.forEach((date, index) => {
    const original = moves.find(({ to }) => to === date)?.from ?? date;
    if (original !== targets[index]) updated.push({ from: original, to: targets[index] });
  });
  limitAdjustments(updated);
  if (updated.length) routine.moves = updated.sort((a, b) => a.from.localeCompare(b.from));
  else delete routine.moves;
  routine.skips = routine.skips?.filter((date) => !leaving.has(date));
  if (!routine.skips?.length) delete routine.skips;
  if (routine.measurement?.occurrence && leaving.has(routine.measurement.occurrence)) {
    routine.measurement.occurrence = addDays(routine.measurement.occurrence, days);
  }
}

/** Upcoming weekday occurrences from `first` through the end of its week (Sunday). */
function occurrencesThisWeek(routine, first) {
  const sunday = addDays(first, 7 - isoWeekday(first));
  const result = [];
  for (let day = first; day && day <= sunday; day = nextWeekdayOccurrence(routine, day)) result.push(day);
  return result;
}

/**
 * Postpones an occurrence by `days`.
 *  - Weekdays: `scope` 'once' moves only this date, 'week' moves the rest of
 *    this week, 'following' shifts the weekday plan permanently.
 *  - Fixed rhythm: shifts the whole rhythm.
 *  - After completion: extends the current deadline.
 */
/**
 * Moves an occurrence by `days`. A negative number moves it earlier again: down to its original day (or today),
 * so a date moved too far can be taken back.
 */
export function postponeOccurrence(routine, { occurrence, days, scope = 'once' }, today) {
  field.integer(days, -365, 365, ['The number of days', 'Die Anzahl der Tage']);
  if (!days) throw new PlannerError('Choose another date.', 'Wähle ein anderes Datum.');
  const { schedule, active } = targetOccurrence(routine, today, occurrence);
  if (active && schedule.done) throw conflict('This date is already done.', 'Dieser Termin ist bereits erledigt.');
  const notBefore = (date, earliest) => {
    if (date < earliest) throw new PlannerError('A date can be moved back to its original day at the earliest, and not into the past.', 'Ein Termin lässt sich höchstens bis zu seinem ursprünglichen Tag vorziehen, nicht in die Vergangenheit.');
  };
  if (days < 0 && scope !== 'once') throw new PlannerError('Only a single date can be moved earlier.', 'Nur ein einzelner Termin lässt sich vorziehen.');

  if (isDayBased(routine)) {
    if (!routine.weekdays?.length && scope !== 'once') {
      throw new PlannerError('Monthly dates can only be moved one at a time.', 'Monatliche Termine lassen sich nur einzeln verschieben.');
    }
    if (scope === 'following') {
      routine.weekdays = [...new Set(routine.weekdays.map((day) => (day - 1 + days) % 7 + 1))].sort((a, b) => a - b);
      routine.start = addDays(occurrence, days);
      routine.moves = routine.moves?.filter(({ from, to }) => from < occurrence && to < occurrence);
      routine.skips = routine.skips?.filter((date) => date < occurrence);
      if (!routine.moves?.length) delete routine.moves;
      if (!routine.skips?.length) delete routine.skips;
      if (routine.end && routine.start > routine.end) routine.end = routine.start;
      shiftProgress(routine, occurrence, days);
      return;
    }
    if (scope !== 'once' && scope !== 'week') throw new PlannerError('Choose what to postpone.', 'Wähle, was verschoben werden soll.');
    const original = routine.moves?.find(({ to }) => to === occurrence)?.from ?? occurrence;
    if (scope === 'once' && Math.abs(daysBetween(original, addDays(occurrence, days))) > 6) {
      throw new PlannerError('A single date can be moved by up to 6 days.', 'Ein einzelner Termin kann um bis zu 6 Tage verschoben werden.');
    }
    const occurrences = scope === 'week' ? occurrencesThisWeek(routine, occurrence) : [occurrence];
    moveWeekdayOccurrences(routine, [...occurrences].reverse(), days, today);
    return;
  }

  if (isRelative(routine)) {
    if (!active) {
      notBefore(addDays(occurrence, days), today);
      routine.anchor = addDays(occurrence, days);
      return;
    }
    notBefore(addDays(schedule.dueOn, days), occurrence > today ? occurrence : today);
    routine.extension = { occurrence, dueOn: addDays(schedule.dueOn, days) };
    return;
  }

  // Fixed rhythm: this period ends `days` later and every following period moves along.
  if (!active) {
    notBefore(addDays(occurrence, days), today);
    routine.start = addDays(routine.start, days);
    return;
  }
  const shift = (routine.extension?.occurrence === occurrence ? routine.extension.shift : 0) + days;
  notBefore(shift, 0);
  // Moved back to its original day: the period is plain again.
  if (shift === 0) delete routine.extension;
  else routine.extension = { occurrence, dueOn: addDays(schedule.dueOn, days), shift };
  routine.start = addDays(routine.start, days);
  routine.skips = routine.skips?.map((date) => date > occurrence ? addDays(date, days) : date);
  if (routine.extension && routine.end && routine.end < routine.extension.dueOn) routine.end = routine.extension.dueOn;
  for (const milestone of routine.milestones ?? []) {
    if (!milestone.reachedOn && milestone.lastQualifiedOn && milestone.lastQualifiedOn < occurrence) {
      milestone.lastQualifiedOn = addDays(milestone.lastQualifiedOn, days);
    }
  }
}

/** Adds a pause from `from` to `to` (inclusive). */
export function pauseRoutine(routine, { from, to }, today) {
  const pauses = validPauses([...(routine.pauses ?? []), { from, to }], today);
  if (field.date(to, ['The pause end', 'Das Pausenende'], true) < today) {
    throw new PlannerError('The pause must end today or later.', 'Die Pause muss heute oder später enden.');
  }
  routine.pauses = pauses;
}

/** Ends the pause that covers today, or removes the next upcoming one. */
export function resumeRoutine(routine, today) {
  const pauses = routine.pauses ?? [];
  const current = pauseAt(routine, today) ?? pauses.find(({ from }) => from > today);
  if (!current) throw changed();
  const remaining = pauses.filter((pause) => pause !== current);
  if (current.from < today) remaining.push({ from: current.from, to: addDays(today, -1) });
  remaining.sort((a, b) => a.from.localeCompare(b.from));
  if (remaining.length) routine.pauses = remaining;
  else delete routine.pauses;
}

/** Takes back the last reached milestone of a measured routine (scheduled occurrences count). */
export function undoRoutineMilestone(routine) {
  undoLastMilestone(routine.milestones, (date) => previousOccurrence(routine, date));
}

/** Switches a measured routine to its next or previous level; the current occurrence already uses the new amount. */
export function shiftRoutineLevel(routine, direction, today) {
  const schedule = routineSchedule(routine, today);
  shiftLevel(routine.milestones, direction, addDays(schedule.current ?? today, -1), today);
  if (routine.measurement) updateRoutineCompletion(routine, routineSchedule(routine, today), today);
}
