/** Validation of the fields shared by every entry and of task-specific fields. */
import { newId } from '../shared/ids.mjs';
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';
import { goalValues } from './goals.mjs';
import { measurementConfig } from './measurement.mjs';
import { routineFields } from './routines/editing.mjs';
import { validSteps } from './steps.mjs';
import { eventFields } from './events.mjs';

export const ENTRY_KINDS = Object.freeze({ task: 'tasks', routine: 'routines', goal: 'goals', event: 'events' });
/** Generous for daily use and still far below the browser storage limit (about 5 MB). */
export const MAX_ENTRIES_PER_KIND = 1000;

/** Validates an optional start and a due date/time window. */
function dateWindow(input, entry, calendar, dateLabel) {
  const date = field.date(input.date, dateLabel);
  const start = field.date(field.entered(input, entry, 'start'), ['The start date', 'Das Startdatum']);
  // A task that waits for its day or its first day may have a time from which it can be done.
  const startTime = start || input.onDay ? field.time(field.entered(input, entry, 'startTime'), ['The start time', 'Die Startzeit']) : '';
  const dueTime = date ? field.time(field.entered(input, entry, 'dueTime'), ['The due time', 'Die Fälligkeitszeit']) : '';
  if (start && date && (start > date ||
      calendar.inPlannerDay(start, startTime || calendar.dayStart) >= calendar.deadline(date, dueTime))) {
    throw new PlannerError('The deadline must be after the start.', 'Die Fälligkeit muss nach dem Start liegen.');
  }
  if (input.onDay && !start && startTime && dueTime && startTime >= dueTime) {
    throw new PlannerError('The “until” time must be after the “from” time.', 'Die Uhrzeit „bis“ muss nach „von“ liegen.');
  }
  return { date, start, startTime, dueTime };
}

const freshMilestones = (milestones) => milestones?.map(({ target, days }) => ({ target, days, streak: 0, lastQualifiedOn: null, reachedOn: null }));

/** A copy of `entry` with the same settings but no recorded progress. */
export function duplicateEntry(kind, entry, title) {
  const copy = structuredClone(entry);
  copy.id = newId();
  copy.title = field.text(title ?? entry.title, 110, ['The title', 'Der Titel'], true);
  delete copy.sample;
  delete copy.sampleCopy;
  if (kind === 'event') { delete copy.skips; delete copy.moves; }
  if (copy.milestones) copy.milestones = freshMilestones(copy.milestones);
  if (kind === 'task') {
    copy.completedOn = null;
    if (copy.measurement) copy.measurement.amount = 0;
    if (copy.checklist) copy.checklist = copy.checklist.map((item) => ({ ...item, id: newId(), done: false }));
  } else if (kind === 'routine') {
    copy.lastDone = null;
    copy.completedOn = null;
    for (const key of ['anchor', 'previousDone', 'extension', 'moves', 'skips', 'log', 'checklistDone']) delete copy[key];
    delete copy.logSince;
    if (copy.measurement) Object.assign(copy.measurement, { amount: 0, occurrence: null });
  } else if (kind === 'goal') {
    copy.progress = copy.direction === 'decrease' ? (copy.startValue ?? copy.progress) : 0;
    delete copy.log;
  }
  return copy;
}

/** A task's steps keep their ticked state while they keep their id. */
function checklistItems(input, entry) {
  const previous = new Map((entry?.checklist ?? []).map((item) => [item.id, item]));
  return validSteps(input, entry).map(({ id, title, done }) => ({ id, title, done: done ?? Boolean(previous.get(id)?.done) }));
}

export function updateTaskCompletion(task, today) {
  task.completedOn = task.measurement.amount >= task.measurement.target ? (task.completedOn ?? today) : null;
}

function taskFields(common, input, entry, today, calendar) {
  // "Only on this day" (a call that works on Mondays), or from a first day `start` to the date, instead of "by this
  // day": nothing to do or to warn of before.
  const onDay = Object.hasOwn(input, 'onDay') ? input.onDay : Boolean(entry?.onDay);
  if (typeof onDay !== 'boolean') throw new PlannerError('Choose whether the task is only for that day.', 'Wähle, ob die Aufgabe nur an dem Tag dran ist.');
  const only = onDay && Boolean(input.date);
  const task = {
    ...common,
    // A range of one day is that one day.
    ...dateWindow(only ? { ...input, onDay: true, ...(input.start === input.date ? { start: '' } : {}) } : { ...input, onDay: false }, entry, calendar, ['The due date', 'Das Fälligkeitsdatum']),
    completedOn: entry?.completedOn ?? null
  };
  if (only) task.onDay = true;
  const previous = entry?.measurement;
  const config = measurementConfig(input, previous);
  const checklist = checklistItems(input, entry);
  if (config && checklist.length) {
    throw new PlannerError('Use either an amount or steps.', 'Nutze entweder eine Menge oder Zwischenschritte.');
  }
  if (config) {
    task.measurement = { ...config, amount: previous?.amount ?? (task.completedOn ? config.target : 0) };
    updateTaskCompletion(task, today);
  }
  if (checklist.length) task.checklist = checklist;
  return task;
}

function goalFields(common, input, entry, today, calendar) {
  return {
    ...common,
    ...dateWindow(input, entry, calendar, ['The target date', 'Das Zieldatum']),
    ...goalValues(input, entry, today)
  };
}

const builders = { task: taskFields, routine: routineFields, goal: goalFields, event: eventFields };

/** Validates `input` for an entry of `kind` and returns the entry to store (without category). */
export function entryFields(kind, input, entry, today, calendar) {
  const common = {
    id: entry?.id ?? newId(),
    title: field.text(input.title, 110, ['The title', 'Der Titel'], true),
    notes: field.text(input.notes ?? '', 1000, ['The note', 'Die Notiz'])
  };
  const important = Object.hasOwn(input, 'important') ? input.important : Boolean(entry?.important);
  if (typeof important !== 'boolean') throw new PlannerError('Choose whether the entry is important.', 'Wähle, ob der Eintrag wichtig ist.');
  const result = builders[kind](common, input, entry, today, calendar);
  if (important) result.important = true;
  return result;
}
