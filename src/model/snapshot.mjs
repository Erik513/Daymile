import { maxMilestones, plannerService } from './planner.mjs';

const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T00:00:00Z'));
const time = (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const optional = (check) => (value) => value == null || value === '' || check(value);
const number = (value) => Number.isFinite(value) && value >= 0;
const id = (entry) => entry && typeof entry.id === 'string' && entry.id.length > 0;
const quantity = (value) => value == null || (number(value.amount) && number(value.target) && number(value.step) &&
  typeof value.unit === 'string' && optional(date)(value.occurrence));
const item = (entry) => id(entry) && typeof entry.title === 'string' &&
  ['start', 'date', 'end', 'completedOn', 'lastDone'].every((key) => optional(date)(entry[key])) &&
  ['startTime', 'dueTime'].every((key) => optional(time)(entry[key]));
const milestone = (value) => value && number(value.target) && Number.isInteger(value.days) &&
  value.days > 0 && value.days <= 365 && Number.isInteger(value.streak) && value.streak >= 0 && value.streak <= value.days &&
  optional(date)(value.lastQualifiedOn) && optional(date)(value.reachedOn);
const milestones = (value) => value === undefined ||
  (Array.isArray(value) && value.length <= maxMilestones && value.every(milestone));

export function validWorkspaceContent(content) {
  return content && optional(time)(content.dayStart) &&
    (content.categories === undefined || (Array.isArray(content.categories) &&
      content.categories.every((category) => id(category) && typeof category.name === 'string'))) &&
    Array.isArray(content.tasks) && content.tasks.every((entry) => item(entry) && quantity(entry.measurement)) &&
    Array.isArray(content.routines) && content.routines.every((entry) => item(entry) && date(entry.start) &&
      Number.isInteger(entry.every) && entry.every > 0 && ['days', 'weeks'].includes(entry.unit) &&
      (entry.weekdays == null || (Array.isArray(entry.weekdays) &&
        entry.weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7))) &&
      quantity(entry.measurement) && milestones(entry.milestones) && (!entry.milestones?.length || Boolean(entry.measurement))) &&
    Array.isArray(content.goals) && content.goals.every((entry) => item(entry) &&
      number(entry.target) && number(entry.progress) && optional(number)(entry.startValue) && optional(number)(entry.step) &&
      milestones(entry.milestones));
}

export async function contentFromSnapshot(snapshot) {
  if (!snapshot || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      !date(snapshot.today) || !validWorkspaceContent(snapshot)) {
    throw new Error('This file is not a Daymile workspace snapshot.');
  }
  const { dayStart, dueSoon, taskRetentionDays, categories } = snapshot;
  const content = {
    dayStart, dueSoon, taskRetentionDays, categories: categories ?? [],
    tasks: snapshot.tasks.map(({ status, ...task }) => task),
    routines: snapshot.routines.map(({ status, schedule, ...routine }) => routine),
    goals: snapshot.goals.map(({ status, ratio, activeMilestone, ...goal }) => goal)
  };
  await plannerService({ find: async () => ({ revision: 0, content }) }).read('owner');
  return content;
}
