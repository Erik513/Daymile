/**
 * Milestones are the levels below the final target of a goal or measured routine. The first one not reached
 * is the current target. A level with `days` > 0 is reached by itself after that many consecutive planner
 * days (goals) or scheduled occurrences (routines); one with `days` 0 only by hand (`shiftLevel`).
 */
import { addDays } from '../shared/calendar.mjs';
import { MAX_MILESTONES } from '../../data/workspace-schema.mjs';
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';

export { MAX_MILESTONES };

/**
 * Finds the milestone currently being worked on and its live streak.
 * `current` and `previous` are the current and preceding occurrence dates.
 * With `keepReachedToday`, a milestone reached in this occurrence stays active
 * until the occurrence ends, so the current target does not jump mid-day.
 */
export function activeMilestone(milestones, current, previous, keepReachedToday = false) {
  const index = milestones?.findIndex(({ reachedOn }) => !reachedOn || (keepReachedToday && reachedOn === current)) ?? -1;
  if (index < 0) return null;
  const { lastQualifiedOn, streak } = milestones[index];
  const recent = lastQualifiedOn === current || lastQualifiedOn === previous;
  return { index, streak: recent ? streak : 0 };
}

/** Records whether the occurrence `current` met the milestone threshold. Idempotent within one occurrence. */
export function recordMilestone(milestone, current, previous, streak, reached) {
  if (milestone.reachedOn || !milestone.days) return;
  if (!reached) {
    if (milestone.lastQualifiedOn === current) {
      milestone.streak--;
      milestone.lastQualifiedOn = milestone.streak ? previous : null;
    }
    return;
  }
  if (milestone.lastQualifiedOn === current) return;
  milestone.streak = streak + 1;
  milestone.lastQualifiedOn = current;
  if (milestone.streak === milestone.days) milestone.reachedOn = current;
}

/**
 * Levels as entered: `current` is the target that applies now, `input.levels` the other values (easier or harder, in any
 * order), `input.levelDays` after how many in a row a level moves on by itself (0: only by hand). Returns the hardest
 * value as the final target, the others as milestones from easy to hard, and the index of the current one.
 */
export function arrangeLevels(input, current, decreasing) {
  if (!Array.isArray(input.levels) || input.levels.length > MAX_MILESTONES) {
    throw new PlannerError('You can add up to ' + MAX_MILESTONES + ' levels.', 'Du kannst bis zu ' + MAX_MILESTONES + ' Stufen eintragen.');
  }
  const values = input.levels.map((value) => field.decimal(value, ['The value of a level', 'Der Wert einer Stufe'], 0));
  const days = field.integer(input.levelDays ?? 0, 0, 365, ['The number of days in a row', 'Die Anzahl der Tage in Folge']);
  const all = [...values, current];
  if (new Set(all).size !== all.length) {
    throw new PlannerError('Every level needs a value of its own.', 'Jede Stufe braucht einen eigenen Wert.');
  }
  all.sort((a, b) => decreasing ? b - a : a - b);
  return { final: all.at(-1), milestones: all.slice(0, -1).map((target) => ({ target, days })), current: all.indexOf(current) };
}

/** Makes the level at `index` the current one: the easier ones count as reached (from `before` on, if not already), the others as open. */
export function setCurrentLevel(milestones, index, before) {
  milestones.forEach((milestone, position) => {
    if (position < index && !milestone.reachedOn) Object.assign(milestone, { streak: milestone.days, lastQualifiedOn: null, reachedOn: before });
    if (position >= index && milestone.reachedOn) Object.assign(milestone, { streak: 0, lastQualifiedOn: null, reachedOn: null });
    delete milestone.undo;
  });
}

/** The value that applies now: the first level not reached yet, else the final target. */
export const currentLevelTarget = (milestones, final) => milestones?.find(({ reachedOn }) => !reachedOn)?.target ?? final;

/**
 * Validates milestone input against the final goal. Recorded progress is
 * kept for the unchanged leading milestones when `keepProgress` is set.
 */
