/**
 * Structural validation of stored workspace content.
 *
 * This only checks the shape that the model layer relies on when it reads a
 * document from storage or from a backup file. Business rules (such as the
 * order of milestone targets) are enforced by the model when saving changes.
 */

import { hasId, isDate } from './checks.mjs';

export const MAX_MILESTONES = 12;
export const CATEGORY_COLORS = Object.freeze(['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet']);

const isTime = (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const optional = (check) => (value) => value == null || value === '' || check(value);
const isAmount = (value) => Number.isFinite(value) && value >= 0;

export function isTimeZone(value) {
  if (typeof value !== 'string' || !value) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const isMeasurement = (value) => value == null || (isAmount(value.amount) && isAmount(value.target) &&
  isAmount(value.step) && typeof value.unit === 'string' && optional(isDate)(value.occurrence));

const isEntry = (entry) => hasId(entry) && typeof entry.title === 'string' &&
  ['start', 'date', 'end', 'completedOn', 'lastDone'].every((key) => optional(isDate)(entry[key])) &&
  ['startTime', 'dueTime'].every((key) => optional(isTime)(entry[key])) &&
  (entry.important === undefined || typeof entry.important === 'boolean') &&
  (entry.dayEnd === undefined || entry.dayEnd === 'midnight') &&
  (entry.dayWindow === undefined || ['planner', 'calendar', 'evening', 'night'].includes(entry.dayWindow)) &&
  (entry.categoryIds === undefined || (Array.isArray(entry.categoryIds) && entry.categoryIds.every((id) => typeof id === 'string')));

// `days` 0: a level that is only switched by hand (no streak).
const isMilestone = (value) => value && isAmount(value.target) && Number.isInteger(value.days) &&
  value.days >= 0 && value.days <= 365 && Number.isInteger(value.streak) && value.streak >= 0 &&
  value.streak <= value.days && optional(isDate)(value.lastQualifiedOn) && optional(isDate)(value.reachedOn);

const isMilestoneList = (value) => value === undefined ||
  (Array.isArray(value) && value.length <= MAX_MILESTONES && value.every(isMilestone));

const isCategory = (category) => hasId(category) && typeof category.name === 'string' &&
  (category.color === undefined || CATEGORY_COLORS.includes(category.color));

const isChecklist = (value) => value === undefined || (Array.isArray(value) && value.every((item) =>
  hasId(item) && typeof item.title === 'string' && typeof item.done === 'boolean'));

const isTask = (entry) => isEntry(entry) && (entry.onDay === undefined || typeof entry.onDay === 'boolean') && isMeasurement(entry.measurement) && isChecklist(entry.checklist);

const isDateList = (value) => value === undefined || (Array.isArray(value) && value.every(isDate));
const isRange = (key1, key2) => (value) => value && isDate(value[key1]) && isDate(value[key2]);
const isList = (check) => (value) => value === undefined || (Array.isArray(value) && value.every(check));
const isExtension = (value) => value === undefined ||
  (value && isDate(value.occurrence) && isDate(value.dueOn) && (value.shift === undefined || Number.isInteger(value.shift)));

const isRoutine = (entry) => isEntry(entry) && isDate(entry.start) &&
  Number.isInteger(entry.every) && entry.every > 0 && ['days', 'weeks', 'months', 'years'].includes(entry.unit) &&
  (entry.repeat === undefined || ['fixed', 'afterCompletion'].includes(entry.repeat)) &&
  isList(isRange('from', 'to'))(entry.pauses) && isList(isRange('from', 'to'))(entry.moves) &&
  isDateList(entry.skips) && isExtension(entry.extension) &&
  ['anchor', 'previousDone'].every((key) => optional(isDate)(entry[key])) &&
  (entry.due === undefined || ['end', 'start'].includes(entry.due)) &&
  (entry.times === undefined || (Array.isArray(entry.times) && entry.times.every(isTime))) &&
  isLog(entry.log) && optional(isDate)(entry.logSince) &&
  (entry.timesDone === undefined || (entry.timesDone && isDate(entry.timesDone.occurrence) &&
    Array.isArray(entry.timesDone.done) && entry.timesDone.done.every(isTime))) &&
  isList((step) => hasId(step) && typeof step.title === 'string')(entry.checklist) &&
  (entry.checklistDone === undefined || (entry.checklistDone && isDate(entry.checklistDone.occurrence) &&
    Array.isArray(entry.checklistDone.done) && entry.checklistDone.done.every((id) => typeof id === 'string'))) &&
  (entry.monthDays === undefined || (Array.isArray(entry.monthDays) &&
    entry.monthDays.every((day) => Number.isInteger(day) && (day === -1 || (day >= 1 && day <= 31))))) &&
  (entry.monthWeekday === undefined || (entry.monthWeekday && [1, 2, 3, 4, -1].includes(entry.monthWeekday.nth) &&
    Number.isInteger(entry.monthWeekday.weekday) && entry.monthWeekday.weekday >= 1 && entry.monthWeekday.weekday <= 7)) &&
  (entry.weekdays == null || (Array.isArray(entry.weekdays) &&
    entry.weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7))) &&
  isMeasurement(entry.measurement) && isMilestoneList(entry.milestones) &&
  (!entry.milestones?.length || Boolean(entry.measurement)) &&
  (entry.fitnessSource === undefined || (Boolean(entry.measurement) && entry.fitnessSource?.type === 'steps' && Object.keys(entry.fitnessSource).length === 1));

/** `{ 'YYYY-MM-DD': number }` history log. */
const isLog = (value) => value === undefined || (value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([date, amount]) => isDate(date) && isAmount(amount)));

