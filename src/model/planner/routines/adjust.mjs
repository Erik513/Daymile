/** Changes to a running routine: skip, postpone, pause, resume and switch levels. */
import * as field from '../../shared/fields.mjs';
import { addDays, daysBetween, isoWeekday } from '../../shared/calendar.mjs';
import { conflict, PlannerError } from '../../shared/errors.mjs';
import { shiftLevel, undoLastMilestone } from '../milestones.mjs';
import { updateRoutineCompletion } from './completion.mjs';
import { isDayBased, isPaused, isRelative, MAX_ADJUSTMENTS, nextWeekdayOccurrence, pauseAt, previousOccurrence, weekdayOccurrence } from './dates.mjs';
import { recent, validPauses } from './editing.mjs';
import { changed, routineSchedule } from './schedule.mjs';

/* ----- Skipping, postponing and pausing ----- */

/** The occurrence a quick action applies to: the active one, or else the next one. */
function targetOccurrence(routine, today, occurrence) {
  const schedule = routineSchedule(routine, today);
  if (schedule.current === occurrence) return { schedule, active: true };
  if (schedule.next === occurrence && !schedule.current) return { schedule, active: false };
  throw changed();
}

function limitAdjustments(list) {
  if (list.length > MAX_ADJUSTMENTS) {
    throw new PlannerError('This routine has too many changed dates.', 'Diese Routine hat zu viele geänderte Termine.');
  }
}

/** Marks an occurrence as skipped (or restores it). Not available for after-completion routines. */
export function skipOccurrence(routine, { occurrence, skip = true }, today) {
  if (isRelative(routine)) {
    throw new PlannerError('Routines that repeat after completion cannot skip a date. Postpone it instead.',
      'Routinen, die nach Erledigung neu starten, können nicht übersprungen werden. Verschiebe sie stattdessen.');
  }
  if (typeof skip !== 'boolean') throw changed();
  const { schedule } = targetOccurrence(routine, today, occurrence);
  if (skip && schedule.done) throw conflict('This date is already done.', 'Dieser Termin ist bereits erledigt.');
  const skips = (routine.skips ?? []).filter((date) => date !== occurrence && recent(date, today));
  if (skip) skips.push(occurrence);
  limitAdjustments(skips);
  if (skips.length) routine.skips = skips.sort();
  else delete routine.skips;
}

function shiftDate(date, days) {
  return date ? addDays(date, days) : date;
}

/** Moves recorded milestone progress along when the whole schedule shifts, so streaks continue. */
function shiftProgress(routine, fromDate, days) {
  for (const milestone of routine.milestones ?? []) {
    if (!milestone.reachedOn && milestone.lastQualifiedOn) milestone.lastQualifiedOn = shiftDate(milestone.lastQualifiedOn, days);
  }
  if (routine.measurement?.occurrence && routine.measurement.occurrence >= fromDate) {
    routine.measurement.occurrence = shiftDate(routine.measurement.occurrence, days);
  }
}

function moveWeekdayOccurrences(routine, occurrences, days, today) {
  const moves = (routine.moves ?? []).filter(({ from, to }) => recent(from, today) || recent(to, today));
  const leaving = new Set(occurrences);
  const targets = occurrences.map((date) => addDays(date, days));
  for (const target of targets) {
    const taken = !leaving.has(target) && weekdayOccurrence(routine, target);
    if (target < today || taken || isPaused(routine, target) || (routine.end && target > routine.end)) {
      throw new PlannerError('That day already has a date or is not available.', 'An diesem Tag gibt es schon einen Termin oder er ist nicht verfügbar.');
    }
  }
  const updated = moves.filter(({ to }) => !leaving.has(to));
  occurrences.forEach((date, index) => {
    const original = moves.find(({ to }) => to === date)?.from ?? date;
    if (original !== targets[index]) updated.push({ from: original, to: targets[index] });
  });
  limitAdjustments(updated);
  if (updated.length) routine.moves = updated.sort((a, b) => a.from.localeCompare(b.from));
  else delete routine.moves;
  routine.skips = routine.skips?.filter((date) => !leaving.has(date));
  if (!routine.skips?.length) delete routine.skips;
  if (routine.measurement?.occurrence && leaving.has(routine.measurement.occurrence)) {
    routine.measurement.occurrence = addDays(routine.measurement.occurrence, days);
  }
}

/** Upcoming weekday occurrences from `first` through the end of its week (Sunday). */
function occurrencesThisWeek(routine, first) {
  const sunday = addDays(first, 7 - isoWeekday(first));
  const result = [];
  for (let day = first; day && day <= sunday; day = nextWeekdayOccurrence(routine, day)) result.push(day);
  return result;
}

/**
 * Postpones an occurrence by `days`.
 *  - Weekdays: `scope` 'once' moves only this date, 'week' moves the rest of
 *    this week, 'following' shifts the weekday plan permanently.
 *  - Fixed rhythm: shifts the whole rhythm.
 *  - After completion: extends the current deadline.
 */
/**
 * Moves an occurrence by `days`. A negative number moves it earlier again: down to its original day (or today),
 * so a date moved too far can be taken back.
 */
