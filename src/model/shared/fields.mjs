/**
 * Input validation for user-entered fields.
 *
 * Each validator takes a label as `[english, german]` and throws a
 * `PlannerError` with a translated message when the value is invalid.
 */
import { addDays, dayNumber } from './calendar.mjs';
import { PlannerError } from './errors.mjs';

/** Quantities are stored as integers in thousandths to avoid floating point drift. */
export const QUANTITY_SCALE = 1000;
/** The largest amount of a goal, a routine or a task: one hundred million (steps add up to many millions). */
export const MAX_AMOUNT = 100_000_000;
export const MAX_QUANTITY = MAX_AMOUNT * QUANTITY_SCALE;

export function text(value, max, [english, german], required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new PlannerError(
      english + ' must contain ' + (required ? '1 to ' : 'at most ') + max + ' characters.',
      german + ' darf ' + (required ? '1 bis ' : 'höchstens ') + max + ' Zeichen haben.');
  }
  return value.trim();
}

export function date(value, [english, german], required = false) {
  if (value === '' && !required) return '';
  // 1900 to 2999: a date field also lets through typos such as the year 20266.
  if (typeof value !== 'string' || !/^(?:19|2\d)\d{2}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(dayNumber(value)) || addDays(value, 0) !== value) {
    throw new PlannerError(english + ' is invalid.', german + ' ist ungültig.');
  }
  return value;
}

export function time(value, [english, german], required = false) {
  if (value === '' && !required) return '';
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new PlannerError(english + ' is invalid.', german + ' ist ungültig.');
  }
  return value;
}

export function integer(value, min, max, [english, german]) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PlannerError(english + ' must be between ' + min + ' and ' + max + '.',
      german + ' muss zwischen ' + min + ' und ' + max + ' liegen.');
  }
  return value;
}

/** Validates a decimal amount (up to three places) and returns it scaled to thousandths. */
export function quantity(value, [english, german], minimum = 1) {
  const scaled = typeof value === 'number' ? Math.round(value * QUANTITY_SCALE) : NaN;
  if (!Number.isInteger(scaled) || scaled < minimum || scaled > MAX_QUANTITY || scaled / QUANTITY_SCALE !== value) {
    const min = minimum === 0 ? ['0', '0'] : ['0.001', '0,001'];
    throw new PlannerError(english + ' must be between ' + min[0] + ' and ' + MAX_AMOUNT.toLocaleString('en') + ', with up to three decimal places.',
      german + ' muss zwischen ' + min[1] + ' und ' + MAX_AMOUNT.toLocaleString('de') + ' liegen und darf bis zu drei Nachkommastellen haben.');
  }
  return scaled;
}

/** Same as `quantity`, but returns the decimal value. */
export const decimal = (value, label, minimum = 1) => quantity(value, label, minimum) / QUANTITY_SCALE;

export function weekdays(value) {
  if (value === null) return null;
  if (!Array.isArray(value) || !value.length || value.length > 7 ||
      value.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new PlannerError('Choose at least one valid weekday.', 'Wähle mindestens einen gültigen Wochentag.');
  }
  return [...new Set(value)].sort((a, b) => a - b);
}

/** Returns `input[key]` if supplied, else the stored value of `entry`, else `''`. */
export const entered = (input, entry, key) => Object.hasOwn(input, key) ? input[key] : (entry?.[key] ?? '');
