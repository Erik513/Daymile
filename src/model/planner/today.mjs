/** The grouping of the page Today: what is due now, soon, later and done, by urgency. Pure; the UI passes in the holds. */
import { followsFitness } from '../fitness/fitness.mjs';

/** "Today" for an entry: the snapshot gives every task and routine its own day (see day-window.mjs). */
export const todayOf = (data, entry) => entry?.today ?? data.today;

/** Sorts important entries first. */
export const byImportance = (a, b) => Number(Boolean(b.important)) - Number(Boolean(a.important));

/**
 * Groups everything relevant for today by urgency:
 *  - now:   overdue, or due today (tasks dated today, routines due today)
 *  - soon:  "due soon" but not due today
 *  - later: everything else that is open, plus upcoming routines
 *  - done:  completed today
 *  - next:  between midnight and the planner day change, what already belongs to the new date (entries whose day
 *           starts at midnight, see day-window.mjs); kept apart and not counted for the planner day that still runs
 * `placed(kind, entry)` gives the entry as it counts for placing (the state before a held change; `entry` itself is shown).
 */
export function groupToday(data, placed = (kind, entry) => entry, { keepPlace = false } = {}) {
  const { today } = data;
  const items = [];
  for (const task of data.tasks) {
    const held = placed('task', task);
    // Taking the tick away puts the entry back among the open ones at once: held as done, it would be in neither list.
    const at = held.completedOn && !task.completedOn ? task : held;
    const own = todayOf(data, task);
    items.push({ kind: 'task', entry: task, at, done: Boolean(task.completedOn), doneToday: task.completedOn === own, placedDone: Boolean(at.completedOn),
      due: at.date || '9999-12-31', time: (at.onDay && !at.start && at.startTime) || at.dueTime || '99:99', dueToday: at.date === own, newDay: own > today });
  }
  for (const routine of data.routines) {
    if (followsFitness('routine', routine)) continue;
    const held = placed('routine', routine);
    const at = held.schedule.done && !routine.schedule.done ? routine : held;
    const { schedule } = at;
    if (!schedule.current || schedule.paused || schedule.skipped || schedule.ended) continue;
    const own = todayOf(data, routine);
    items.push({ kind: 'routine', entry: routine, at, done: routine.schedule.done, doneToday: routine.schedule.done && routine.schedule.completedOn === own,
      placedDone: schedule.done, due: schedule.dueOn ?? '9999-12-31', time: at.startTime || at.dueTime || '99:99', dueToday: Boolean(schedule.dueOn) && schedule.dueOn <= own, newDay: own > today });
  }
  const byDeadline = (a, b) => a.due.localeCompare(b.due) || a.time.localeCompare(b.time) || a.entry.title.localeCompare(b.entry.title);
  const isOverdue = (item) => item.at.status === 'overdue';
  // Due on the new date (and not overdue): belongs to the next day, not to the planner day that still runs.
  const isNext = (item) => item.newDay && item.dueToday && !isOverdue(item);
  const open = items.filter((item) => !item.placedDone);
  const next = open.filter(isNext).sort((a, b) => byImportance(a.entry, b.entry) || byDeadline(a, b));
  const now = open.filter((item) => !isNext(item) && (isOverdue(item) || item.dueToday))
    .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || byImportance(a.entry, b.entry) || byDeadline(a, b));
  const soon = open.filter((item) => !now.includes(item) && !next.includes(item) && item.at.status === 'dueSoon')
    .sort((a, b) => byImportance(a.entry, b.entry) || byDeadline(a, b));
  const later = open.filter((item) => !now.includes(item) && !next.includes(item) && !soon.includes(item)).sort(byDeadline);
  const upcoming = data.routines.filter((routine) => !followsFitness('routine', routine) && !routine.schedule.current && routine.schedule.next && !routine.schedule.paused)
    .sort((a, b) => a.schedule.next.localeCompare(b.schedule.next)).slice(0, 3);
  // Finished entries that are no longer held go below the open ones; the counts always use the real state.
  const done = items.filter((item) => item.doneToday && item.placedDone && !item.newDay);
  const nextDone = items.filter((item) => item.doneToday && item.placedDone && item.newDay);
  const remaining = now.filter((item) => !item.done);
  const overdue = remaining.filter(isOverdue).length;
  // Ticked entries stay where they are: the order then uses nothing that ticking changes (status and due date do).
  const inPlace = (list) => list.sort((a, b) => byImportance(a.entry, b.entry) || a.time.localeCompare(b.time) || a.entry.title.localeCompare(b.entry.title));
  const doneCount = items.filter((item) => item.doneToday && !item.newDay).length;
  const nextDate = items.find((item) => item.newDay)?.entry.today;
  const shown = keepPlace ? { now: inPlace(now.concat(done)), done: [], next: inPlace(next.concat(nextDone)), nextDone: [] } : { now, done, next, nextDone };
  return { ...shown, soon, later, upcoming, nextDate, remaining: remaining.length, nextOpen: next.length, doneCount, overdue, total: doneCount + remaining.length };
}
