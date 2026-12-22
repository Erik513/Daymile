/** What happened on past dates of a routine. */
import * as field from '../../shared/fields.mjs';
import { addDays } from '../../shared/calendar.mjs';
import { writeLog } from '../history.mjs';
import { isRelative, previousOccurrence } from './dates.mjs';
import { routineSchedule } from './schedule.mjs';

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
