/**
 * Fitness: body weight, training plans and the trainings done.
 *
 *   fitness: {
 *     weights:  { 'YYYY-MM-DD': kg },
 *     sessions: { 'YYYY-MM-DD': [dayId, …] },
 *     plans:    [{ id, name, days: [{ id, name, weekdays?, exercises: [
 *                 { id, name, sets, reps, unit: 'reps' | 'seconds', weight, log } ] }] }]
 *   }
 *
 * Goals can take their progress from the body weight or from one exercise
 * (`goal.fitnessSource`); they follow every value logged here.
 */
import { addDays } from './calendar.mjs';
import { notFound, PlannerError } from './errors.mjs';
import * as field from './fields.mjs';
import { setGoalProgress } from './goals.mjs';
import { writeLog } from './history.mjs';
import { newId } from './ids.mjs';

export const MAX_PLANS = 12;
export const MAX_DAYS = 14;
export const MAX_EXERCISES = 30;
export const MIN_BODY_WEIGHT = 10;
export const MAX_BODY_WEIGHT = 700;
/** Body weights are kept far longer than other histories (about thirteen years of daily entries). */
export const WEIGHT_LIMIT = 5000;

export const emptyFitness = () => ({ weights: {}, sessions: {}, plans: [] });

/** Stored fitness data merged over an empty one. */
export const fitnessOf = (content) => ({ ...emptyFitness(), ...(content.fitness ?? {}) });

/** The value an exercise is measured by: its weight, or reps/seconds for body-weight exercises. */
export const exerciseMetric = (exercise) => exercise.weight > 0 ? 'weight' : 'reps';
export const exerciseValue = (exercise) => exercise.weight > 0 ? exercise.weight : exercise.reps;

const own = (state) => {
  state.fitness ??= emptyFitness();
  state.fitness.weights ??= {};
  state.fitness.sessions ??= {};
  state.fitness.plans ??= [];
  return state.fitness;
};

/** The newest logged body weight, or null. */
export function latestWeight(weights) {
  const date = Object.keys(weights ?? {}).sort().at(-1);
  return date ? { date, weight: weights[date] } : null;
}

/** Goals that follow the body weight take the newest logged value. */
function feedWeightGoals(state, today) {
  const latest = latestWeight(state.fitness?.weights);
  if (!latest) return;
  for (const goal of state.goals) {
    if (goal.fitnessSource?.type === 'bodyweight' && goal.progress !== latest.weight) setGoalProgress(goal, latest.weight, today);
  }
}

/** Goals that follow an exercise take its current weight (or reps) while the metric still matches. */
function feedExerciseGoals(state, exercise, today) {
  for (const goal of state.goals) {
    const source = goal.fitnessSource;
    if (source?.type === 'exercise' && source.id === exercise.id && source.metric === exerciseMetric(exercise) &&
        goal.progress !== exerciseValue(exercise)) {
      setGoalProgress(goal, exerciseValue(exercise), today);
    }
  }
}

/** Removes the link of goals that followed an exercise that no longer exists. */
function dropGoalLinks(state, exerciseIds) {
  for (const goal of state.goals) {
    if (goal.fitnessSource?.type === 'exercise' && exerciseIds.has(goal.fitnessSource.id)) delete goal.fitnessSource;
  }
}

const allExercises = (plan) => plan.days.flatMap((day) => day.exercises);

/** Validates a goal's `fitnessSource` input (null or '' for none); returns the value to store or undefined. */
export function validatedSource(state, input) {
  if (input === null || input === '' || input === undefined) return undefined;
  const invalid = () => new PlannerError('Choose where the progress comes from.', 'Wähle, woher der Fortschritt kommt.');
  if (typeof input !== 'object') throw invalid();
  if (input.type === 'bodyweight') return { type: 'bodyweight' };
  if (input.type === 'exercise') {
    const exercise = state.fitness?.plans?.flatMap(allExercises).find(({ id }) => id === input.id);
    if (!exercise || !['weight', 'reps'].includes(input.metric)) throw invalid();
    return { type: 'exercise', id: exercise.id, metric: input.metric };
  }
  throw invalid();
}

function weightValue(value) {
  const weight = field.decimal(value, ['The weight', 'Das Gewicht'], 1);
  if (weight < MIN_BODY_WEIGHT || weight > MAX_BODY_WEIGHT) {
    throw new PlannerError('The body weight must be between ' + MIN_BODY_WEIGHT + ' and ' + MAX_BODY_WEIGHT + ' kg.',
      'Das Körpergewicht muss zwischen ' + MIN_BODY_WEIGHT + ' und ' + MAX_BODY_WEIGHT + ' kg liegen.');
  }
  return weight;
}

