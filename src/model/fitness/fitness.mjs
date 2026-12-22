/**
 * Fitness: body weight, training plans and the trainings done.
 *
 *   fitness: {
 *     weights:  { 'YYYY-MM-DD': kg },
 *     steps:    { 'YYYY-MM-DD': steps (whole number) },
 *     sessions: { 'YYYY-MM-DD': [dayId, …] },
 *     plans:    [{ id, name, days: [{ id, name, weekdays?, exercises: [
 *                 { id, name, sets, reps, unit: 'reps' | 'seconds', weight, log } ] }] }]
 *   }
 *
 * Goals can take their progress from the body weight or from one exercise
 * (`goal.fitnessSource`); they follow every value logged here.
 */
import * as field from '../shared/fields.mjs';
import { addDays, isoWeekday } from '../shared/calendar.mjs';
import { entryGone, notFound, PlannerError } from '../shared/errors.mjs';
import { allExercises, exerciseMetric, exerciseValue, MARKS, MAX_PLANS, WEIGHT_LIMIT } from './limits.mjs';
import { exerciseFields, findPlan, pastDate, planFields, stepsValue, validMark, validMarks, weightValue, writeMarks } from './validation.mjs';
import { setGoalProgress } from '../planner/goals.mjs';
import { writeLog } from '../planner/history.mjs';

const emptyFitness = () => ({ weights: {}, steps: {}, sessions: {}, days: {}, plans: [] });

/**
 * The marks of one day: `trained` is the number of trainings (0, 1, 2 …; training days of a plan that were
 * ticked count too, whichever number is higher), `alcohol` and `sick` are true or false.
 */
export function marksOf(fitness, date) {
  const stored = fitness.days?.[date] ?? {};
  const marked = stored.trained === true ? 1 : Number.isInteger(stored.trained) ? stored.trained : 0;
  return { trained: Math.max(marked, fitness.sessions?.[date]?.length ?? 0), alcohol: Boolean(stored.alcohol), sick: Boolean(stored.sick) };
}

/** Trainings in total on the given dates (a day with two trainings counts twice). */
export const trainingCount = (fitness, dates) => dates.reduce((sum, date) => sum + marksOf(fitness, date).trained, 0);

/** Every date with a weight or a mark, oldest first. */
export const loggedDates = (fitness) => [...new Set([...Object.keys(fitness.weights ?? {}), ...Object.keys(fitness.days ?? {}), ...Object.keys(fitness.sessions ?? {})])].sort();

/** Dates on which the user trained (marked, or a plan's training day ticked). */
export const trainedDates = (fitness) => loggedDates(fitness).filter((date) => marksOf(fitness, date).trained);

/** Stored fitness data merged over an empty one. */
export const fitnessOf = (content) => ({ ...emptyFitness(), ...(content.fitness ?? {}) });

/**
 * Routines that follow the steps and goals that follow the body weight or the steps live in Fitness (and in its
 * card on Today), not in the lists of tasks, routines and goals.
 */
export const followsFitness = (kind, entry) => kind === 'routine' ? entry.fitnessSource?.type === 'steps' :
  kind === 'goal' && ['bodyweight', 'steps'].includes(entry.fitnessSource?.type);

const own = (state) => {
  state.fitness ??= emptyFitness();
  state.fitness.weights ??= {};
  state.fitness.steps ??= {};
  state.fitness.sessions ??= {};
  state.fitness.days ??= {};
  state.fitness.plans ??= [];
  return state.fitness;
};

/** The newest logged body weight, or null. */
export function latestWeight(weights) {
  const date = Object.keys(weights ?? {}).sort().at(-1);
  return date ? { date, weight: weights[date] } : null;
}

/** Lets every goal that follows a fitness source of `type` take the value `valueFor(source)` (undefined leaves the goal alone). */
function feedGoals(state, today, type, valueFor) {
  let changed = false;
  for (const goal of state.goals) {
    if (goal.fitnessSource?.type !== type) continue;
    const value = valueFor(goal.fitnessSource, goal);
    if (value !== undefined && goal.progress !== value) {
      setGoalProgress(goal, value, today);
      changed = true;
    }
  }
  return changed;
}

/** Goals that follow the body weight take the newest logged value. */
const feedWeightGoals = (state, today) => feedGoals(state, today, 'bodyweight', () => latestWeight(state.fitness?.weights)?.weight);

/**
 * The value a goal that follows the steps shows: all steps (`total`) or the best day (`best`), counted from
 * the goal's start date `from`; without one every logged day counts.
 */
export function stepsProgress(steps, metric, from) {
  const values = Object.entries(steps ?? {}).filter(([date]) => !from || date >= from).map(([, value]) => value);
  const value = metric === 'best' ? Math.max(0, ...values) : values.reduce((sum, entry) => sum + entry, 0);
  // A goal's value stops at the largest amount a goal can hold.
  return Math.min(value, field.MAX_QUANTITY / field.QUANTITY_SCALE);
}

