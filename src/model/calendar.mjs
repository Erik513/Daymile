/**
 * Calendar arithmetic for planner days.
 *
 * Dates are ISO strings (`YYYY-MM-DD`) and times are `HH:MM` wall-clock values
 * in the workspace time zone. A planner day starts at `dayStart` instead of
 * midnight, so late-night completions can still count toward the previous day.
 */

export const DAY_MS = 86_400_000;
export const DEFAULT_TIME_ZONE = 'Europe/Berlin';
export const DEFAULT_DAY_START = '00:00';

export const dayNumber = (date) => Math.floor(Date.parse(date + 'T00:00:00Z') / DAY_MS);
export const addDays = (date, days) => new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
/** ISO weekday: 1 = Monday … 7 = Sunday. */
export const isoWeekday = (date) => (((dayNumber(date) + 3) % 7) + 7) % 7 + 1;

/** Returns the selected weekday closest to `date`, searching forward (1) or backward (-1). */
export function nearestWeekday(weekdays, date, direction = 1) {
  const weekday = isoWeekday(date);
  const offset = Math.min(...weekdays.map((day) => (7 + (day - weekday) * direction) % 7));
  return addDays(date, offset * direction);
}

const formatters = new Map();
function wallClockFormatter(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * A calendar bound to a time zone and planner-day start.
 * All returned instants are epoch milliseconds.
 */
export function plannerCalendar({ timeZone = DEFAULT_TIME_ZONE, dayStart = DEFAULT_DAY_START } = {}) {
  const formatter = wallClockFormatter(timeZone);

  function wallClock(instant) {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
    return { date: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour + ':' + parts.minute };
  }

  function wallMinute(instant) {
    const { date, time } = wallClock(new Date(instant));
    return Date.parse(date + 'T' + time + ':00Z');
  }

  /** The instant at which the wall clock shows `time` on `date`. */
  function instant(date, time) {
    const wall = Date.parse(date + 'T' + time + ':00Z');
    const before = wall - DAY_MS / 2;
    const after = wall + DAY_MS / 2;
    const beforeOffset = wallMinute(before) - before;
    const afterOffset = wallMinute(after) - after;
    let result = wall - beforeOffset;
    // A repeated wall time uses its first occurrence. A time inside a
    // clock-change gap moves forward by the size of the gap.
    if (beforeOffset !== afterOffset && wallMinute(result) !== wall) {
      const other = wall - afterOffset;
      if (wallMinute(other) === wall) result = other;
    }
    return result;
  }

  /** The instant of `time` within the planner day `date` (times before `dayStart` belong to the next calendar day). */
  function inPlannerDay(date, time) {
    return instant(time < dayStart ? addDays(date, 1) : date, time);
  }

  return {
    timeZone,
    dayStart,
    instant,
    inPlannerDay,
    /** The planner date containing `now`. */
    today(now) {
      const { date } = wallClock(now);
      if (dayStart === DEFAULT_DAY_START) return date;
      return now.getTime() < instant(date, dayStart) ? addDays(date, -1) : date;
    },
    /** Start of the planner day `date`. */
    dayBegins: (date) => instant(date, dayStart),
    /** End of planner day `date`, or `time` on that day if given. */
    deadline: (date, time) => time ? inPlannerDay(date, time) : instant(addDays(date, 1), dayStart)
  };
}
