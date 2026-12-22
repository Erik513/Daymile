/** Goals move a value toward a target, optionally through milestones. */
import { addDays } from '../shared/calendar.mjs';
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';
import { writeLog } from './history.mjs';
import { activeMilestone, arrangeLevels, configureMilestones, currentLevelTarget, recordMilestone, setCurrentLevel, shiftLevel, undoLastMilestone } from './milestones.mjs';

const valueReached = (goal, target = goal.target) =>
  goal.direction === 'decrease' ? goal.progress <= target : goal.progress >= target;

/** The target that applies now: the current level (the final target once every level is reached). */
export const goalTarget = (goal) => currentLevelTarget(goal.milestones, goal.target);

/**
 * A goal is reached when its value meets the current target, unless that is a level that moves on by itself
 * (then the next level follows). Harder levels switched by hand are only there to raise the goal later.
 */
export function goalReached(goal) {
  const level = goal.milestones?.find(({ reachedOn }) => !reachedOn);
  return level ? !level.days && valueReached(goal, level.target) : valueReached(goal);
}

/** The goal that follows the body weight and is not reached yet (other than `exceptId`), or undefined: only one makes sense at a time. */
export const openWeightGoal = (goals, exceptId) => goals.find((goal) => goal.id !== exceptId && goal.fitnessSource?.type === 'bodyweight' && !goalReached(goal));

export const activeGoalMilestone = (goal, today) =>
  goal.milestones?.length ? activeMilestone(goal.milestones, today, addDays(today, -1)) : null;

/** Counts today toward the active milestone streak if today's value meets its threshold. */
function recordGoalMilestone(goal, today) {
  const active = activeGoalMilestone(goal, today);
  if (!active) return;
  const milestone = goal.milestones[active.index];
  recordMilestone(milestone, today, addDays(today, -1), active.streak, valueReached(goal, milestone.target));
}

/** Completion ratio between 0 and 1. */
export function goalRatio(goal, reached) {
  if (reached) return 1;
  const target = goalTarget(goal);
  if (goal.direction !== 'decrease') return Math.min(1, goal.progress / target);
  const range = goal.startValue - target;
  return range > 0 ? Math.max(0, (goal.startValue - goal.progress) / range) : 0;
}

/** Validates the value-related goal input. */
export function goalValues(input, entry, today) {
  const direction = Object.hasOwn(input, 'direction') ? input.direction : (entry?.direction ?? 'increase');
  if (direction !== 'increase' && direction !== 'decrease') {
    throw new PlannerError('Choose whether to increase or decrease the value.', 'Wähle, ob du den Wert steigern oder senken willst.');
  }
  let target = field.decimal(input.target, ['The target', 'Der Zielwert'], direction === 'decrease' ? 0 : 1);
  // Entered as the current target plus levels: the hardest value becomes the final target.
  const levels = Object.hasOwn(input, 'levels') ? arrangeLevels(input, target, direction === 'decrease') : null;
  if (levels) {
    target = levels.final;
    input = { ...input, milestones: levels.milestones };
  }
  const progress = field.decimal(input.progress, ['The current value', 'Der aktuelle Stand'], 0);
  const stepValue = field.entered(input, entry, 'step');
  const step = stepValue === '' ? 1 : field.decimal(stepValue, ['The step size', 'Die Schrittgröße']);
  const values = { direction, target, progress, step, unit: field.text(input.unit ?? '', 25, ['The unit', 'Die Einheit']) };
  if (direction === 'decrease') {
    const start = field.entered(input, entry, 'startValue');
    values.startValue = start === '' ? (entry?.startValue ?? progress) :
      field.decimal(start, ['The starting value', 'Der Startwert'], 0);
    if (values.startValue < target) {
      throw new PlannerError('The starting value must be at least as high as the target.',
        'Der Startwert muss mindestens so hoch wie der Zielwert sein.');
    }
  }
  values.milestones = configureMilestones(input, entry, values, (entry?.direction ?? 'increase') === direction);
  if (levels) setCurrentLevel(values.milestones, levels.current, addDays(today, -1));
  if (!entry || progress !== entry.progress) recordGoalMilestone(values, today);
  // Keep the progress history and add today's value when it changed.
  values.log = !entry || progress !== entry.progress ? writeLog(entry?.log, today, progress) : (entry.log ?? {});
  return values;
}

export function setGoalProgress(goal, progress, today) {
  goal.progress = progress;
  goal.log = writeLog(goal.log, today, progress);
  recordGoalMilestone(goal, today);
}

/** Takes back the last reached milestone of a goal (planner days count as occurrences). */
export function undoGoalMilestone(goal) {
  undoLastMilestone(goal.milestones, (date) => addDays(date, -1));
}

/** Switches a goal to its next or previous level, from today on. */
export function shiftGoalLevel(goal, direction, today) {
  shiftLevel(goal.milestones, direction, addDays(today, -1), today);
}
