/**
 * Change commands sent by the UI. Each handler mutates the workspace content
 * in place; the planner service persists it afterwards.
 *
 * Workspace commands: { action, ...payload }
 * Entry commands:     { action, kind: 'task' | 'routine' | 'goal', id?, ...payload }
 */
import * as field from '../shared/fields.mjs';
import { isDate, isEntryOfKind } from '../../data/workspace-schema.mjs';
import { addDays } from '../shared/calendar.mjs';
import { categoriesForEntry, categoryIdsOf, deleteCategory, saveCategory, setCategories } from './categories.mjs';
import { endCalendar, entryToday } from './day-window.mjs';
import { duplicateEntry, ENTRY_KINDS, entryFields, updateTaskCompletion } from './entries.mjs';
import { checkLimit, feedLinkedGoals, linkFitness, linkRoutine, linkSteps, setDayWindow, setSoonDays, syncStepRoutine } from './entry-links.mjs';
import { conflict, entryGone, invalid, PlannerError } from '../shared/errors.mjs';
import { adoptExample } from './examples.mjs';
import { feedStepGoals, fitnessCommands, writeSteps } from '../fitness/fitness.mjs';
import { setGoalProgress, shiftGoalLevel, undoGoalMilestone } from './goals.mjs';
import { writeLog } from './history.mjs';
import { adjustedAmount } from './measurement.mjs';
import { noteCommands } from '../notes/notes.mjs';
import { pauseRoutine, postponeOccurrence, resumeRoutine, shiftRoutineLevel, skipOccurrence, undoRoutineMilestone } from './routines/adjust.mjs';
import { completeAllTimes, markRoutineDone, markRoutineOpen, recountMilestones, toggleRoutineStep, toggleRoutineTime, updateRoutineCompletion } from './routines/completion.mjs';
import { recordRoutineLog, routineTargetOn } from './routines/history.mjs';
import { currentOccurrence, routineSchedule } from './routines/schedule.mjs';
import { isRelative } from './routines/dates.mjs';
import { eventKey } from './calendar-file.mjs';
import { keepExceptions, monthRule, moveEventDate, skipEventDate } from './events.mjs';
import { fitnessCalendar, saveSettings } from './settings.mjs';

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
  ...noteCommands,
  importEvents(state, command, { today, calendar }) {
    if (!Array.isArray(command.events)) throw invalid();
    state.events ??= [];
    const known = new Set(state.events.map(eventKey));
    for (const input of command.events) {
      if (!input || typeof input !== 'object') throw invalid();
      const event = entryFields('event', input, undefined, today, calendar);
      if (known.has(eventKey(event))) continue;
      checkLimit(state.events);
      known.add(eventKey(event));
      if (event.recurrence) {
        const dates = (list) => Array.isArray(list) ? list : [];
        event.skips = dates(input.skips).filter((date) => isDate(date));
        event.moves = dates(input.moves).filter((move) => isDate(move?.from) && isDate(move.to));
        keepExceptions(event);
      }
      state.events.push(event);
    }
  },
  clearExamples(state) {
    for (const collection of Object.values(ENTRY_KINDS)) {
      state[collection] = (state[collection] ?? []).filter((entry) => !entry.sample);
    }
  }
};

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
  if (['task', 'routine'].includes(command.kind)) {
    setDayWindow(next, command.fields, entry);
    setSoonDays(next, command.fields, entry);
  }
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
      // `completedOn` brings back the day of a tick that was taken away by mistake.
      const before = /^\d{4}-\d{2}-\d{2}$/.test(command.completedOn) && command.completedOn <= today ? command.completedOn : today;
      entry.completedOn = command.done ? (entry.completedOn ?? before) : null;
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
    routine: (entry, command, { today }) => skipOccurrence(entry, command, today),
    event: (entry, command) => skipEventDate(entry, command)
  },
  moveOccurrence: {
    event: (entry, command) => moveEventDate(entry, command)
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
      // With the amount given, the task is done on that day only if it reaches the target.
      if (entry.measurement && command.value !== undefined) {
        entry.measurement.amount = field.quantity(command.value, ['The amount', 'Die Menge'], 0);
        entry.completedOn = entry.measurement.amount >= entry.measurement.target ? date : null;
        return;
      }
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
      // A routine counted from the last completion goes on from that day.
      if (isRelative(entry)) {
        entry.completedOn = entry.lastDone;
        if (entry.lastDone === date) {
          delete entry.anchor;
          delete entry.extension;
        }
      }
      // The day may still be the running date of the routine (a period that has not ended).
      if (routineSchedule(entry, today).current === date) {
        // A period done before its last day keeps the day it was done on.
        if (command.on && !isRelative(entry) && amount >= target) entry.completedOn = pastDate(command.on, today);
        if (entry.measurement) Object.assign(entry.measurement, { occurrence: date, amount });
        if (entry.times?.length) entry.timesDone = { occurrence: date, done: amount ? [...entry.times] : [] };
      }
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
  // A series moves as a whole, also its last day.
  if (entry.until) entry.until = addDays(entry.until, days);
  if (entry.weekdays) entry.weekdays = entry.weekdays.map((day) => ((day - 1 + days) % 7 + 7) % 7 + 1).sort((a, b) => a - b);
  if (entry.monthlyBy) entry.monthlyBy = monthRule(entry.date, entry.monthlyBy);
  if (entry.recurrence) keepExceptions(entry);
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
