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
import { duplicateEntry, ENTRY_KINDS, entryFields, MAX_ENTRIES_PER_KIND, updateChecklistCompletion, updateTaskCompletion } from './entries.mjs';
import { conflict, notFound, PlannerError } from './errors.mjs';
import { adoptExample } from './examples.mjs';
import * as field from './fields.mjs';
import { fitnessCommands, validatedSource } from './fitness.mjs';
import { openWeightGoal, setGoalProgress, undoGoalMilestone } from './goals.mjs';
import { adjustedAmount } from './measurement.mjs';
import { currentOccurrence, markRoutineDone, markRoutineOpen, pauseRoutine, postponeOccurrence, resumeRoutine, skipOccurrence,
  completeAllTimes, recordRoutineLog, toggleRoutineTime, undoRoutineMilestone, updateRoutineCompletion } from './routines.mjs';
import { saveSettings } from './settings.mjs';
import { templateCommands } from './templates.mjs';

const invalid = () => new PlannerError('Invalid change.', 'Ungültige Änderung.');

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
  ...templateCommands,
  clearExamples(state) {
    for (const collection of Object.values(ENTRY_KINDS)) {
      state[collection] = state[collection].filter((entry) => !entry.sample);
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
    throw new PlannerError('There is already an open weight goal. Edit or finish it first.', 'Es gibt schon ein offenes Gewichtsziel. Bearbeite oder beende es zuerst.');
  }
  goal.fitnessSource = source;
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
  if (entry) entries[entries.indexOf(entry)] = next;
  else entries.push(next);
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
    goal: (entry, command) => postponeDated(entry, command)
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
    task(entry, command, { today }) {
      const item = entry.checklist?.find(({ id }) => id === command.itemId);
      if (!item || typeof command.done !== 'boolean') {
        throw conflict('This checklist changed. Please try again.', 'Diese Checkliste wurde geändert. Bitte versuche es erneut.');
      }
      item.done = command.done;
      updateChecklistCompletion(entry, today);
    }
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
  setGoalProgress: {
    goal(entry, command, { today }) {
      setGoalProgress(entry, field.decimal(command.progress, ['The current value', 'Der aktuelle Stand'], 0), today);
    }
  }
};

/** Moves the deadline (and start) of a task or goal by `days`. */
function postponeDated(entry, { days }) {
  field.integer(days, 1, 365, ['The number of days', 'Die Anzahl der Tage']);
  if (!entry.date) throw new PlannerError('This entry has no due date.', 'Dieser Eintrag hat kein Fälligkeitsdatum.');
  entry.date = addDays(entry.date, days);
  if (entry.start) entry.start = addDays(entry.start, days);
}

/** Applies `command` to the workspace content `state`. Throws a `PlannerError` for invalid commands. */
export function applyChange(state, command, context) {
  if (!command || typeof command !== 'object') throw invalid();
  state.categories ??= [];
  if (Object.hasOwn(workspaceCommands, command.action)) return workspaceCommands[command.action](state, command, context);

  const collection = Object.hasOwn(ENTRY_KINDS, command.kind) && ENTRY_KINDS[command.kind];
  if (!collection) throw new PlannerError('Invalid entry type.', 'Ungültiger Eintragstyp.');
  const entries = state[collection];
  const entry = entries.find(({ id }) => id === command.id);
  if (!entry && (command.id || command.action !== 'save')) {
    throw notFound('This entry has already been removed.', 'Dieser Eintrag wurde bereits entfernt.');
  }
  if (command.action === 'save') return save(state, entries, entry, command, context);

  const handlers = Object.hasOwn(entryCommands, command.action) ? entryCommands[command.action] : null;
  const handler = handlers?.[command.kind] ?? handlers?.['*'];
  if (!handler) throw invalid();
  if (command.action === 'complete') {
    if (typeof command.done !== 'boolean' || !['task', 'routine'].includes(command.kind)) throw invalid();
    if (entry.measurement || entry.checklist?.length) {
      throw conflict('Use the progress controls for this entry.', 'Nutze für diesen Eintrag die Fortschrittsanzeige.');
    }
  }
  handler(entry, command, { ...context, state }, entries);
  if (command.action !== 'delete') adoptExample(entry);
  if (command.kind === 'routine' && ['complete', 'adjustRoutine', 'toggleTime'].includes(command.action)) {
    recordRoutineLog(entry, context.today);
  }
}
