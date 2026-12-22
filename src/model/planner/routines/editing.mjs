/** The fields of a routine as the editor sends them. */
import * as field from '../../shared/fields.mjs';
import { addDays, daysBetween } from '../../shared/calendar.mjs';
import { PlannerError } from '../../shared/errors.mjs';
import { measurementConfig } from '../measurement.mjs';
import { arrangeLevels, configureMilestones, setCurrentLevel } from '../milestones.mjs';
import { syncTimesCompletion, updateRoutineCompletion } from './completion.mjs';
import { DUE_MODES, HISTORY_DAYS, MAX_PAUSES, MAX_TIMES, MONTH_LAST_DAY, naturalWeekday, REPEAT_MODES, ROUTINE_UNITS } from './dates.mjs';
import { routineSchedule } from './schedule.mjs';
import { validSteps } from '../steps.mjs';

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

export function validPauses(value, today) {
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

export const recent = (date, today) => daysBetween(date, today) <= HISTORY_DAYS;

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
  // A window of the day: from `startTime` until `dueTime` (the deadline); either may stand alone.
  const startTime = field.time(field.entered(input, entry, 'startTime'), ['The start time', 'Die Startzeit']);
  if (startTime && dueTime && startTime >= dueTime) {
    throw new PlannerError('The “until” time must be after the “from” time.', 'Die Uhrzeit „bis“ muss nach „von“ liegen.');
  }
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
    ...(startTime ? { startTime } : {}),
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
