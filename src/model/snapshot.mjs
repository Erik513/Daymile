/**
 * Read models: the snapshot the UI renders, and the reverse conversion of a
 * downloaded snapshot (backup) into storable workspace content.
 */
import { isDate, isWorkspaceContent } from '../data/workspace-schema.mjs';
import { activeGoalMilestone, goalRatio, goalReached } from './goals.mjs';
import { routineSchedule } from './routines.mjs';
import { calendarOf, settingsOf } from './settings.mjs';

function windowStatus(now, start, end, dueSoon) {
  const remaining = end - now;
  if (remaining <= 0) return 'overdue';
  return remaining * 100 <= (end - start) * dueSoon ? 'dueSoon' : 'open';
}

function datedStatus(entry, done, now, calendar, dueSoon) {
  if (done) return 'done';
  if (!entry.date) return 'open';
  const start = calendar.inPlannerDay(entry.start || entry.date, entry.startTime || calendar.dayStart);
  return windowStatus(now, start, calendar.deadline(entry.date, entry.dueTime), dueSoon);
}

function routineStatus(routine, schedule, now, calendar, dueSoon) {
  if (schedule.ended) return routineSchedule(routine, schedule.endedOn ?? routine.end).done ? 'done' : 'overdue';
  if (schedule.paused) return 'paused';
  if (schedule.done) return 'done';
  if (schedule.skipped) return 'skipped';
  if (!schedule.current) return 'open';
  const time = routine.dueTime === calendar.dayStart ? '' : routine.dueTime;
  return windowStatus(now, calendar.dayBegins(schedule.current), calendar.deadline(schedule.dueOn, time), dueSoon);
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
    ...settings,
    categories: content.categories ?? [],
    tasks: content.tasks.map((task) => ({
      ...task, status: datedStatus(task, task.completedOn, instant, calendar, settings.dueSoon)
    })),
    routines: content.routines.map((routine) => {
      const schedule = routineSchedule(routine, today);
      return { ...routine, schedule, status: routineStatus(routine, schedule, instant, calendar, settings.dueSoon) };
    }),
    goals: content.goals.map((goal) => {
      const reached = goalReached(goal);
      return {
        ...goal,
        activeMilestone: activeGoalMilestone(goal, today),
        ratio: goalRatio(goal, reached),
        status: datedStatus(goal, reached, instant, calendar, settings.dueSoon)
      };
    })
  };
}

/** Converts a downloaded snapshot back into workspace content. Throws if it is not a Daymile snapshot. */
export function contentFromSnapshot(snapshot) {
  if (!snapshot || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      !isDate(snapshot.today) || !isWorkspaceContent(snapshot)) {
    throw new Error('This file is not a Daymile workspace snapshot.');
  }
  const { dayStart, timeZone, dueSoon, taskRetentionDays, categories } = snapshot;
  const content = {
    dayStart, timeZone, dueSoon, taskRetentionDays, categories: categories ?? [],
    tasks: snapshot.tasks.map(({ status, ...task }) => task),
    routines: snapshot.routines.map(({ status, schedule, ...routine }) => routine),
    goals: snapshot.goals.map(({ status, ratio, activeMilestone, ...goal }) => goal)
  };
  buildSnapshot({ revision: 0, content }, new Date()); // Throws on content the planner cannot read.
  return content;
}
