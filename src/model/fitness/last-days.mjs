/** The last seven days of Fitness at a glance: one row per day and the sums on top. Pure; the UI formats and draws. */
import { addDays } from '../shared/calendar.mjs';
import { routineTargetOn } from '../planner/routines/history.mjs';
import { marksOf } from './fitness.mjs';

/** The routine that follows the steps, if there is one. */
export const stepsRoutine = (data) => data.routines.find((routine) => routine.fitnessSource?.type === 'steps');

/**
 * The steps that count as the daily target on `date`: the milestone of the routine that was active then, else its final
 * target. 0 without a routine and for days before it started: there was no target to reach then.
 */
export const stepsTargetOn = (data, date) => {
  const routine = stepsRoutine(data);
  return routine && !(date < routine.start) ? Math.round(routineTargetOn(routine, date) / 1000) : 0;
};

/**
 * Seven days from today backwards. A row has the `date`, the weight (`value`), its `delta` against the day before with a
 * weight (also from before the seven days; null without one), the `steps` and the `marks`. The sums use only the seven days:
 * `average` and `change` of the weight (change = newest minus oldest, null with fewer than two), `stepsAverage`, `reached`
 * (days that met the step target, null without a step routine), `trainings`, `alcohol` and `sick`.
 */
export function lastDays(data, count = 7) {
  const { fitness, today } = data;
  const dates = Array.from({ length: count }, (_, index) => addDays(today, -index));
  const before = Object.keys(fitness.weights).filter((date) => date < dates.at(-1)).sort().at(-1);
  const rows = dates.map((date, index) => {
    const value = fitness.weights[date];
    const earlier = dates.slice(index + 1).find((day) => fitness.weights[day] !== undefined) ?? before;
    return { date, value, delta: value !== undefined && earlier ? value - fitness.weights[earlier] : null, steps: fitness.steps[date], marks: marksOf(fitness, date) };
  });
  const weighed = dates.filter((date) => fitness.weights[date] !== undefined);
  const walkedDays = dates.filter((date) => fitness.steps[date] !== undefined);
  return {
    rows,
    average: weighed.length ? weighed.reduce((sum, date) => sum + fitness.weights[date], 0) / weighed.length : null,
    change: weighed.length > 1 ? fitness.weights[weighed[0]] - fitness.weights[weighed.at(-1)] : null,
    stepsAverage: walkedDays.length ? walkedDays.reduce((sum, date) => sum + fitness.steps[date], 0) / walkedDays.length : null,
    reached: stepsRoutine(data) ? walkedDays.filter((date) => stepsTargetOn(data, date) && fitness.steps[date] >= stepsTargetOn(data, date)).length : null,
    trainings: rows.reduce((sum, { marks }) => sum + marks.trained, 0),
    alcohol: rows.filter(({ marks }) => marks.alcohol).length,
    sick: rows.filter(({ marks }) => marks.sick).length
  };
}
