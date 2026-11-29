/**
 * Routines repeat from a start date, either every N days/weeks or on
 * selected weekdays. Each occurrence has its own completion and amount.
 */
import { addDays, dayNumber, nearestWeekday } from './calendar.mjs';
import { PlannerError } from './errors.mjs';
import * as field from './fields.mjs';
import { measurementConfig } from './measurement.mjs';
import { activeMilestone, configureMilestones, recordMilestone } from './milestones.mjs';

const hasWeekdays = (routine) => Boolean(routine.weekdays?.length);
const intervalDays = (routine) => routine.every * (routine.unit === 'weeks' ? 7 : 1);

function previousOccurrence(routine, current) {
  return hasWeekdays(routine) ? nearestWeekday(routine.weekdays, addDays(current, -1), -1) :
    addDays(current, -intervalDays(routine));
}

function routineMilestone(routine, current) {
  return routine.milestones?.length ?
    activeMilestone(routine.milestones, current, previousOccurrence(routine, current), true) : null;
}

function occurrenceTarget(routine, active) {
  return active ? Math.round(routine.milestones[active.index].target * field.QUANTITY_SCALE) : routine.measurement.target;
}

const waiting = (next) => ({ current: null, next, done: false, completedOn: null });

function activeOccurrence(routine, current, next) {
  const done = routine.lastDone === current;
  const following = routine.end && next > routine.end ? null : next;
  const schedule = {
    current,
    next: following,
    dueOn: hasWeekdays(routine) ? current : following ? addDays(following, -1) : routine.end,
    done,
    completedOn: done ? (routine.completedOn ?? routine.lastDone) : null
  };
  if (routine.measurement) {
    schedule.amount = routine.measurement.occurrence === current ? routine.measurement.amount : 0;
    if (routine.milestones?.length) {
      schedule.activeMilestone = routineMilestone(routine, current);
      schedule.target = occurrenceTarget(routine, schedule.activeMilestone);
    }
  }
  return schedule;
}

/**
 * The occurrence of `routine` that is relevant on planner day `today`:
 * `current` (active occurrence start or null), `next`, `dueOn`, `done`, and,
 * for measured routines, `amount`, `target` and `activeMilestone`.
 */
export function routineSchedule(routine, today) {
  if (hasWeekdays(routine)) {
    const last = routine.end && nearestWeekday(routine.weekdays, routine.end, -1);
    if (last && today > last) return { ...waiting(null), ended: true, endedOn: last };
    const selected = nearestWeekday(routine.weekdays, today < routine.start ? routine.start : today);
    if (selected !== today) return waiting(selected);
    return activeOccurrence(routine, today, nearestWeekday(routine.weekdays, addDays(today, 1)));
  }
  if (routine.end && today > routine.end) return { ...waiting(null), ended: true };
  const daysSinceStart = dayNumber(today) - dayNumber(routine.start);
  if (daysSinceStart < 0) return waiting(routine.start);
  const step = intervalDays(routine);
  const current = addDays(routine.start, Math.floor(daysSinceStart / step) * step);
  return activeOccurrence(routine, current, addDays(current, step));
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
  if (reached) {
    routine.lastDone = schedule.current;
    routine.completedOn = schedule.completedOn ?? today;
  } else if (schedule.done) {
    routine.lastDone = null;
    routine.completedOn = null;
  }
}

function configureMeasurement(routine, input, entry, sameSchedule, today) {
  const previous = entry?.measurement;
  const config = measurementConfig(input, previous);
  if (!config) return;
  const milestones = configureMilestones(input, entry,
    { direction: 'increase', target: config.target / field.QUANTITY_SCALE }, sameSchedule);
  if (milestones.length) routine.milestones = milestones;
  const schedule = routineSchedule(routine, today);
  const retained = sameSchedule ? previous : null;
  routine.measurement = {
    ...config,
    occurrence: retained?.occurrence ?? (schedule.done ? schedule.current : null),
    amount: retained?.amount ?? (schedule.done ? config.target : 0)
  };
  updateRoutineCompletion(routine, schedule, today);
}

/** Validates routine input and returns the routine to store. */
export function routineFields(common, input, entry, today) {
  const weekdays = field.weekdays(Object.hasOwn(input, 'weekdays') ? input.weekdays : (entry?.weekdays ?? null));
  const every = weekdays ? 1 : field.integer(input.every === '' || input.every === undefined ? 1 : input.every,
    1, 365, ['The interval', 'Das Intervall']);
  const unit = weekdays ? 'days' : input.unit;
  if (unit !== 'days' && unit !== 'weeks') {
    throw new PlannerError('Choose days or weeks for the interval.', 'Wähle Tage oder Wochen als Intervall.');
  }
  const start = field.date(input.start, ['The start date', 'Das Startdatum'], true);
  const dueTime = field.time(field.entered(input, entry, 'dueTime'), ['The due time', 'Die Fälligkeitszeit']);
  const end = field.date(field.entered(input, entry, 'end'), ['The end date', 'Das Enddatum']);
  if (end && end < start) {
    throw new PlannerError('The end date must be on or after the start date.',
      'Das Enddatum muss am oder nach dem Startdatum liegen.');
  }
  if (weekdays && end && nearestWeekday(weekdays, start) > end) {
    throw new PlannerError('There are no selected weekdays between the start and end dates.',
      'Zwischen Start und Ende liegt keiner der ausgewählten Wochentage.');
  }
  const sameSchedule = entry?.every === every && entry.unit === unit && entry.start === start &&
    (entry.weekdays ?? []).join(',') === (weekdays ?? []).join(',');
  const routine = {
    ...common, every, unit, weekdays, start, end, dueTime,
    lastDone: sameSchedule ? entry.lastDone : null,
    completedOn: sameSchedule ? entry.completedOn : null
  };
  configureMeasurement(routine, input, entry, sameSchedule, today);
  return routine;
}

/** Throws unless `occurrence` is still the active occurrence of the routine. */
export function currentOccurrence(routine, today, occurrence, [english, german]) {
  const schedule = routineSchedule(routine, today);
  if (!schedule.current || schedule.current !== occurrence) throw new PlannerError(english, german, 409);
  return schedule;
}
