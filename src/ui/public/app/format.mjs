/** HTML escaping, number and date formatting. */
import { locale, t } from './i18n.mjs';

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

export const formatDate = (date, dateStyle = 'medium') =>
  new Intl.DateTimeFormat(locale(), { dateStyle, timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
export const formatPercent = (ratio) => new Intl.NumberFormat(locale(), { style: 'percent' }).format(ratio);
export const formatDecimal = (value) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(value);
/** Amounts of tasks and routines are stored in thousandths. */
export const formatAmount = (scaled, unit = '') => formatDecimal(scaled / 1000) + (unit ? ' ' + unit : '');

export function weekdayName(day, width = 'short') {
  return new Intl.DateTimeFormat(locale(), { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day)));
}

/** Weekdays 1–7 (ISO) in display order for the chosen first day of the week. */
export const orderedWeekdays = (weekStart) => weekStart === 7 ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];

export function intervalLabel(routine) {
  if (routine.weekdays?.length) {
    if (routine.weekdays.length === 7) return t('Every day', 'Jeden Tag');
    if (routine.weekdays.join() === '1,2,3,4,5') return t('Weekdays', 'Werktags');
    return routine.weekdays.map((day) => weekdayName(day)).join(', ');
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

/** ISO date `days` after `date`. */
export const addDaysTo = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

/** Parses a decimal typed with either a point or a comma. */
export const parseDecimal = (value) => Number(String(value).trim().replace(',', '.'));
/** Shows a decimal with the locale's separator in a text input. */
export const decimalInputValue = (value) => value == null ? '' : String(value).replace('.', t('.', ','));

export const timeZoneLabel = (timeZone) => timeZone.replaceAll('_', ' ');
