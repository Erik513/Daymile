/** Amount tracking ("Track an amount") shared by tasks and routines. */
import { PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';

/** Returns the validated `{ target, step, unit }`, the previous config, or `null` when tracking is off. */
export function measurementConfig(input, previous) {
  const supplied = Object.hasOwn(input, 'measurement');
  const requested = input.measurement;
  if ((!supplied && !previous) || requested === null) return null;
  if (!supplied) return { target: previous.target, step: previous.step, unit: previous.unit };
  if (!requested || typeof requested !== 'object') {
    throw new PlannerError('Enter the measurement settings.', 'Gib die Einstellungen zur Mengenerfassung ein.');
  }
  return {
    target: field.quantity(requested.target, ['The target amount', 'Die Zielmenge']),
    step: field.quantity(requested.step, ['The step size', 'Die Schrittgröße']),
    unit: field.text(requested.unit ?? '', 25, ['The unit', 'Die Einheit'])
  };
}

/** Adds or subtracts `command.amount` from a scaled amount, clamped to the allowed range. */
export function adjustedAmount(current, { direction, amount }) {
  if (direction !== 1 && direction !== -1) {
    throw new PlannerError('Choose whether to add or subtract.', 'Wähle, ob du die Menge hinzufügen oder abziehen willst.');
  }
  const scaled = field.quantity(amount, ['The amount', 'Die Menge']);
  return Math.min(field.MAX_QUANTITY, Math.max(0, current + scaled * direction));
}