export function configureMilestones(input, entry, goal, keepProgress) {
  const previous = entry?.milestones ?? [];
  const configured = Object.hasOwn(input, 'milestones') ? input.milestones : previous;
  if (!Array.isArray(configured) || configured.length > MAX_MILESTONES) {
    throw new PlannerError('You can add up to ' + MAX_MILESTONES + ' levels.',
      'Du kannst bis zu ' + MAX_MILESTONES + ' Stufen eintragen.');
  }
  const decreasing = goal.direction === 'decrease';
  let lastTarget = decreasing ? goal.startValue : 0;
  let preserve = keepProgress;
  return configured.map((item, index) => {
    const target = field.decimal(item?.target, ['The value of a level', 'Der Wert einer Stufe'], 0);
    const days = field.integer(item?.days ?? 1, 0, 365,
      ['The number of consecutive completions', 'Die Anzahl aufeinanderfolgender Erledigungen']);
    const outOfOrder = decreasing ? target >= lastTarget || target <= goal.target : target <= lastTarget || target >= goal.target;
    if (outOfOrder) {
      throw new PlannerError('Levels must lead to the final target in order.',
        'Die Stufen müssen der Reihe nach zum Zielwert führen.');
    }
    lastTarget = target;
    const existing = previous[index];
    preserve = preserve && existing?.target === target && existing.days === days;
    return preserve ? { ...existing } : { target, days, streak: 0, lastQualifiedOn: null, reachedOn: null };
  });
}

/**
 * Switches to the next level up (`direction` 'up') or back down ('down') by hand. Counting in a row starts again
 * on the new level, so levels that move on by themselves keep doing so. `before` is the last day that still
 * counts for the old level (the day before the current occurrence), so today already uses the new one. `from`
 * remembers that day's successor: days before it are not counted again.
 *
 * Switching back to the level of this morning on the same day (`today`) was a slip: the streak and
 * everything else is then as it was before.
 */
export function shiftLevel(milestones, direction, before, today) {
  if (!milestones?.length || !['up', 'down'].includes(direction)) {
    throw new PlannerError('This entry has no levels.', 'Dieser Eintrag hat keine Stufen.');
  }
  const open = (list) => list.findIndex(({ reachedOn }) => !reachedOn);
  if (direction === 'up' && open(milestones) < 0) throw new PlannerError('This is already the highest level.', 'Das ist schon die höchste Stufe.', 409);
  if (direction === 'down' && open(milestones) === 0) throw new PlannerError('This is already the lowest level.', 'Das ist schon die niedrigste Stufe.', 409);
  for (const milestone of milestones) {
    if (milestone.undo?.on !== today) {
      const { days, streak, lastQualifiedOn = null, reachedOn = null, from = null } = milestone;
      milestone.undo = { on: today, days, streak, lastQualifiedOn, reachedOn, from };
    }
  }
  const from = addDays(before, 1);
  for (const milestone of milestones) Object.assign(milestone, { streak: 0, lastQualifiedOn: null, from });
  if (direction === 'up') {
    const index = open(milestones);
    for (const milestone of milestones.slice(0, index)) if (milestone.reachedOn > before) milestone.reachedOn = before;
    milestones[index].reachedOn = before;
  } else {
    milestones[milestones.findLastIndex(({ reachedOn }) => reachedOn)].reachedOn = null;
  }
  if (open(milestones) !== open(milestones.map(({ undo }) => undo))) return;
  for (const milestone of milestones) {
    const { on, from: earlier, ...state } = milestone.undo;
    Object.assign(milestone, state, { from: earlier });
    if (!earlier) delete milestone.from;
    delete milestone.undo;
  }
}

/**
 * Takes back the last reached milestone: its final qualifying occurrence no longer
 * counts, so the streak drops by one and the milestone is open again. Milestones
 * reached after it build on it and are reset as well.
 * `previousOf(date)` returns the occurrence before `date`.
 */
export function undoLastMilestone(milestones, previousOf) {
  const index = milestones?.findLastIndex(({ reachedOn }) => reachedOn) ?? -1;
  if (index < 0) {
    throw new PlannerError('No level has been reached yet.', 'Es wurde noch keine Stufe erreicht.', 409);
  }
  for (const later of milestones.slice(index + 1)) Object.assign(later, { streak: 0, lastQualifiedOn: null, reachedOn: null });
  const milestone = milestones[index];
  // A level switched to by hand was not counted, so there is no streak to give back.
  const byHand = milestone.from && milestone.reachedOn < milestone.from;
  const streak = byHand ? 0 : Math.max(0, milestone.days - 1);
  milestone.streak = streak;
  milestone.lastQualifiedOn = streak ? previousOf(milestone.reachedOn) : null;
  milestone.reachedOn = null;
}
