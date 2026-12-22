/**
 * Read models: the snapshot the UI renders, and the reverse conversion of a
 * downloaded snapshot (backup) into storable workspace content.
 */
import { isDate, isWorkspaceContent } from '../../data/workspace-schema.mjs';
import { activeGoalMilestone, goalRatio, goalReached, goalTarget } from './goals.mjs';
import { addDays } from '../shared/calendar.mjs';
import { categoryIdsOf } from './categories.mjs';
import { routineSchedule } from './routines/schedule.mjs';
import { fitnessOf } from '../fitness/fitness.mjs';
import { calendarOf, fitnessCalendar, settingsOf } from './settings.mjs';
import { endCalendar, entryToday } from './day-window.mjs';
import { eventOn, nextOccurrence } from './events.mjs';
import { plannerCalendar } from '../shared/calendar.mjs';

/**
 * Overdue once the deadline has passed; "due soon" from the start of the planner day `days` days before the
 * due date (`from`), open before that.
 */
function deadlineStatus(now, from, deadline, calendar) {
  if (now >= deadline) return 'overdue';
  return from && now >= calendar.dayBegins(from) ? 'dueSoon' : 'open';
}

function datedStatus(entry, done, now, calendar, days) {
  if (done) return 'done';
  if (!entry.date) return 'open';
  const deadline = calendar.deadline(entry.date, entry.dueTime);
  // A task for a day or a range only warns ahead with days of its own; in a range it is "due soon" once the first day has come.
  if (entry.onDay) {
    if (now >= deadline) return 'overdue';
    if (entry.start && now >= calendar.inPlannerDay(entry.start, entry.startTime || calendar.dayStart)) return 'dueSoon';
    return deadlineStatus(now, entry.soonDays === undefined ? null : addDays(entry.start || entry.date, -entry.soonDays), deadline, calendar);
  }
  return deadlineStatus(now, addDays(entry.date, -(entry.soonDays ?? days)), deadline, calendar);
}

function routineStatus(routine, schedule, now, calendar, days) {
  if (schedule.ended) return routineSchedule(routine, schedule.endedOn ?? routine.end).done ? 'done' : 'overdue';
  if (schedule.paused) return 'paused';
  if (schedule.done) return 'done';
  if (schedule.skipped) return 'skipped';
  if (!schedule.current) return 'open';
  const time = routine.dueTime === calendar.dayStart ? '' : routine.dueTime;
  // With the general setting only dates that span several days come up soon; days of its own count as they are.
  const from = addDays(schedule.dueOn, -(routine.soonDays ?? days));
  return deadlineStatus(now, routine.soonDays !== undefined || from > schedule.current ? from : null, calendar.deadline(schedule.dueOn, time), calendar);
}

const AGENDA_DAYS = 7;

/**
 * What is due on each of the next days, as entry ids per day: tasks and goals by
 * their date, routines by the occurrences their rule puts on that day (paused and
 * skipped dates left out), events on every day they take place.
 */
function agenda(content, today) {
  return Array.from({ length: AGENDA_DAYS }, (_, offset) => {
    const date = addDays(today, offset);
    const dueThatDay = (routine) => {
      const schedule = routineSchedule(routine, date);
      return Boolean(schedule.current) && !schedule.paused && !schedule.skipped && schedule.dueOn === date;
    };
    return {
      date,
      tasks: content.tasks.filter((task) => task.date === date).map(({ id }) => id),
      routines: content.routines.filter(dueThatDay).map(({ id }) => id),
      goals: content.goals.filter((goal) => goal.date === date).map(({ id }) => id),
      events: (content.events ?? []).filter((event) => eventOn(event, date)).map(({ id }) => id)
    };
  });
}

