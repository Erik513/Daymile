/**
 * The day of a task or routine. Every entry runs from a start to an end, each either at midnight or at the
 * planner day change (e.g. 4:00):
 *
 *   planner   4:00 – 4:00   the planner day (default)
 *   calendar  0:00 – 24:00  the calendar day
 *   evening   4:00 – 24:00  starts with the planner day, due by midnight (nothing is open from 0:00 to 4:00)
 *   night     0:00 – 4:00   starts at midnight, may still be done until 4:00 the next night
 *
 * The start decides which date is "today" for the entry, the end decides when it is overdue.
 */
import { plannerCalendar } from '../shared/calendar.mjs';
import { routineSchedule } from './routines/schedule.mjs';

export const DAY_WINDOWS = ['planner', 'calendar', 'evening', 'night'];

/** The window of an entry; older entries marked `dayEnd: 'midnight'` count as the calendar day. */
const dayWindowOf = (entry) => DAY_WINDOWS.includes(entry?.dayWindow) ? entry.dayWindow : entry?.dayEnd === 'midnight' ? 'calendar' : 'planner';

const midnight = (calendar) => calendar.dayStart === '00:00' ? calendar : plannerCalendar({ timeZone: calendar.timeZone, dayStart: '00:00' });

/** The calendar of the end: deadlines and "overdue". */
export const endCalendar = (calendar, entry) => ['calendar', 'evening'].includes(dayWindowOf(entry)) ? midnight(calendar) : calendar;

/** The calendar of the start: which date is "today" for the entry. */
const startCalendar = (calendar, entry) => ['calendar', 'night'].includes(dayWindowOf(entry)) ? midnight(calendar) : calendar;

/**
 * "Today" for an entry. In the night window a task or routine of the day before stays current until 4:00 unless
 * it is already done; once it is done (or 4:00 has passed) the new day's date takes over.
 */
export function entryToday(calendar, entry, now, kind) {
  const today = startCalendar(calendar, entry).today(now);
  if (kind === 'goal' || dayWindowOf(entry) !== 'night') return today;
  const before = calendar.today(now);
  if (before === today) return today;
  if (kind === 'task') return entry.date === before && !entry.completedOn ? before : today;
  const schedule = routineSchedule(entry, before);
  return schedule.current && !schedule.done && !schedule.skipped && !schedule.paused ? before : today;
}
