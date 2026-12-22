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
 *
 * This module works out what is due today; the other files here are about one thing each.
 */
import * as field from '../../shared/fields.mjs';
import { addDays } from '../../shared/calendar.mjs';
import { conflict, PlannerError } from '../../shared/errors.mjs';
import { activeMilestone } from '../milestones.mjs';
import { advance, afterPauses, dueAtStart, isDayBased, isPaused, isRelative, lastWeekdayOccurrence, movedTo, nextWeekdayOccurrence, pauseAt, pausedDays, periodIndex, periodStart, previousOccurrence, skipped, weekdayOccurrence } from './dates.mjs';

/* ----- Schedule ----- */

export function routineMilestone(routine, current) {
  return routine.milestones?.length ?
    activeMilestone(routine.milestones, current, previousOccurrence(routine, current), true) : null;
}

export function occurrenceTarget(routine, active) {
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

const ROUTINE_CHANGED = ['This routine changed. Please try again.', 'Diese Routine wurde geändert. Bitte versuche es erneut.'];
export const changed = () => conflict(...ROUTINE_CHANGED);

/** Throws (with `message`, by default "This routine changed") unless `occurrence` is still the active occurrence of the routine. */
export function currentOccurrence(routine, today, occurrence, [english, german] = ROUTINE_CHANGED) {
  const schedule = routineSchedule(routine, today);
  if (!schedule.current || schedule.current !== occurrence) throw new PlannerError(english, german, 409);
  return schedule;
}
