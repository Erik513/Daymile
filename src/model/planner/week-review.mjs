/** The figures of the weekly review: what happened in one week (tasks, routines, goals, trainings, weight). Pure. */
import { addDays } from '../shared/calendar.mjs';
import { followsFitness, loggedDates, marksOf, trainingCount, weekStartOf } from '../fitness/fitness.mjs';
import { routineHistory } from './routines/history.mjs';

const inRange = (date, from, to) => Boolean(date) && date >= from && date <= to;
/** The last logged value on or before `date`. */
const valueOn = (log, date) => {
  const day = Object.keys(log ?? {}).filter((key) => key <= date).sort().at(-1);
  return day === undefined ? undefined : log[day];
};

/**
 * What happened in the week `offset` weeks before the current one (`weekStart` is the first weekday, 1 = Monday).
 * `routines` are the routines with dates in the week (`dates` oldest first, `done`, `ratio`); `kept` of `total` dates were done.
 */
export function weekFigures(data, offset = 0, weekStart = 1) {
  const from = addDays(weekStartOf(data.today, weekStart), offset * 7);
  const to = addDays(from, 6);
  const upto = to > data.today ? data.today : to;
  const tasks = data.tasks.filter(({ completedOn }) => inRange(completedOn, from, upto));
  const routines = data.routines.filter((routine) => !followsFitness('routine', routine)).map((routine) => ({
    routine,
    dates: routineHistory(routine, data.today, 120).filter(({ date, state }) => inRange(date, from, upto) && state !== 'unknown' && state !== 'open').reverse()
  })).filter(({ dates }) => dates.length)
    .map((entry) => ({ ...entry, done: entry.dates.filter(({ state }) => state === 'done').length }))
    .map((entry) => ({ ...entry, ratio: entry.done / entry.dates.length }));
  const total = routines.reduce((sum, { dates }) => sum + dates.length, 0);
  const kept = routines.reduce((sum, { done }) => sum + done, 0);
  const best = [...routines].sort((a, b) => b.ratio - a.ratio || b.dates.length - a.dates.length)[0];
  const worst = [...routines].sort((a, b) => a.ratio - b.ratio || b.dates.length - a.dates.length)[0];
  const goals = data.goals.filter((goal) => !followsFitness('goal', goal)).map((goal) => ({ goal, before: valueOn(goal.log, addDays(from, -1)), after: valueOn(goal.log, upto) }))
    .filter(({ before, after }) => after !== undefined && before !== after);
  const trainings = data.fitness ? trainingCount(data.fitness, loggedDates(data.fitness).filter((date) => inRange(date, from, upto))) : 0;
  const sickDays = data.fitness ? loggedDates(data.fitness).filter((date) => inRange(date, from, upto) && marksOf(data.fitness, date).sick).length : 0;
  const weights = data.fitness?.weights ?? {};
  const loggedInWeek = Object.keys(weights).filter((date) => inRange(date, from, upto)).sort();
  const weightBefore = valueOn(weights, addDays(from, -1)) ?? weights[loggedInWeek[0]];
  const weightChange = loggedInWeek.length && weightBefore !== undefined ? weights[loggedInWeek.at(-1)] - weightBefore : null;
  return { from, to, tasks, routines, total, kept, best, worst, goals, trainings, sickDays, weightChange };
}
