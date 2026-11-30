/**
 * Milestones are intermediate targets that must be reached on a number of
 * consecutive planner days (goals) or scheduled occurrences (routines).
 */
import { MAX_MILESTONES } from '../data/workspace-schema.mjs';
import { PlannerError } from './errors.mjs';
import * as field from './fields.mjs';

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
  if (milestone.reachedOn) return;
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
 * Validates milestone input against the final goal. Recorded progress is
 * kept for the unchanged leading milestones when `keepProgress` is set.
 */
export function configureMilestones(input, entry, goal, keepProgress) {
  const previous = entry?.milestones ?? [];
  const configured = Object.hasOwn(input, 'milestones') ? input.milestones : previous;
  if (!Array.isArray(configured) || configured.length > MAX_MILESTONES) {
    throw new PlannerError('You can add up to ' + MAX_MILESTONES + ' milestones.',
      'Du kannst bis zu ' + MAX_MILESTONES + ' Zwischenziele eintragen.');
  }
  const decreasing = goal.direction === 'decrease';
  let lastTarget = decreasing ? goal.startValue : 0;
  let preserve = keepProgress;
  return configured.map((item, index) => {
    const target = field.decimal(item?.target, ['The milestone value', 'Der Wert des Zwischenziels'], 0);
    const days = field.integer(item?.days ?? 1, 1, 365,
      ['The number of consecutive completions', 'Die Anzahl aufeinanderfolgender Erledigungen']);
    const outOfOrder = decreasing ? target >= lastTarget || target <= goal.target : target <= lastTarget || target >= goal.target;
    if (outOfOrder) {
      throw new PlannerError('Milestone values must move in order toward the final target.',
        'Die Werte der Zwischenziele müssen der Reihe nach zum Zielwert führen.');
    }
    lastTarget = target;
    const existing = previous[index];
    preserve = preserve && existing?.target === target && existing.days === days;
    return preserve ? { ...existing } : { target, days, streak: 0, lastQualifiedOn: null, reachedOn: null };
  });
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
    throw new PlannerError('No milestone has been reached yet.', 'Es wurde noch kein Zwischenziel erreicht.', 409);
  }
  for (const later of milestones.slice(index + 1)) Object.assign(later, { streak: 0, lastQualifiedOn: null, reachedOn: null });
  const milestone = milestones[index];
  const streak = milestone.days - 1;
  milestone.streak = streak;
  milestone.lastQualifiedOn = streak ? previousOf(milestone.reachedOn) : null;
  milestone.reachedOn = null;
}
