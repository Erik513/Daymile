/**
 * Change commands sent by the UI. Each handler mutates the workspace content
 * in place; the planner service persists it afterwards.
 *
 * Workspace commands: { action, ...payload }
 * Entry commands:     { action, kind: 'task' | 'routine' | 'goal', id?, ...payload }
 */
import { isEntryOfKind } from '../data/workspace-schema.mjs';
import { addDays } from './calendar.mjs';
import { categoriesForEntry, categoryIdsOf, deleteCategory, saveCategory, setCategories } from './categories.mjs';
import { duplicateEntry, ENTRY_KINDS, entryFields, MAX_ENTRIES_PER_KIND, updateTaskCompletion } from './entries.mjs';
import { conflict, entryGone, invalid, PlannerError } from './errors.mjs';
import { adoptExample } from './examples.mjs';
import * as field from './fields.mjs';
import { feedStepGoals, fitnessCommands, validatedSource, writeSteps } from './fitness/fitness.mjs';
import { writeLog } from './history.mjs';
import { openWeightGoal, setGoalProgress, shiftGoalLevel, undoGoalMilestone } from './goals.mjs';
import { adjustedAmount } from './measurement.mjs';
import { noteCommands } from './notes.mjs';
import { currentOccurrence, routineSchedule } from './routines/schedule.mjs';
import { markRoutineDone, markRoutineOpen, completeAllTimes, recountMilestones, toggleRoutineStep, toggleRoutineTime, updateRoutineCompletion } from './routines/completion.mjs';
import { pauseRoutine, postponeOccurrence, resumeRoutine, skipOccurrence, shiftRoutineLevel, undoRoutineMilestone } from './routines/adjust.mjs';
import { recordRoutineLog, routineTargetOn } from './routines/history.mjs';
import { fitnessCalendar, saveSettings } from './settings.mjs';
import { DAY_WINDOWS, endCalendar, entryToday } from './day-window.mjs';
import { templateCommands } from './templates.mjs';


/** Puts a deleted entry back (undo). `entry` is the stored entry, `index` its old position. */
function restoreEntry(state, { kind, entry, index, linkedGoals = [] }) {
  const collection = Object.hasOwn(ENTRY_KINDS, kind) && ENTRY_KINDS[kind];
  if (!collection || !isEntryOfKind(kind, entry)) throw invalid();
  const entries = state[collection];
  if (entries.some(({ id }) => id === entry.id)) return;
  checkLimit(entries);
  const restored = structuredClone(entry);
  setCategories(restored, categoryIdsOf(restored).filter((categoryId) => state.categories.some(({ id }) => id === categoryId)));
  entries.splice(Math.min(Math.max(0, Number.isInteger(index) ? index : entries.length), entries.length), 0, restored);
  if (kind === 'routine' && restored.measurement && Array.isArray(linkedGoals)) {
    for (const goal of state.goals) {
      if (linkedGoals.includes(goal.id) && goal.direction !== 'decrease' && !goal.linkedRoutineId) goal.linkedRoutineId = restored.id;
    }
  }
}

const workspaceCommands = {
  restoreEntry: (state, command) => restoreEntry(state, command),
  saveSettings: (state, command, { now }) => saveSettings(state, command.settings, now),
  saveCategory: (state, command) => { saveCategory(state, command); },
  deleteCategory: (state, command) => deleteCategory(state, command),
  ...fitnessCommands,
  logSteps(state, command, context) {
    fitnessCommands.logSteps(state, command, context);
    syncStepRoutine(state, command.date || context.today, context.today);
  },
  saveDay(state, command, context) {
    fitnessCommands.saveDay(state, command, context);
    if (command.steps !== undefined) syncStepRoutine(state, command.date || context.today, context.today);
  },
  importWeights(state, command, context) {
    fitnessCommands.importWeights(state, command, context);
    for (const date of Object.keys(command.steps ?? {}).sort()) syncStepRoutine(state, date, context.today);
  },
  ...templateCommands,
  ...noteCommands,
  clearExamples(state) {
    for (const collection of Object.values(ENTRY_KINDS)) {
      state[collection] = (state[collection] ?? []).filter((entry) => !entry.sample);
    }
  }
};

function checkLimit(entries) {
  if (entries.length >= MAX_ENTRIES_PER_KIND) {
    throw new PlannerError('Each entry type is limited to ' + MAX_ENTRIES_PER_KIND + ' entries.',
      'Pro Eintragstyp sind bis zu ' + MAX_ENTRIES_PER_KIND + ' Einträge möglich.');
  }
}

