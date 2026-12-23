/** What was to do on a day that is over, to tick off what was forgotten. Pure. */
import { addDays } from '../shared/calendar.mjs';
import { followsFitness } from '../fitness/fitness.mjs';
import { isDayBased, isRelative, isPaused } from './routines/dates.mjs';
import { routineHistory } from './routines/history.mjs';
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
 * The tasks and routines of `date`: routines that were due then, tasks that were done then or were open and due by then.
 * `routines`: `{ routine, occurrence, value, target, done }`, `tasks`: `{ task, done }`. Routines that follow the steps are left out.
 */
export function pastDay(data, date) {
  const routines = data.routines.filter((routine) => !routine.fitnessSource && !followsFitness('routine', routine) && routine.start <= date && !isPaused(routine, date))
    .map((routine) => ({ routine, ...occurrenceOn(routine, date, data.today) })).filter(({ occurrence }) => occurrence);
  const tasks = data.tasks.filter((task) => task.completedOn === date || (!task.completedOn && task.date && task.date <= date))
    .map((task) => ({ task, done: task.completedOn === date }));
  return { routines, tasks };
}