export function postponeOccurrence(routine, { occurrence, days, scope = 'once' }, today) {
  field.integer(days, -365, 365, ['The number of days', 'Die Anzahl der Tage']);
  if (!days) throw new PlannerError('Choose another date.', 'Wähle ein anderes Datum.');
  const { schedule, active } = targetOccurrence(routine, today, occurrence);
  if (active && schedule.done) throw conflict('This date is already done.', 'Dieser Termin ist bereits erledigt.');
  const notBefore = (date, earliest) => {
    if (date < earliest) throw new PlannerError('A date can be moved back to its original day at the earliest, and not into the past.', 'Ein Termin lässt sich höchstens bis zu seinem ursprünglichen Tag vorziehen, nicht in die Vergangenheit.');
  };
  if (days < 0 && scope !== 'once') throw new PlannerError('Only a single date can be moved earlier.', 'Nur ein einzelner Termin lässt sich vorziehen.');

  if (isDayBased(routine)) {
    if (!routine.weekdays?.length && scope !== 'once') {
      throw new PlannerError('Monthly dates can only be moved one at a time.', 'Monatliche Termine lassen sich nur einzeln verschieben.');
    }
    if (scope === 'following') {
      routine.weekdays = [...new Set(routine.weekdays.map((day) => (day - 1 + days) % 7 + 1))].sort((a, b) => a - b);
      routine.start = addDays(occurrence, days);
      routine.moves = routine.moves?.filter(({ from, to }) => from < occurrence && to < occurrence);
      routine.skips = routine.skips?.filter((date) => date < occurrence);
      if (!routine.moves?.length) delete routine.moves;
      if (!routine.skips?.length) delete routine.skips;
      if (routine.end && routine.start > routine.end) routine.end = routine.start;
      shiftProgress(routine, occurrence, days);
      return;
    }
    if (scope !== 'once' && scope !== 'week') throw new PlannerError('Choose what to postpone.', 'Wähle, was verschoben werden soll.');
    const original = routine.moves?.find(({ to }) => to === occurrence)?.from ?? occurrence;
    if (scope === 'once' && Math.abs(daysBetween(original, addDays(occurrence, days))) > 6) {
      throw new PlannerError('A single date can be moved by up to 6 days.', 'Ein einzelner Termin kann um bis zu 6 Tage verschoben werden.');
    }
    const occurrences = scope === 'week' ? occurrencesThisWeek(routine, occurrence) : [occurrence];
    moveWeekdayOccurrences(routine, [...occurrences].reverse(), days, today);
    return;
  }

  if (isRelative(routine)) {
    if (!active) {
      notBefore(addDays(occurrence, days), today);
      routine.anchor = addDays(occurrence, days);
      return;
    }
    notBefore(addDays(schedule.dueOn, days), occurrence > today ? occurrence : today);
    routine.extension = { occurrence, dueOn: addDays(schedule.dueOn, days) };
    return;
  }

  // Fixed rhythm: this period ends `days` later and every following period moves along.
  if (!active) {
    notBefore(addDays(occurrence, days), today);
    routine.start = addDays(routine.start, days);
    return;
  }
  const shift = (routine.extension?.occurrence === occurrence ? routine.extension.shift : 0) + days;
  notBefore(shift, 0);
  // Moved back to its original day: the period is plain again.
  if (shift === 0) delete routine.extension;
  else routine.extension = { occurrence, dueOn: addDays(schedule.dueOn, days), shift };
  routine.start = addDays(routine.start, days);
  routine.skips = routine.skips?.map((date) => date > occurrence ? addDays(date, days) : date);
  if (routine.extension && routine.end && routine.end < routine.extension.dueOn) routine.end = routine.extension.dueOn;
  for (const milestone of routine.milestones ?? []) {
    if (!milestone.reachedOn && milestone.lastQualifiedOn && milestone.lastQualifiedOn < occurrence) {
      milestone.lastQualifiedOn = addDays(milestone.lastQualifiedOn, days);
    }
  }
}

/** Adds a pause from `from` to `to` (inclusive). */
export function pauseRoutine(routine, { from, to }, today) {
  const pauses = validPauses([...(routine.pauses ?? []), { from, to }], today);
  if (field.date(to, ['The pause end', 'Das Pausenende'], true) < today) {
    throw new PlannerError('The pause must end today or later.', 'Die Pause muss heute oder später enden.');
  }
  routine.pauses = pauses;
}

/** Ends the pause that covers today, or removes the next upcoming one. */
export function resumeRoutine(routine, today) {
  const pauses = routine.pauses ?? [];
  const current = pauseAt(routine, today) ?? pauses.find(({ from }) => from > today);
  if (!current) throw changed();
  const remaining = pauses.filter((pause) => pause !== current);
  if (current.from < today) remaining.push({ from: current.from, to: addDays(today, -1) });
  remaining.sort((a, b) => a.from.localeCompare(b.from));
  if (remaining.length) routine.pauses = remaining;
  else delete routine.pauses;
}

/** Takes back the last reached milestone of a measured routine (scheduled occurrences count). */
export function undoRoutineMilestone(routine) {
  undoLastMilestone(routine.milestones, (date) => previousOccurrence(routine, date));
}

/** Switches a measured routine to its next or previous level; the current occurrence already uses the new amount. */
export function shiftRoutineLevel(routine, direction, today) {
  const schedule = routineSchedule(routine, today);
  shiftLevel(routine.milestones, direction, addDays(schedule.current ?? today, -1), today);
  if (routine.measurement) updateRoutineCompletion(routine, routineSchedule(routine, today), today);
}
