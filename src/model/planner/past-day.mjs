/** What was to do on a day that is over, to tick off what was forgotten. Pure. */
import { addDays } from '../shared/calendar.mjs';
import { followsFitness } from '../fitness/fitness.mjs';
import { isDayBased, isRelative, isPaused, skipped } from './routines/dates.mjs';
import { routineHistory, routineTargetOn } from './routines/history.mjs';
import { dueAtStart } from './routines/dates.mjs';

/** The routine's occurrence that was due on `date` (`{ value, target, done }`), else undefined. */
function occurrenceOn(routine, date, today) {
  const history = routineHistory(routine, today, 40);
  const { schedule } = routine;
  let found;
  if (isRelative(routine)) {
    // Done on that day, or open and already due then.
    found = history.find((each) => each.date === date && each.value > 0) ??
      history.find((each) => each.date === schedule?.current && each.date <= date && !schedule.done && schedule.dueOn <= date);
  } else if (isDayBased(routine) || dueAtStart(routine)) {
    found = history.find((each) => each.date === date);
  } else {
    // A period is due on its last day: the day before the next one starts.
    found = history.find((each, index) => (index ? addDays(history[index - 1].date, -1) : schedule?.dueOn) === date);
  }
  return found && { occurrence: found.date, value: found.value, target: found.target, done: found.value >= found.target };
}

/**
 * The occurrence that was running on `date` without being due yet, so it may have been done early: a period that
 * ends later, or an open date counted from the last completion. Days and dates due at their start have none.
 */
function earlyOccurrenceOn(routine, date, today) {
  const { schedule } = routine;
  if (isRelative(routine)) {
    if (!schedule?.current || schedule.current > date || schedule.done || schedule.dueOn <= date) return undefined;
    const value = routine.log?.[date] ?? 0;
    const target = routineTargetOn(routine, date);
    return { occurrence: schedule.current, value, target, done: value >= target };
  }
  if (isDayBased(routine) || dueAtStart(routine)) return undefined;
  const found = routineHistory(routine, today, 40).find((each) => each.date <= date);
  return found && !skipped(routine, found.date) ? { occurrence: found.date, value: found.value, target: found.target, done: found.value >= found.target } : undefined;
}

/** A routine counted from the last completion is recorded on the day it was done, others on their occurrence. */
const row = (routine, found, date) => ({ routine, ...found, record: isRelative(routine) ? date : found.occurrence });

/** The row of one task or routine on `date`, whether it was due then or not. */
export function pastRow(data, date, kind, id) {
  const day = pastDay(data, date);
  const list = kind === 'task' ? 'tasks' : 'routines';
  return [...day[list], ...day.early[list]].find((each) => each[kind].id === id);
}

/**
 * The tasks and routines of `date`: routines that were due then, tasks that were done then or were open and due by then.
 * `routines`: `{ routine, occurrence, record, value, target, done }`, `tasks`: `{ task, done }`; `early` holds, in the same
 * form, what was not due yet. Routines that follow the steps are left out.
 */
export function pastDay(data, date) {
  const routines = [];
  const early = [];
  for (const routine of data.routines) {
    if (routine.fitnessSource || followsFitness('routine', routine) || routine.start > date || isPaused(routine, date)) continue;
    const due = occurrenceOn(routine, date, data.today);
    if (due) routines.push(row(routine, due, date));
    else {
      const ahead = earlyOccurrenceOn(routine, date, data.today);
      if (ahead) early.push(row(routine, ahead, date));
    }
  }
  const tasks = data.tasks.filter((task) => task.completedOn === date || (!task.completedOn && task.date && task.date <= date))
    .map((task) => ({ task, done: task.completedOn === date }));
  const open = data.tasks.filter((task) => !task.completedOn && !(task.date && task.date <= date)).map((task) => ({ task, done: false }));
  return { routines, tasks, early: { routines: early, tasks: open } };
}