/** Goals that follow the steps take the total (or best day) since their start. Returns whether one changed. */
export const feedStepGoals = (state, today) => feedGoals(state, today, 'steps', ({ metric }, goal) => stepsProgress(state.fitness?.steps, metric, goal.start));

/** Stores the steps of one day (0 removes them) and lets the goals that follow the steps know. */
export function writeSteps(state, day, steps, today) {
  const fitness = own(state);
  fitness.steps = writeLog(fitness.steps, day, steps || null, WEIGHT_LIMIT);
  feedStepGoals(state, today);
}

/** Goals that follow an exercise take its current weight (or reps) while the metric still matches. */
const feedExerciseGoals = (state, exercise, today) => feedGoals(state, today, 'exercise', (source) =>
  source.id === exercise.id && source.metric === exerciseMetric(exercise) ? exerciseValue(exercise) : undefined);

/** Removes the link of goals that followed an exercise that no longer exists. */
function dropGoalLinks(state, exerciseIds) {
  for (const goal of state.goals) {
    if (goal.fitnessSource?.type === 'exercise' && exerciseIds.has(goal.fitnessSource.id)) delete goal.fitnessSource;
  }
}

export const fitnessCommands = {
  /** Logs the steps of a day (today unless a date is given); 0 takes the entry back. */
  logSteps(state, { date, steps }, { today }) {
    writeSteps(state, pastDate(date, today), stepsValue(steps), today);
  },

  /**
   * Saves one day: its weight (omit to leave it, null to remove it) and/or its marks (replaced as a whole).
   */
  saveDay(state, { date, weight, steps, marks }, { today }) {
    const day = pastDate(date, today);
    const fitness = own(state);
    const nextMarks = marks === undefined ? undefined : validMarks(marks);
    if (weight !== undefined && weight !== null) fitness.weights = writeLog(fitness.weights, day, weightValue(weight), WEIGHT_LIMIT);
    else if (weight === null && Object.hasOwn(fitness.weights, day)) fitness.weights = writeLog(fitness.weights, day, null, WEIGHT_LIMIT);
    const nextSteps = steps === undefined ? undefined : stepsValue(steps);
    if (nextMarks) writeMarks(fitness, day, nextMarks);
    if (nextSteps !== undefined) writeSteps(state, day, nextSteps, today);
    feedWeightGoals(state, today);
  },

  /** Sets or clears one mark of a day (today unless a date is given). */
  setMark(state, { date, mark, value }, { today }) {
    if (!MARKS.includes(mark) || !validMark(mark, value)) throw new PlannerError('Choose trained, alcohol or sick.', 'Wähle Training, Alkohol oder krank.');
    const day = pastDate(date, today);
    const fitness = own(state);
    const marks = { ...(fitness.days[day] ?? {}) };
    if (value) marks[mark] = mark === 'trained' && value === true ? 1 : value;
    else delete marks[mark];
    writeMarks(fitness, day, marks);
  },

  /** Removes everything logged for a day: weight and marks. */
  deleteDay(state, { date }, { today }) {
    const fitness = own(state);
    if (!Object.hasOwn(fitness.weights, date) && !Object.hasOwn(fitness.days, date)) {
      throw entryGone();
    }
    fitness.weights = writeLog(fitness.weights, date, null, WEIGHT_LIMIT);
    fitness.days = writeLog(fitness.days, date, null, WEIGHT_LIMIT);
    feedWeightGoals(state, today);
  },

  logWeight(state, { date, weight }, { today }) {
    const fitness = own(state);
    fitness.weights = writeLog(fitness.weights, pastDate(date, today), weightValue(weight), WEIGHT_LIMIT);
    feedWeightGoals(state, today);
  },

  /** Adds many weights at once (an import). Values of the same day are replaced, or with `keep` stay as they are. */
  importWeights(state, { weights, marks, steps, keep }, { today }) {
    const entries = weights && typeof weights === 'object' && !Array.isArray(weights) ? Object.entries(weights) : [];
    const markEntries = marks && typeof marks === 'object' && !Array.isArray(marks) ? Object.entries(marks) : [];
    const stepEntries = steps && typeof steps === 'object' && !Array.isArray(steps) ? Object.entries(steps) : [];
    if ((!entries.length && !markEntries.length && !stepEntries.length) || [entries, markEntries, stepEntries].some((list) => list.length > WEIGHT_LIMIT)) {
      throw new PlannerError('Import between 1 and ' + WEIGHT_LIMIT + ' weights at a time.', 'Importiere zwischen 1 und ' + WEIGHT_LIMIT + ' Körpergewichten auf einmal.');
    }
    const fitness = own(state);
    const next = { ...fitness.weights };
    const stays = (values, date) => keep === true && Object.hasOwn(values ?? {}, date);
    for (const [date, weight] of entries) {
      pastDate(date, today);
      if (!stays(fitness.weights, date)) next[date] = weightValue(weight);
    }
    const nextDays = { ...fitness.days };
    for (const [date, entry] of markEntries) {
      pastDate(date, today);
      const set = validMarks(entry);
      if (stays(fitness.days, date)) continue;
      if (Object.keys(set).length) nextDays[date] = set;
      else delete nextDays[date];
    }
    const nextSteps = { ...fitness.steps };
    for (const [date, count] of stepEntries) {
      pastDate(date, today);
      if (!stays(fitness.steps, date)) nextSteps[date] = stepsValue(count);
    }
    const dayDates = Object.keys(nextDays).sort();
    fitness.days = Object.fromEntries(dayDates.slice(Math.max(0, dayDates.length - WEIGHT_LIMIT)).map((date) => [date, nextDays[date]]));
    const dates = Object.keys(next).sort();
    fitness.weights = Object.fromEntries(dates.slice(Math.max(0, dates.length - WEIGHT_LIMIT)).map((date) => [date, next[date]]));
    const stepDates = Object.keys(nextSteps).sort();
    fitness.steps = Object.fromEntries(stepDates.slice(Math.max(0, stepDates.length - WEIGHT_LIMIT)).map((date) => [date, nextSteps[date]]));
    if (stepEntries.length) feedStepGoals(state, today);
    feedWeightGoals(state, today);
  },

  deleteWeight(state, { date }, { today }) {
    const fitness = own(state);
    if (!Object.hasOwn(fitness.weights, date)) throw entryGone();
    fitness.weights = writeLog(fitness.weights, date, null, WEIGHT_LIMIT);
    feedWeightGoals(state, today);
  },

  savePlan(state, { id, plan }, { today }) {
    const fitness = own(state);
    const previous = id ? findPlan(state, id) : undefined;
    if (!previous && fitness.plans.length >= MAX_PLANS) {
      throw new PlannerError('You can keep up to ' + MAX_PLANS + ' plans.', 'Du kannst bis zu ' + MAX_PLANS + ' Pläne behalten.');
    }
    const next = planFields(plan, previous, today);
    if (previous) {
      fitness.plans[fitness.plans.indexOf(previous)] = next;
      const kept = new Set(allExercises(next).map(({ id: exerciseId }) => exerciseId));
      dropGoalLinks(state, new Set(allExercises(previous).map(({ id: exerciseId }) => exerciseId).filter((exerciseId) => !kept.has(exerciseId))));
    } else {
      fitness.plans.push(next);
    }
    for (const exercise of allExercises(next)) feedExerciseGoals(state, exercise, today);
  },

  deletePlan(state, { id }) {
    const fitness = own(state);
    const plan = findPlan(state, id);
    fitness.plans.splice(fitness.plans.indexOf(plan), 1);
    dropGoalLinks(state, new Set(allExercises(plan).map((exercise) => exercise.id)));
  },

  /** Marks a training day as done (or not done) on `today`. */
  logSession(state, { planId, dayId, done }, { today }) {
    const fitness = own(state);
    const plan = findPlan(state, planId);
    if (!plan.days.some((day) => day.id === dayId) || typeof done !== 'boolean') {
      throw new PlannerError('This training day no longer exists.', 'Dieser Trainingstag existiert nicht mehr.');
    }
    const ids = (fitness.sessions[today] ?? []).filter((id) => id !== dayId);
    if (done) ids.push(dayId);
    fitness.sessions = writeLog(fitness.sessions, today, ids.length ? ids : null);
  },

  /** Sets the weight (or reps/seconds for body-weight exercises) of one exercise. */
  setExerciseValue(state, { planId, dayId, exerciseId, weight, reps }, { today }) {
    const plan = findPlan(state, planId);
    const day = plan.days.find(({ id }) => id === dayId);
    const exercise = day?.exercises.find(({ id }) => id === exerciseId);
    if (!exercise) throw notFound('This exercise has already been removed.', 'Diese Übung wurde bereits entfernt.');
    const next = exerciseFields({ ...exercise, weight: weight ?? exercise.weight, reps: reps ?? exercise.reps }, exercise, today);
    day.exercises[day.exercises.indexOf(exercise)] = next;
    feedExerciseGoals(state, next, today);
  }
};

/** Trainings done in the week of `date` (ISO weekday of the first day: 1 = Monday, 7 = Sunday). */
export function weekStartOf(date, weekStart = 1) {
  return addDays(date, -((isoWeekday(date) - weekStart + 7) % 7));
}