/** Builds the UI snapshot: stored content plus derived `today`, statuses, schedules and progress. */
export function buildSnapshot(workspace, now) {
  const { content } = workspace;
  const settings = settingsOf(content);
  const calendar = calendarOf(content);
  const today = calendar.today(now);
  const instant = now.getTime();
  return {
    revision: workspace.revision,
    today,
    /** The calendar date, for entries whose day ends at midnight (it differs from `today` between midnight and the end of the planner day). */
    midnightToday: plannerCalendar({ timeZone: calendar.timeZone, dayStart: '00:00' }).today(now),
    /** The day of the fitness data (weight, steps, marks): by default the calendar date. */
    fitnessToday: fitnessCalendar(content, calendar).today(now),
    ...settings,
    categories: content.categories ?? [],
    fitness: fitnessOf(content),
    notes: content.notes ?? [],
    noteFolders: content.noteFolders ?? [],
    tasks: content.tasks.map((task) => ({
      ...task, categoryIds: categoryIdsOf(task), today: entryToday(calendar, task, now, 'task'),
      status: datedStatus(task, task.completedOn, instant, endCalendar(calendar, task), settings.dueSoonDays)
    })),
    routines: content.routines.map((routine) => {
      // A routine whose day ends at midnight moves on to its next date at midnight, not at the end of the planner day.
      // Each routine has its own day (see day-window.mjs): its start says which date is today, its end when it is overdue.
      const own = entryToday(calendar, routine, now, 'routine');
      const schedule = routineSchedule(routine, own);
      return { ...routine, categoryIds: categoryIdsOf(routine), today: own, schedule, status: routineStatus(routine, schedule, instant, endCalendar(calendar, routine), settings.dueSoonDays) };
    }),
    goals: content.goals.map((goal) => {
      const reached = goalReached(goal);
      return {
        ...goal,
        categoryIds: categoryIdsOf(goal),
        activeMilestone: activeGoalMilestone(goal, today),
        // The target that applies now (a level, or the final target).
        currentTarget: goalTarget(goal),
        ratio: goalRatio(goal, reached),
        status: datedStatus(goal, reached, instant, calendar, settings.dueSoonDays)
      };
    }),
    /** Events with their current or next occurrence (`next`: { start, end }, null once over). */
    events: (content.events ?? []).map((event) => ({ ...event, categoryIds: categoryIdsOf(event), next: nextOccurrence(event, today) })),
    agenda: agenda(content, today)
  };
}

/** Stored form of the categories: `categoryIds` only when there are any. */
function withCategories(entry) {
  const { categoryId, categoryIds, ...rest } = entry;
  const ids = categoryIds ?? (categoryId ? [categoryId] : []);
  return ids.length ? { ...rest, categoryIds: ids } : rest;
}

/** Converts a downloaded snapshot back into workspace content. Throws if it is not a Daymile snapshot. */
export function contentFromSnapshot(snapshot) {
  if (!snapshot || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      !isDate(snapshot.today) || !isWorkspaceContent(snapshot)) {
    throw new Error('This file is not a Daymile workspace snapshot.');
  }
  const { dayStart, timeZone, dueSoonDays, taskRetentionDays, fitnessDayEnd, categories, fitness, notes, noteFolders } = snapshot;
  const content = {
    dayStart, timeZone, dueSoonDays, taskRetentionDays, fitnessDayEnd, categories: categories ?? [],
    ...(fitness ? { fitness } : {}),
    ...(notes?.length ? { notes } : {}),
    ...(noteFolders?.length ? { noteFolders } : {}),
    tasks: snapshot.tasks.map(({ status, today, ...task }) => withCategories(task)),
    routines: snapshot.routines.map(({ status, schedule, today, ...routine }) => withCategories(routine)),
    goals: snapshot.goals.map(({ status, ratio, activeMilestone, currentTarget, ...goal }) => withCategories(goal)),
    events: (snapshot.events ?? []).map(({ next, ...event }) => withCategories(event))
  };
  buildSnapshot({ revision: 0, content }, new Date()); // Throws on content the planner cannot read.
  return content;
}
