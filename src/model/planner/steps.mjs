/**
 * Steps of a task or routine (stored as `checklist`): what has to happen before the entry itself,
 * e.g. "Start the washing machine" before "Hang up the laundry". Ticking them never finishes the
 * entry; that stays its own tick.
 */
import { newId } from '../shared/ids.mjs';
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';

export const MAX_STEPS = 30;

/** Validates the requested steps; a step that keeps its id stays the same step. Returns `[{ id, title }]`. */
export function validSteps(input, entry) {
  const requested = Object.hasOwn(input, 'checklist') ? input.checklist : entry?.checklist;
  if (requested === undefined || requested === null) return [];
  if (!Array.isArray(requested) || requested.length > MAX_STEPS) {
    throw new PlannerError('An entry can have up to ' + MAX_STEPS + ' steps.', 'Ein Eintrag kann bis zu ' + MAX_STEPS + ' Zwischenschritte haben.');
  }
  const previous = new Set((entry?.checklist ?? []).map(({ id }) => id));
  return requested.map((item) => ({
    id: typeof item?.id === 'string' && previous.has(item.id) ? item.id : newId(),
    title: field.text(item?.title, 110, ['A step', 'Ein Zwischenschritt'], true),
    ...(typeof item?.done === 'boolean' ? { done: item.done } : {})
  }));
}
