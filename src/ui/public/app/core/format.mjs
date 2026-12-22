/** HTML escaping, number and date formatting. */
import { isoWeekday } from '../../../../model/shared/calendar.mjs';
import { locale, t } from './i18n.mjs';
import { icon } from './icons.mjs';

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

/** Tagged template that escapes interpolated values. Use `raw()` to embed trusted HTML. */
const trusted = Symbol('html');
export const raw = (value) => ({ [trusted]: String(value) });
export function html(strings, ...values) {
  return strings.reduce((result, string, index) => {
    if (index === 0) return string;
    const value = values[index - 1];
    const text = Array.isArray(value) ? value.map((item) => item?.[trusted] ?? escapeHtml(item)).join('') :
      value?.[trusted] ?? (value === false || value == null ? '' : escapeHtml(value));
    return result + text + string;
  }, '');
}

/** A boolean attribute such as `checked` or `disabled`, present only when `condition` holds. */
export const flag = (name, condition) => raw(condition ? ' ' + name : '');

/** A decimal number field (up to three decimals, comma or point). */
/** A group that folds, as in the settings and the household menu: title, an optional count, the content. */
export const foldingGroup = (id, title, body, { count, open = false } = {}) => html`<details class="settings-group" data-group="${id}"${flag('open', open)}>
    <summary><span class="settings-group-title">${title}</span>${raw(count === undefined ? '' : html`<span class="count">${count}</span>`)}${raw(icon('chevron'))}</summary>
    <div class="settings-group-body">${raw(body)}</div></details>`;
export const DECIMAL_PATTERN = '[0-9]+([.,][0-9]{1,3})?';

/**
 * Dates show their weekday ("Wed, Dec 3" / "Mi., 3. Dez."), with the year only when it is not the current one.
 * Other styles (e.g. 'full') use the plain Intl date style.
 */
export function formatDate(date, dateStyle = 'short-weekday') {
  const value = new Date(date + 'T00:00:00Z');
  if (dateStyle !== 'short-weekday') return new Intl.DateTimeFormat(locale(), { dateStyle, timeZone: 'UTC' }).format(value);
  const year = value.getUTCFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short', year, timeZone: 'UTC' }).format(value);
}
export const formatPercent = (ratio) => new Intl.NumberFormat(locale(), { style: 'percent' }).format(ratio);
export const formatDecimal = (value) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(value);
/** Always `digits` decimal places, so the commas of a column of figures stand below each other. */
export const fixedDecimal = (value, digits) => new Intl.NumberFormat(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
/** A body weight, everywhere with two decimal places: what was typed as 82,50 stays 82,50. */
export const formatWeight = (value) => fixedDecimal(value, 2);
/** What a field for a body weight accepts. */
export const WEIGHT_PATTERN = '[0-9]+([.,][0-9]{1,2})?';
/** Amounts of tasks and routines are stored in thousandths. */
export const formatAmount = (scaled, unit = '') => formatDecimal(scaled / 1000) + (unit ? ' ' + unit : '');

/** The name of the weekday of an ISO date. */
export const weekdayOf = (date, width = 'short') => weekdayName(isoWeekday(date), width);

export function weekdayName(day, width = 'short') {
  return new Intl.DateTimeFormat(locale(), { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day)));
}

/** Weekdays 1–7 (ISO) in display order for the chosen first day of the week. */
export const orderedWeekdays = (weekStart) => weekStart === 7 ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];

/** "1st", "15th" / "1.", "15." */
const englishSuffix = (day) => day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[day % 10] ?? 'th';
export const ordinal = (day) => t(day + englishSuffix(day), day + '.');

/** "every 2 weeks: " / "every 3 months " prefix for day rules repeating less often than every week/month. */
function everyPrefix(routine, unit) {
  return routine.every > 1 ? t('Every ', 'Alle ') + routine.every + ' ' + unitLabel(unit, routine.every) + ': ' : '';
}

export function intervalLabel(routine) {
  if (routine.weekdays?.length) {
    const prefix = everyPrefix(routine, 'weeks');
    if (routine.weekdays.length === 7) return prefix + t('Every day', 'Jeden Tag');
    if (routine.weekdays.join() === '1,2,3,4,5') return prefix + t('Weekdays', 'Werktags');
    return prefix + routine.weekdays.map((day) => weekdayName(day)).join(', ');
  }
  if (routine.monthDays?.length) {
    const days = routine.monthDays.map((day) => day === -1 ? t('last day', 'letzten Tag') : ordinal(day));
    const list = days.length > 1 ? days.slice(0, -1).join(', ') + t(' and ', ' und ') + days.at(-1) : days[0];
    return (everyPrefix(routine, 'months') || t('Monthly ', 'Monatlich ')) + t('on the ', 'am ') + list;
  }
  if (routine.monthWeekday) {
    const { nth, weekday } = routine.monthWeekday;
    const which = nth === -1 ? t('last', 'letzten') : t(['first', 'second', 'third', 'fourth'][nth - 1], ['ersten', 'zweiten', 'dritten', 'vierten'][nth - 1]);
    return everyPrefix(routine, 'months') + t('Every ', 'Jeden ') + which + ' ' + weekdayName(weekday, 'long') + t(' of the month', ' im Monat');
  }
  const single = { days: t('Daily', 'Täglich'), weeks: t('Weekly', 'Wöchentlich'),
    months: t('Monthly', 'Monatlich'), years: t('Yearly', 'Jährlich') };
  const label = routine.every === 1 ? single[routine.unit] :
    t('Every ', 'Alle ') + routine.every + ' ' + unitLabel(routine.unit, routine.every);
  return routine.repeat === 'afterCompletion' ? label + t(' after completion', ' nach Erledigung') : label;
}

export function unitLabel(unit, count = 2) {
  const plural = count !== 1;
  return {
    days: plural ? t('days', 'Tage') : t('day', 'Tag'),
    weeks: plural ? t('weeks', 'Wochen') : t('week', 'Woche'),
    months: plural ? t('months', 'Monate') : t('month', 'Monat'),
    years: plural ? t('years', 'Jahre') : t('year', 'Jahr')
  }[unit];
}

/** A small "label: value" chip. */
export const statChip = (label, value) => html`<span class="stat-chip">${label}: <strong>${value}</strong></span>`;

/** A change with its sign always shown: "+1,5", "−0,2" or "±0". */
export function signedDecimal(value, digits = 2, fixed = false) {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return (rounded > 0 ? '+' : rounded < 0 ? '−' : '±') + (fixed ? fixedDecimal(Math.abs(rounded), digits) : formatDecimal(Math.abs(rounded)));
}

/** 'up', 'down' or 'same': the direction of a change (for the colour of its figure). */
export const trendOf = (value) => value > 0 ? 'up' : value < 0 ? 'down' : 'same';

/** Parses a decimal typed with either a point or a comma. */
export const parseDecimal = (value) => Number(String(value).trim().replace(',', '.'));
/** Shows a decimal with the locale's separator in a text input. */
export const decimalInputValue = (value) => value == null ? '' : String(value).replace('.', t('.', ','));

export const timeZoneLabel = (timeZone) => timeZone.replaceAll('_', ' ');
