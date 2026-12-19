/** The limits of Fitness (plans, days, exercises, weights, steps, trainings), its marks and how an exercise is measured. */

export const MAX_PLANS = 12;
export const MAX_DAYS = 14;
export const MAX_EXERCISES = 30;
export const MIN_BODY_WEIGHT = 10;
export const MAX_BODY_WEIGHT = 700;
/** Body weights are kept far longer than other histories (about thirteen years of daily entries). */
export const WEIGHT_LIMIT = 5000;

/** The marks a day can carry besides the weight: trained, drank alcohol, was sick. */
export const MARKS = Object.freeze(['trained', 'alcohol', 'sick']);

/** The most steps one day can hold. */
export const MAX_STEPS = 200000;

/** The most trainings that can be marked on one day. */
export const MAX_TRAININGS = 9;

/** The value an exercise is measured by: its weight, or reps/seconds for body-weight exercises. */
export const exerciseMetric = (exercise) => exercise.weight > 0 ? 'weight' : 'reps';
export const exerciseValue = (exercise) => exercise.weight > 0 ? exercise.weight : exercise.reps;

/** What a set counts, with its highest value: repetitions, a held or running time, or a distance. */
export const EXERCISE_UNITS = Object.freeze({ reps: 1000, seconds: 3600, minutes: 600, meters: 100000 });

export const allExercises = (plan) => plan.days.flatMap((day) => day.exercises);
