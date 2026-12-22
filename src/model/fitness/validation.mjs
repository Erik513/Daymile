/** Checks what Fitness commands receive: the source of a goal, weights, exercises, days, plans, marks and steps. */
import * as field from '../shared/fields.mjs';
import { notFound, PlannerError } from '../shared/errors.mjs';
import { allExercises, EXERCISE_UNITS, exerciseMetric, exerciseValue, MARKS, MAX_BODY_WEIGHT, MAX_DAYS, MAX_EXERCISES, MAX_STEPS, MAX_TRAININGS, MIN_BODY_WEIGHT, WEIGHT_LIMIT } from './limits.mjs';
import { writeLog } from '../planner/history.mjs';
import { newId } from '../shared/ids.mjs';

/** Validates a goal's `fitnessSource` input (null or '' for none); returns the value to store or undefined. */
export function validatedSource(state, input) {
  if (input === null || input === '' || input === undefined) return undefined;
  const invalid = () => new PlannerError('Choose where the progress comes from.', 'Wähle, woher der Fortschritt kommt.');
  if (typeof input !== 'object') throw invalid();
  if (input.type === 'bodyweight') return { type: 'bodyweight' };
  if (input.type === 'steps') {
    if (!['total', 'best'].includes(input.metric)) throw invalid();
    return { type: 'steps', metric: input.metric };
  }
  if (input.type === 'exercise') {
    const exercise = state.fitness?.plans?.flatMap(allExercises).find(({ id }) => id === input.id);
    if (!exercise || !['weight', 'reps'].includes(input.metric)) throw invalid();
    return { type: 'exercise', id: exercise.id, metric: input.metric };
  }
  throw invalid();
}

export function weightValue(value) {
  // Body weights are kept with two decimal places.
  const weight = Math.round(field.decimal(value, ['The weight', 'Das Körpergewicht'], 1) * 100) / 100;
  if (weight < MIN_BODY_WEIGHT || weight > MAX_BODY_WEIGHT) {
    throw new PlannerError('The body weight must be between ' + MIN_BODY_WEIGHT + ' and ' + MAX_BODY_WEIGHT + ' kg.',
      'Das Körpergewicht muss zwischen ' + MIN_BODY_WEIGHT + ' und ' + MAX_BODY_WEIGHT + ' kg liegen.');
  }
  return weight;
}

export function exerciseFields(input, previous, today) {
  const unit = input?.unit ?? 'reps';
  if (!Object.hasOwn(EXERCISE_UNITS, unit)) throw new PlannerError('Choose what a set counts.', 'Wähle, was ein Satz zählt.');
  const exercise = {
    id: previous?.id ?? newId(),
    name: field.text(input?.name, 60, ['The exercise name', 'Der Name der Übung'], true),
    sets: field.integer(input?.sets, 1, 20, ['The number of sets', 'Die Anzahl der Sätze']),
    reps: field.integer(input?.reps, 1, EXERCISE_UNITS[unit], {
      reps: ['The repetitions', 'Die Wiederholungen'], seconds: ['The seconds', 'Die Sekunden'],
      minutes: ['The minutes', 'Die Minuten'], meters: ['The meters', 'Die Meter'] }[unit]),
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

export function planFields(input, previous, today) {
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

export const findPlan = (state, id) => {
  const plan = state.fitness?.plans?.find((candidate) => candidate.id === id);
  if (!plan) throw notFound('This plan has already been removed.', 'Dieser Plan wurde bereits entfernt.');
  return plan;
};

export const validMark = (mark, value) => mark === 'trained' ?
  typeof value === 'boolean' || (Number.isInteger(value) && value >= 0 && value <= MAX_TRAININGS) : typeof value === 'boolean';

/** Validates a marks object: only the known marks (trained: a number of trainings, the others true or false). Returns the marks that are set. */
export function validMarks(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.entries(input).some(([key, value]) => !MARKS.includes(key) || !validMark(key, value))) {
    throw new PlannerError('Choose trained, alcohol or sick.', 'Wähle Training, Alkohol oder krank.');
  }
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, key === 'trained' && value === true ? 1 : value]).filter(([, value]) => value));
}

export const pastDate = (date, today) => {
  const day = field.date(date === undefined || date === '' ? today : date, ['The date', 'Das Datum'], true);
  if (day > today) throw new PlannerError('The date cannot be in the future.', 'Das Datum darf nicht in der Zukunft liegen.');
  return day;
};

export const writeMarks = (fitness, day, marks) => {
  fitness.days = writeLog(fitness.days, day, Object.keys(marks).length ? marks : null, WEIGHT_LIMIT);
};

/** The steps of a day: a whole number from 0 (removes the entry) to MAX_STEPS. */
export function stepsValue(value) {
  const steps = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(steps) || steps < 0 || steps > MAX_STEPS) {
    throw new PlannerError('Enter the steps as a whole number up to ' + MAX_STEPS + '.', 'Gib die Schritte als ganze Zahl bis ' + MAX_STEPS + ' ein.');
  }
  return steps;
}
