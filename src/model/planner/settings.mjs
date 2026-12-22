/** Workspace settings that apply on every device. */
import { isTimeZone } from '../../data/workspace-schema.mjs';
import { addDays, DEFAULT_DAY_START, DEFAULT_TIME_ZONE, plannerCalendar } from '../shared/calendar.mjs';
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';

const MAX_TASK_RETENTION_DAYS = 3650;

const DEFAULT_SETTINGS = Object.freeze({
  dayStart: DEFAULT_DAY_START,
  timeZone: DEFAULT_TIME_ZONE,
  /** How many days before its due date an entry turns "due soon" (0: only on the day itself). */
  dueSoonDays: 2,
  taskRetentionDays: 0,
  /** When the day of weight, steps and marks ends: at midnight (like a step counter) or with the planner day. */
  fitnessDayEnd: 'midnight'
});

/** Stored settings merged over the defaults. */
export function settingsOf(content) {
  const settings = {};
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) settings[key] = content[key] ?? fallback;
  return settings;
}

export const calendarOf = (content) => plannerCalendar(settingsOf(content));


const validators = {
  dayStart: (value) => field.time(value, ['The day start', 'Die Uhrzeit für den Tageswechsel'], true),
  fitnessDayEnd(value) {
    if (!['midnight', 'planner'].includes(value)) throw new PlannerError('Choose when the fitness day ends.', 'Wähle, wann der Fitness-Tag endet.');
    return value;
  },
  dueSoonDays: (value) => field.integer(value, 0, 30, ['The days for “due soon”', 'Die Tage für „Bald fällig“']),
  taskRetentionDays: (value) => field.integer(value, 0, MAX_TASK_RETENTION_DAYS,
    ['The retention period', 'Die Aufbewahrungsdauer']),
  timeZone(value) {
    if (!isTimeZone(value)) throw new PlannerError('Choose a valid time zone.', 'Wähle eine gültige Zeitzone.');
    return value;
  }
};

/**
 * Removes tasks completed `taskRetentionDays` or more planner days before `today`.
 * Returns whether anything was removed.
 */
export function removeExpiredTasks(state, today) {
  const days = state.taskRetentionDays;
  if (!Number.isInteger(days) || days < 1 || days > MAX_TASK_RETENTION_DAYS) return false;
  const cutoff = addDays(today, -days);
  const remaining = state.tasks.filter(({ completedOn }) => !completedOn || completedOn > cutoff);
  if (remaining.length === state.tasks.length) return false;
  state.tasks = remaining;
  return true;
}

/** Validates and applies a partial settings object. All fields are validated before any is applied. */
export function saveSettings(state, settings, now) {
  if (!settings || typeof settings !== 'object' || !Object.keys(settings).length) {
    throw new PlannerError('Choose a setting to save.', 'Wähle eine Einstellung zum Speichern.');
  }
  const validated = Object.entries(settings).map(([key, value]) => {
    if (!Object.hasOwn(validators, key)) throw new PlannerError('Unknown setting.', 'Unbekannte Einstellung.');
    return [key, validators[key](value)];
  });
  for (const [key, value] of validated) state[key] = value;
  // Day start and time zone change which planner day it is, so recompute.
  removeExpiredTasks(state, calendarOf(state).today(now));
}

/** The calendar of the fitness data (weight, steps, marks, trainings): its day ends at midnight unless set otherwise. */
export const fitnessCalendar = (content, calendar) => settingsOf(content).fitnessDayEnd === 'midnight' && calendar.dayStart !== '00:00' ?
  plannerCalendar({ timeZone: calendar.timeZone, dayStart: '00:00' }) : calendar;
