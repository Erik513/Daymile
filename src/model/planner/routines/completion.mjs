/** Ticking a routine off: the whole date, its times of day or its steps, and the streaks of its levels. */
import * as field from '../../shared/fields.mjs';
import { addDays } from '../../shared/calendar.mjs';
import { activeMilestone, recordMilestone } from '../milestones.mjs';
import { isDayBased, isPaused, isRelative, previousOccurrence, skipped, weekdayOccurrence } from './dates.mjs';
import { changed, currentOccurrence, occurrenceTarget, routineMilestone, routineSchedule } from './schedule.mjs';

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

/** A routine with several times per day is done once every time of the occurrence is ticked. */
export function syncTimesCompletion(routine, schedule, today) {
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
