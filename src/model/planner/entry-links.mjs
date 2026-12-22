/** What an entry follows: a routine, Fitness or the steps; the limit of entries, the day an entry ends and how progress is passed on to linked goals. */
import * as field from '../shared/fields.mjs';
import { DAY_WINDOWS } from './day-window.mjs';
import { MAX_ENTRIES_PER_KIND } from './entries.mjs';
import { PlannerError } from '../shared/errors.mjs';
import { validatedSource } from '../fitness/validation.mjs';
import { openWeightGoal, setGoalProgress } from './goals.mjs';
import { writeLog } from './history.mjs';
import { recountMilestones, updateRoutineCompletion } from './routines/completion.mjs';
import { recordRoutineLog } from './routines/history.mjs';
import { routineSchedule } from './routines/schedule.mjs';

export function checkLimit(entries) {
  if (entries.length >= MAX_ENTRIES_PER_KIND) {
    throw new PlannerError('Each entry type is limited to ' + MAX_ENTRIES_PER_KIND + ' entries.',
      'Pro Eintragstyp sind bis zu ' + MAX_ENTRIES_PER_KIND + ' Einträge möglich.');
  }
}

/** Validates the routine a goal takes its progress from (`linkedRoutineId`, '' for none). */
export function linkRoutine(state, goal, input, entry) {
  const id = Object.hasOwn(input, 'linkedRoutineId') ? input.linkedRoutineId : (entry?.linkedRoutineId ?? '');
  if (id === '' || id === null) return;
  const routine = state.routines.find((candidate) => candidate.id === id);
  if (!routine?.measurement) {
    throw new PlannerError('Choose a routine that tracks an amount.', 'Wähle eine Routine, die eine Menge erfasst.');
  }
  if (goal.direction === 'decrease') {
    throw new PlannerError('Only goals that increase a value can take progress from a routine.',
      'Nur Ziele, die einen Wert steigern, können Fortschritt aus einer Routine übernehmen.');
  }
  goal.linkedRoutineId = id;
}

/** Validates the fitness value a goal takes its progress from (`fitnessSource`, null for none). */
export function linkFitness(state, goal, input, entry) {
  const source = validatedSource(state, Object.hasOwn(input, 'fitnessSource') ? input.fitnessSource : entry?.fitnessSource);
  if (!source) return;
  if (goal.linkedRoutineId) {
    throw new PlannerError('A goal follows either a routine or a fitness value.', 'Ein Ziel folgt entweder einer Routine oder einem Fitness-Wert.');
  }
  // A second open goal on the body weight would contradict the first; goals that already exist are left alone.
  if (source.type === 'bodyweight' && entry?.fitnessSource?.type !== 'bodyweight' && openWeightGoal(state.goals, entry?.id)) {
    throw new PlannerError('There is already an open weight goal. Edit or finish it first.', 'Es gibt schon ein offenes Körpergewichtsziel. Bearbeite oder beende es zuerst.');
  }
  goal.fitnessSource = source;
}

/** Only one routine follows the steps; it takes its daily amount from them (and gives it back). */
export function linkSteps(state, routine, input, entry) {
  const wanted = Object.hasOwn(input, 'fitnessSource') ? input.fitnessSource : entry?.fitnessSource;
  if (wanted === null || wanted === undefined || wanted === '') return;
  if (wanted.type !== 'steps') throw new PlannerError('Choose where the amount comes from.', 'Wähle, woher die Menge kommt.');
  if (!routine.measurement) throw new PlannerError('A routine that follows the steps needs an amount to track.', 'Eine Routine, die den Schritten folgt, muss eine Menge erfassen.');
  if (state.routines.some((other) => other.id !== entry?.id && other.fitnessSource?.type === 'steps')) {
    throw new PlannerError('Another routine already follows the steps.', 'Eine andere Routine folgt schon den Schritten.');
  }
  routine.fitnessSource = { type: 'steps' };
}

/** Takes the steps logged for `date` into the routine that follows them (the amount of its current occurrence, or its history). */
export function syncStepRoutine(state, date, today) {
  const steps = state.fitness?.steps?.[date] ?? 0;
  for (const routine of state.routines) {
    if (routine.fitnessSource?.type !== 'steps' || !routine.measurement) continue;
    const schedule = routineSchedule(routine, today);
    const amount = steps * field.QUANTITY_SCALE;
    if (schedule.current === date) {
      const delta = amount - schedule.amount;
      routine.measurement.occurrence = date;
      routine.measurement.amount = amount;
      updateRoutineCompletion(routine, schedule, today);
      recordRoutineLog(routine, today);
      feedLinkedGoals(state, routine, delta, today);
    } else if (date < today && date >= routine.start) {
      const before = routine.log?.[date] ?? 0;
      routine.log = writeLog(routine.log, date, amount || null);
      routine.logSince ??= date;
      feedLinkedGoals(state, routine, amount - before, today);
    }
    // The milestone streak follows the steps of every day, also of days logged later.
    recountMilestones(routine, (day) => state.fitness?.steps?.[day] ?? 0, today);
  }
}

/** Adds a change of a routine's recorded amount (in thousandths) to every goal linked to it. */
export function feedLinkedGoals(state, routine, delta, today) {
  if (!delta) return;
  for (const goal of state.goals) {
    if (goal.linkedRoutineId !== routine.id) continue;
    const progress = Math.max(0, Math.round(goal.progress * field.QUANTITY_SCALE) + delta) / field.QUANTITY_SCALE;
    setGoalProgress(goal, Math.min(progress, field.MAX_QUANTITY / field.QUANTITY_SCALE), today);
  }
}

/** Days before the due date from which this task or routine is "due soon"; without them the general setting applies. */
export function setSoonDays(next, input, entry) {
  const value = Object.hasOwn(input, 'soonDays') ? input.soonDays : entry?.soonDays;
  if (value === undefined || value === null || value === '') return;
  next.soonDays = field.integer(Number(value), 0, 365, ['The days for “due soon”', 'Die Tage für „Bald fällig“']);
}

/** The day of a task or routine (see day-window.mjs); the planner day needs no field. */
export function setDayWindow(next, input, entry) {
  const value = Object.hasOwn(input, 'dayWindow') ? input.dayWindow : Object.hasOwn(input, 'dayEnd') ? ({ midnight: 'calendar', '': '', null: '' }[input.dayEnd] ?? input.dayEnd) : entry?.dayWindow ?? (entry?.dayEnd === 'midnight' ? 'calendar' : '');
  if (value === undefined || value === null || value === '' || value === 'planner') return;
  if (!DAY_WINDOWS.includes(value)) throw new PlannerError('Choose when the day of this entry ends.', 'Wähle, wann der Tag dieses Eintrags endet.');
  next.dayWindow = value;
}