/** Validates the routine a goal takes its progress from (`linkedRoutineId`, '' for none). */
function linkRoutine(state, goal, input, entry) {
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
function linkFitness(state, goal, input, entry) {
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
function linkSteps(state, routine, input, entry) {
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
function syncStepRoutine(state, date, today) {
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
function feedLinkedGoals(state, routine, delta, today) {
  if (!delta) return;
  for (const goal of state.goals) {
    if (goal.linkedRoutineId !== routine.id) continue;
    const progress = Math.max(0, Math.round(goal.progress * field.QUANTITY_SCALE) + delta) / field.QUANTITY_SCALE;
    setGoalProgress(goal, Math.min(progress, field.MAX_QUANTITY / field.QUANTITY_SCALE), today);
  }
}

/** The day of a task or routine (see day-window.mjs); the planner day needs no field. */
function setDayWindow(next, input, entry) {
  const value = Object.hasOwn(input, 'dayWindow') ? input.dayWindow : Object.hasOwn(input, 'dayEnd') ? ({ midnight: 'calendar', '': '', null: '' }[input.dayEnd] ?? input.dayEnd) : entry?.dayWindow ?? (entry?.dayEnd === 'midnight' ? 'calendar' : '');
  if (value === undefined || value === null || value === '' || value === 'planner') return;
  if (!DAY_WINDOWS.includes(value)) throw new PlannerError('Choose when the day of this entry ends.', 'Wähle, wann der Tag dieses Eintrags endet.');
  next.dayWindow = value;
}

function save(state, entries, entry, command, { today, calendar }) {
  if (!entry) checkLimit(entries);
  if (!command.fields || typeof command.fields !== 'object') {
    throw new PlannerError('The entry details are missing.', 'Die Angaben fehlen.');
  }
  const next = entryFields(command.kind, command.fields, entry, today, calendar);
  setCategories(next, categoriesForEntry(state.categories, command.fields, entry));
  if (command.kind === 'goal') {
    linkRoutine(state, next, command.fields, entry);
    linkFitness(state, next, command.fields, entry);
  }
  if (command.kind === 'routine') linkSteps(state, next, command.fields, entry);
  if (['task', 'routine'].includes(command.kind)) setDayWindow(next, command.fields, entry);
  if (entry) entries[entries.indexOf(entry)] = next;
  else entries.push(next);
  if (command.kind === 'goal' && next.fitnessSource?.type === 'steps') feedStepGoals(state, today);
  if (command.kind === 'routine' && next.fitnessSource) {
    // An amount already logged today is kept as the steps; otherwise the logged steps set the amount.
    const alreadyLogged = next.measurement.occurrence === today ? Math.round(next.measurement.amount / field.QUANTITY_SCALE) : 0;
    if (alreadyLogged && !state.fitness?.steps?.[today]) writeSteps(state, today, alreadyLogged, today);
    else syncStepRoutine(state, today, today);
  }
}

/** A date up to today (`withToday`) or before it; correcting the running occurrence is done with its own controls. */
function pastDate(value, today, withToday = false) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today || (!withToday && value === today)) {
    throw new PlannerError('Choose a past date.', 'Wähle ein Datum in der Vergangenheit.');
  }
  return value;
}

/** Commands on an existing entry, keyed by `action`, then by `kind` (or `*` for all kinds). */
const entryCommands = {
  delete: {
    '*'(entry, command, { state }, entries) {
      entries.splice(entries.indexOf(entry), 1);
      // Goals fed by a deleted routine keep their progress but stop following it.
      if (command.kind === 'routine') for (const goal of state.goals) if (goal.linkedRoutineId === entry.id) delete goal.linkedRoutineId;
    }
  },
  complete: {
    task(entry, command, { today }) {
      entry.completedOn = command.done ? (entry.completedOn ?? today) : null;
    },
    routine(entry, command, { today }) {
      const schedule = currentOccurrence(entry, today, command.occurrence,
        ['The due date changed. Please try again.', 'Die Fälligkeit hat sich geändert. Bitte versuche es erneut.']);
      if (entry.times?.length) completeAllTimes(entry, schedule, command.done, today);
      else if (command.done) markRoutineDone(entry, schedule, today);
      else markRoutineOpen(entry, schedule);
    }
  },
  adjustTask: {
    task(entry, command, { today }) {
      if (!entry.measurement) {
        throw conflict('This task changed. Open its progress again.', 'Diese Aufgabe wurde geändert. Öffne ihren Fortschritt erneut.');
      }
      entry.measurement.amount = adjustedAmount(entry.measurement.amount, command);
      updateTaskCompletion(entry, today);
    }
  },
  adjustRoutine: {
    routine(entry, command, { today, state }) {
      const changed = ['This routine changed. Open its progress again.', 'Diese Routine wurde geändert. Öffne ihren Fortschritt erneut.'];
      if (!entry.measurement) throw conflict(...changed);
      const schedule = currentOccurrence(entry, today, command.occurrence, changed);
      entry.measurement.occurrence = schedule.current;
      entry.measurement.amount = adjustedAmount(schedule.amount, command);
      updateRoutineCompletion(entry, schedule, today);
      feedLinkedGoals(state, entry, entry.measurement.amount - schedule.amount, today);
      // The routine that follows the steps hands the amount over to Fitness.
      if (entry.fitnessSource?.type === 'steps') writeSteps(state, schedule.current, Math.round(entry.measurement.amount / field.QUANTITY_SCALE), today);
    }
  },
  adjustGoal: {
    goal(entry, command, { today }) {
      const current = Math.round(entry.progress * field.QUANTITY_SCALE);
      const next = adjustedAmount(current, { direction: command.direction, amount: entry.step ?? 1 });
      setGoalProgress(entry, next / field.QUANTITY_SCALE, today);
    }
  },
  postpone: {
    routine: (entry, command, { today }) => postponeOccurrence(entry, command, today),
    task: (entry, command) => postponeDated(entry, command),
    goal: (entry, command) => postponeDated(entry, command),
    event: (entry, command) => postponeDated(entry, command)
  },
  skip: {
    routine: (entry, command, { today }) => skipOccurrence(entry, command, today)
  },
  pause: {
    routine: (entry, command, { today }) => pauseRoutine(entry, command, today)
  },
  resume: {
    routine: (entry, _command, { today }) => resumeRoutine(entry, today)
  },
  toggleTime: {
    routine: (entry, command, { today }) => toggleRoutineTime(entry, command, today)
  },
  toggleChecklistItem: {
    task(entry, command) {
      const item = entry.checklist?.find(({ id }) => id === command.itemId);
      if (!item || typeof command.done !== 'boolean') {
        throw conflict('These steps changed. Please try again.', 'Diese Zwischenschritte wurden geändert. Bitte versuche es erneut.');
      }
      item.done = command.done;
    },
    routine: (entry, command, { today }) => toggleRoutineStep(entry, command, today)
  },
  duplicate: {
    '*'(entry, command, _context, entries) {
      checkLimit(entries);
      entries.splice(entries.indexOf(entry) + 1, 0, duplicateEntry(command.kind, entry, command.title));
    }
  },
  reorder: {
    '*'(entry, command, _context, entries) {
      const target = entries.find(({ id }) => id === command.targetId);
      if (!target || target === entry || !['before', 'after'].includes(command.place)) throw invalid();
      entries.splice(entries.indexOf(entry), 1);
      entries.splice(entries.indexOf(target) + (command.place === 'after' ? 1 : 0), 0, entry);
    }
  },
  setNotes: {
    '*'(entry, command) {
      entry.notes = field.text(command.notes ?? '', 1000, ['The note', 'Die Notiz']);
    }
  },
  setImportant: {
    '*'(entry, command) {
      if (typeof command.important !== 'boolean') throw invalid();
      if (command.important) entry.important = true;
      else delete entry.important;
    }
  },
  undoMilestone: {
    goal: (entry) => undoGoalMilestone(entry),
    routine: (entry) => undoRoutineMilestone(entry)
  },
  /** One level up or down (`direction` 'up' / 'down'), switched by hand. */
  shiftLevel: {
    goal: (entry, command, { today }) => shiftGoalLevel(entry, command.direction, today),
    routine: (entry, command, { today }) => shiftRoutineLevel(entry, command.direction, today)
  },
  /** Corrects or adds what was done on a past date: a routine's amount or tick, a goal's value, when a task was done. */
  setPast: {
    task(entry, command, { today }) {
      const date = pastDate(command.date, today, true);
      entry.completedOn = date;
      if (entry.measurement) entry.measurement.amount = Math.max(entry.measurement.amount, entry.measurement.target);
    },
    routine(entry, command, { today, state }) {
      if (entry.fitnessSource) throw conflict('This routine follows the steps. Correct them in Fitness.', 'Diese Routine folgt den Schritten. Korrigiere sie in Fitness.');
      const date = pastDate(command.date, today);
      if (date < entry.start) throw invalid();
      const target = routineTargetOn(entry, date);
      const amount = entry.measurement ? field.quantity(command.value, ['The amount', 'Die Menge'], 0) : command.value ? target : 0;
      const before = entry.log?.[date] ?? (entry.lastDone === date ? target : 0);
      entry.log = writeLog(entry.log, date, amount || null);
      entry.logSince = entry.logSince && entry.logSince < date ? entry.logSince : date;
      if (!amount && entry.lastDone === date) entry.lastDone = Object.keys(entry.log).filter((day) => entry.log[day] >= routineTargetOn(entry, day)).sort().at(-1) ?? null;
      else if (amount >= target && (!entry.lastDone || entry.lastDone < date)) entry.lastDone = date;
      if (entry.measurement) {
        feedLinkedGoals(state, entry, amount - before, today);
        recountMilestones(entry, (day) => (entry.log[day] ?? 0) / field.QUANTITY_SCALE, today);
      }
    },
    goal(entry, command, { today }) {
      const date = pastDate(command.date, today, true);
      const value = field.decimal(command.value, ['The value', 'Der Wert'], 0);
      entry.log = writeLog(entry.log, date, value);
      // The latest entry is the current value.
      if (Object.keys(entry.log).sort().at(-1) === date) entry.progress = value;
    }
  },
  setGoalProgress: {
    goal(entry, command, { today }) {
      setGoalProgress(entry, field.decimal(command.progress, ['The current value', 'Der aktuelle Stand'], 0), today);
    }
  }
};

/** Moves the deadline (and start) of a task or goal, or the dates of an event, by `days` (negative: earlier). */
function postponeDated(entry, { days }) {
  field.integer(days, -3650, 3650, ['The number of days', 'Die Anzahl der Tage']);
  if (!days) throw new PlannerError('Choose another date.', 'Wähle ein anderes Datum.');
  if (!entry.date) throw new PlannerError('This entry has no due date.', 'Dieser Eintrag hat kein Fälligkeitsdatum.');
  entry.date = addDays(entry.date, days);
  if (entry.start) entry.start = addDays(entry.start, days);
  if (entry.endDate) entry.endDate = addDays(entry.endDate, days);
}

/** Applies `command` to the workspace content `state`. Throws a `PlannerError` for invalid commands. */
export function applyChange(state, command, context) {
  if (!command || typeof command !== 'object') throw invalid();
  state.categories ??= [];
  state.events ??= [];
  if (Object.hasOwn(workspaceCommands, command.action)) {
    // Fitness data has its own day (by default it ends at midnight).
    const own = Object.hasOwn(fitnessCommands, command.action) && context.now ? fitnessCalendar(state, context.calendar) : context.calendar;
    const workspaceContext = own === context.calendar ? context : { ...context, calendar: own, today: own.today(context.now) };
    return workspaceCommands[command.action](state, command, workspaceContext);
  }

  const collection = Object.hasOwn(ENTRY_KINDS, command.kind) && ENTRY_KINDS[command.kind];
  if (!collection) throw new PlannerError('Invalid entry type.', 'Ungültiger Eintragstyp.');
  const entries = state[collection];
  const entry = entries.find(({ id }) => id === command.id);
  if (!entry && (command.id || command.action !== 'save')) {
    throw entryGone();
  }
  if (command.action === 'save') return save(state, entries, entry, command, context);

  const handlers = Object.hasOwn(entryCommands, command.action) ? entryCommands[command.action] : null;
  const handler = handlers?.[command.kind] ?? handlers?.['*'];
  if (!handler) throw invalid();
  if (command.action === 'complete') {
    if (typeof command.done !== 'boolean' || !['task', 'routine'].includes(command.kind)) throw invalid();
    // Steps do not count: the task itself is ticked on its own.
    if (entry.measurement) {
      throw conflict('Use the progress controls for this entry.', 'Nutze für diesen Eintrag die Fortschrittsanzeige.');
    }
  }
  // Every task and routine has its own day (see day-window.mjs).
  const entryContext = !context.now || !['task', 'routine'].includes(command.kind) ? context :
    { ...context, calendar: endCalendar(context.calendar, entry), today: entryToday(context.calendar, entry, context.now, command.kind) };
  handler(entry, command, { ...entryContext, state }, entries);
  if (command.action !== 'delete') adoptExample(entry);
  if (command.kind === 'routine' && ['complete', 'adjustRoutine', 'toggleTime', 'shiftLevel'].includes(command.action)) {
    recordRoutineLog(entry, entryContext.today);
  }
}