const isFitnessSource = (value) => value === undefined || (value && (value.type === 'bodyweight' ||
  (value.type === 'steps' && ['total', 'best'].includes(value.metric)) ||
  (value.type === 'exercise' && typeof value.id === 'string' && ['weight', 'reps'].includes(value.metric))));

const isGoal = (entry) => isEntry(entry) && isAmount(entry.target) && isAmount(entry.progress) &&
  optional(isAmount)(entry.startValue) && optional(isAmount)(entry.step) && isMilestoneList(entry.milestones) &&
  (entry.linkedRoutineId === undefined || typeof entry.linkedRoutineId === 'string') && isLog(entry.log) &&
  isFitnessSource(entry.fitnessSource);

const isEvent = (entry) => isEntry(entry) && isDate(entry.date) && optional(isDate)(entry.endDate) &&
  ['startTime', 'endTime'].every((key) => optional(isTime)(entry[key])) &&
  (entry.location === undefined || typeof entry.location === 'string') &&
  (entry.recurrence === undefined || ['weekly', 'monthly', 'yearly'].includes(entry.recurrence)) &&
  (entry.weekdays === undefined || (Array.isArray(entry.weekdays) && entry.weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7))) &&
  (entry.monthlyBy === undefined || ['weekday', 'lastWeekday'].includes(entry.monthlyBy)) &&
  (entry.skips === undefined || (Array.isArray(entry.skips) && entry.skips.every(isDate))) &&
  (entry.moves === undefined || (Array.isArray(entry.moves) && entry.moves.every((move) => isDate(move?.from) && isDate(move.to)))) &&
  (entry.every === undefined || (Number.isInteger(entry.every) && entry.every >= 1 && entry.every <= 52)) && optional(isDate)(entry.until);

const isExercise = (value) => hasId(value) && typeof value.name === 'string' && Number.isInteger(value.sets) && value.sets > 0 &&
  Number.isInteger(value.reps) && value.reps > 0 && ['reps', 'seconds', 'minutes', 'meters'].includes(value.unit) && isAmount(value.weight) && isLog(value.log);

const isTrainingDay = (value) => hasId(value) && typeof value.name === 'string' && Array.isArray(value.exercises) && value.exercises.every(isExercise) &&
  (value.weekdays === undefined || (Array.isArray(value.weekdays) && value.weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)));