function exerciseFields(input, previous, today) {
  const unit = input?.unit ?? 'reps';
  if (!['reps', 'seconds'].includes(unit)) throw new PlannerError('Choose repetitions or seconds.', 'Wähle Wiederholungen oder Sekunden.');
  const exercise = {
    id: previous?.id ?? newId(),
    name: field.text(input?.name, 60, ['The exercise name', 'Der Name der Übung'], true),
    sets: field.integer(input?.sets, 1, 20, ['The number of sets', 'Die Anzahl der Sätze']),
    reps: field.integer(input?.reps, 1, unit === 'seconds' ? 3600 : 1000, [unit === 'seconds' ? 'The seconds' : 'The repetitions', unit === 'seconds' ? 'Die Sekunden' : 'Die Wiederholungen']),
    unit,
    weight: field.decimal(input?.weight ?? 0, ['The weight', 'Das Gewicht'], 0),
    log: previous?.log ?? {}
  };
  if (exercise.weight > 1000) throw new PlannerError('The weight can be at most 1000 kg.', 'Das Gewicht darf höchstens 1000 kg betragen.');
  // The history follows the value the exercise is measured by.
  if (!previous || exerciseValue(previous) !== exerciseValue(exercise) || exerciseMetric(previous) !== exerciseMetric(exercise)) {
    exercise.log = writeLog(exercise.log, today, exerciseValue(exercise));
  }
  return exercise;
}

function dayFields(input, previous, today) {
  if (!Array.isArray(input?.exercises) || input.exercises.length > MAX_EXERCISES) {
    throw new PlannerError('A training day can have up to ' + MAX_EXERCISES + ' exercises.', 'Ein Trainingstag kann bis zu ' + MAX_EXERCISES + ' Übungen haben.');
  }
  const exercises = new Map((previous?.exercises ?? []).map((exercise) => [exercise.id, exercise]));
  const day = {
    id: previous?.id ?? newId(),
    name: field.text(input.name, 40, ['The day name', 'Der Name des Tages'], true),
    exercises: input.exercises.map((exercise) => exerciseFields(exercise, typeof exercise?.id === 'string' ? exercises.get(exercise.id) : undefined, today))
  };
  const weekdays = Array.isArray(input.weekdays) && input.weekdays.length ? field.weekdays(input.weekdays) : null;
  if (weekdays) day.weekdays = weekdays;
  return day;
}

function planFields(input, previous, today) {
  if (!Array.isArray(input?.days) || !input.days.length || input.days.length > MAX_DAYS) {
    throw new PlannerError('A plan needs 1 to ' + MAX_DAYS + ' training days.', 'Ein Plan braucht 1 bis ' + MAX_DAYS + ' Trainingstage.');
  }
  const days = new Map((previous?.days ?? []).map((day) => [day.id, day]));
  return {
    id: previous?.id ?? newId(),
    name: field.text(input.name, 60, ['The plan name', 'Der Name des Plans'], true),
    days: input.days.map((day) => dayFields(day, typeof day?.id === 'string' ? days.get(day.id) : undefined, today))
  };
}

const findPlan = (state, id) => {
  const plan = state.fitness?.plans?.find((candidate) => candidate.id === id);
  if (!plan) throw notFound('This plan has already been removed.', 'Dieser Plan wurde bereits entfernt.');
  return plan;
};

export const fitnessCommands = {
  logWeight(state, { date, weight }, { today }) {
    const day = field.date(date === undefined || date === '' ? today : date, ['The date', 'Das Datum'], true);
    if (day > today) throw new PlannerError('The date cannot be in the future.', 'Das Datum darf nicht in der Zukunft liegen.');
    const fitness = own(state);
    fitness.weights = writeLog(fitness.weights, day, weightValue(weight), WEIGHT_LIMIT);
    feedWeightGoals(state, today);
  },

  /** Adds many weights at once (an import). Values of the same day are replaced. */
  importWeights(state, { weights }, { today }) {
    const entries = weights && typeof weights === 'object' && !Array.isArray(weights) ? Object.entries(weights) : [];
    if (!entries.length || entries.length > WEIGHT_LIMIT) {
      throw new PlannerError('Import between 1 and ' + WEIGHT_LIMIT + ' weights at a time.', 'Importiere zwischen 1 und ' + WEIGHT_LIMIT + ' Gewichten auf einmal.');
    }
    const fitness = own(state);
    const next = { ...fitness.weights };
    for (const [date, weight] of entries) {
      if (field.date(date, ['The date', 'Das Datum'], true) > today) {
        throw new PlannerError('The date cannot be in the future.', 'Das Datum darf nicht in der Zukunft liegen.');
      }
      next[date] = weightValue(weight);
    }
    const dates = Object.keys(next).sort();
    fitness.weights = Object.fromEntries(dates.slice(Math.max(0, dates.length - WEIGHT_LIMIT)).map((date) => [date, next[date]]));
    feedWeightGoals(state, today);
  },

  deleteWeight(state, { date }, { today }) {
    const fitness = own(state);
    if (!Object.hasOwn(fitness.weights, date)) throw notFound('This entry has already been removed.', 'Dieser Eintrag wurde bereits entfernt.');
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
  const weekday = ((Math.floor(Date.parse(date + 'T00:00:00Z') / 86_400_000) + 3) % 7 + 7) % 7 + 1;
  return addDays(date, -((weekday - weekStart + 7) % 7));
}
