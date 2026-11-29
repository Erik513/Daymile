/** Validation of the fields shared by every entry and of task-specific fields. */
import { newId } from './ids.mjs';
import { PlannerError } from './errors.mjs';
import * as field from './fields.mjs';
import { goalValues } from './goals.mjs';
import { measurementConfig } from './measurement.mjs';
import { routineFields } from './routines.mjs';

export const ENTRY_KINDS = Object.freeze({ task: 'tasks', routine: 'routines', goal: 'goals' });
export const MAX_ENTRIES_PER_KIND = 100;

/** Validates an optional start and a due date/time window. */
function dateWindow(input, entry, calendar, dateLabel) {
  const date = field.date(input.date, dateLabel);
  const start = field.date(field.entered(input, entry, 'start'), ['The start date', 'Das Startdatum']);
  const startTime = start ? field.time(field.entered(input, entry, 'startTime'), ['The start time', 'Die Startzeit']) : '';
  const dueTime = date ? field.time(field.entered(input, entry, 'dueTime'), ['The due time', 'Die Fälligkeitszeit']) : '';
  if (start && date && (start > date ||
      calendar.inPlannerDay(start, startTime || calendar.dayStart) >= calendar.deadline(date, dueTime))) {
    throw new PlannerError('The deadline must be after the start.', 'Die Fälligkeit muss nach dem Start liegen.');
  }
  return { date, start, startTime, dueTime };
}

export function updateTaskCompletion(task, today) {
  task.completedOn = task.measurement.amount >= task.measurement.target ? (task.completedOn ?? today) : null;
}

function taskFields(common, input, entry, today, calendar) {
  const task = {
    ...common,
    ...dateWindow(input, entry, calendar, ['The due date', 'Das Fälligkeitsdatum']),
    completedOn: entry?.completedOn ?? null
  };
  const previous = entry?.measurement;
  const config = measurementConfig(input, previous);
  if (config) {
    task.measurement = { ...config, amount: previous?.amount ?? (task.completedOn ? config.target : 0) };
    updateTaskCompletion(task, today);
  }
  return task;
}

function goalFields(common, input, entry, today, calendar) {
  return {
    ...common,
    ...dateWindow(input, entry, calendar, ['The target date', 'Das Zieldatum']),
    ...goalValues(input, entry, today)
  };
}

const builders = { task: taskFields, routine: routineFields, goal: goalFields };

/** Validates `input` for an entry of `kind` and returns the entry to store (without category). */
export function entryFields(kind, input, entry, today, calendar) {
  const common = {
    id: entry?.id ?? newId(),
    title: field.text(input.title, 110, ['The title', 'Der Titel'], true),
    notes: field.text(input.notes ?? '', 1000, ['The note', 'Die Notiz'])
  };
  return builders[kind](common, input, entry, today, calendar);
}