const isPlan = (value) => hasId(value) && typeof value.name === 'string' && Array.isArray(value.days) && value.days.every(isTrainingDay);

const isDayMarks = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([key, flag]) => key === 'trained' ? typeof flag === 'boolean' || (Number.isInteger(flag) && flag >= 0 && flag <= 9) :
    ['alcohol', 'sick'].includes(key) && typeof flag === 'boolean');

const isSteps = (value) => value === undefined || (value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([date, steps]) => isDate(date) && Number.isInteger(steps) && steps > 0 && steps <= 200000));

const isFitness = (value) => value === undefined || (value && typeof value === 'object' && isLog(value.weights) && isSteps(value.steps) &&
  (value.days === undefined || (value.days !== null && typeof value.days === 'object' && !Array.isArray(value.days) && Object.entries(value.days).every(([date, marks]) => isDate(date) && isDayMarks(marks)))) &&
  (value.sessions === undefined || (value.sessions !== null && typeof value.sessions === 'object' && !Array.isArray(value.sessions) && Object.entries(value.sessions).every(([date, ids]) =>
    isDate(date) && Array.isArray(ids) && ids.every((id) => typeof id === 'string')))) &&
  (value.plans === undefined || (Array.isArray(value.plans) && value.plans.every(isPlan))));

const isTemplate = (value) => hasId(value) && typeof value.name === 'string' && ['task', 'routine', 'goal'].includes(value.kind) &&
  isEntryOfKind(value.kind, value.entry);

export const NOTE_COLORS = Object.freeze(['red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet']);

export const NOTE_LINK_KINDS = Object.freeze({ task: 'tasks', routine: 'routines', goal: 'goals', event: 'events' });
const isNoteLink = (value) => Boolean(value) && Object.hasOwn(NOTE_LINK_KINDS, value.kind) && hasId(value);

const isNote = (value) => hasId(value) && typeof value.title === 'string' && typeof value.text === 'string' &&
  Array.isArray(value.items) && value.items.every((item) => hasId(item) && typeof item.title === 'string' && typeof item.done === 'boolean') &&
  (value.folderId === undefined || typeof value.folderId === 'string') && (value.pinned === undefined || value.pinned === true) && (value.archived === undefined || value.archived === true) && (value.template === undefined || value.template === true) &&
  (value.color === undefined || NOTE_COLORS.includes(value.color)) && (value.link === undefined || isNoteLink(value.link)) && (value.remindOn === undefined || isDate(value.remindOn)) && (value.remindAt === undefined || isTime(value.remindAt)) &&
  (value.createdAt === undefined || typeof value.createdAt === 'string') && typeof value.changedAt === 'string';

const isNoteFolder = (value) => hasId(value) && typeof value.name === 'string';

/** Validates a single stored entry of `kind` ('task', 'routine', 'goal' or 'event'). */
export function isEntryOfKind(kind, entry) {
  return ({ task: isTask, routine: isRoutine, goal: isGoal, event: isEvent })[kind]?.(entry) ?? false;
}

export function isWorkspaceContent(content) {
  return Boolean(content) && typeof content === 'object' &&
    optional(isTime)(content.dayStart) &&
    (content.timeZone === undefined || isTimeZone(content.timeZone)) &&
    (content.categories === undefined || (Array.isArray(content.categories) && content.categories.every(isCategory))) &&
    Array.isArray(content.tasks) && content.tasks.every(isTask) &&
    Array.isArray(content.routines) && content.routines.every(isRoutine) &&
    Array.isArray(content.goals) && content.goals.every(isGoal) &&
    (content.events === undefined || (Array.isArray(content.events) && content.events.every(isEvent))) &&
    isFitness(content.fitness) &&
    (content.notes === undefined || (Array.isArray(content.notes) && content.notes.every(isNote))) &&
    (content.noteFolders === undefined || (Array.isArray(content.noteFolders) && content.noteFolders.every(isNoteFolder))) &&
    (content.templates === undefined || (Array.isArray(content.templates) && content.templates.every(isTemplate)));
}

export { isDate, isTime };
