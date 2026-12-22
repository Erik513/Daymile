/**
 * A month calendar for one day or a period, as on travel sites: the first tap chooses a day, a second tap on a
 * later day makes it a period. The choice is kept in two hidden fields named by the caller; for one day only the
 * `main` one is filled. A tap is announced by a `change` event on the main field.
 */
import { addDays, addMonths, isoWeekday } from '../../../../model/calendar.mjs';
import { flag, formatDate, html, orderedWeekdays, raw, weekdayName } from '../core/format.mjs';
import { locale, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { store } from '../core/store.mjs';

const monthTitle = (month) => new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01T00:00:00Z'));

/** Always six weeks, so the calendar keeps its height from month to month. */
function monthDays(month) {
  const first = month + '-01';
  const offset = orderedWeekdays(preferences().weekStart).indexOf(isoWeekday(first));
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(first, index - offset);
    if (!date.startsWith(month)) return '<span></span>';
    return html`<button type="button" class="date-day" data-day="${date}" aria-label="${formatDate(date, 'full')}">${Number(date.slice(8))}</button>`;
  }).join('');
}

/**
 * `names` are the fields of the first and last day. `main` ('start' or 'end') holds a single day, `required` leaves out
 * "No date", `sameDay` lets the second tap choose the first day again, `trip` words the days as there and back.
 */
export function datePicker({ start = '', end = '', names, main = 'start', required = false, sameDay = false, trip = false }) {
  const month = (start || end || store.data.today).slice(0, 7);
  const arrow = (step, label) => html`<button type="button" class="icon-button date-step" data-month-step="${step}" aria-label="${label}">${raw(icon('chevron'))}</button>`;
  return html`<div class="date-picker" data-date-picker data-month="${month}" data-main="${main}"${flag('data-same-day', sameDay)}${flag('data-trip', trip)}${flag('data-required', required)}>
    <input type="hidden" name="${names[0]}" data-role="start" value="${start}"><input type="hidden" name="${names[1]}" data-role="end" value="${end}">
    <div class="date-head">${raw(arrow(-1, t('Previous month', 'Voriger Monat')))}<strong data-month-title>${monthTitle(month)}</strong>${raw(arrow(1, t('Next month', 'Nächster Monat')))}</div>
    <div class="date-grid date-weekdays" aria-hidden="true">${raw(orderedWeekdays(preferences().weekStart).map((day) => html`<span>${weekdayName(day, 'short')}</span>`).join(''))}</div>
    <div class="date-grid" data-month-days>${raw(monthDays(month))}</div>
    <div class="date-chosen"><span data-chosen></span><button type="button" class="link small" data-date-clear>${t('No date', 'Ohne Datum')}</button></div>
  </div>`;
}

export const pickedDates = (picker) => ({
  start: picker.querySelector('[data-role="start"]').value,
  end: picker.querySelector('[data-role="end"]').value
});

/** Marks the chosen days and says them in words. */
export function paintDates(picker) {
  const { start, end } = pickedDates(picker);
  const first = start || end;
  const last = end || start;
  for (const button of picker.querySelectorAll('[data-day]')) {
    const { day } = button.dataset;
    const chosen = day === first || day === last;
    button.classList.toggle('is-chosen', chosen);
    button.classList.toggle('is-between', day > first && day < last);
    button.classList.toggle('is-today', day === store.data.today);
    button.setAttribute('aria-pressed', String(chosen));
  }
  const open = t('open', 'offen');
  const words = 'trip' in picker.dataset
    ? t('There: ', 'Hin: ') + (start ? formatDate(start) : open) + t(' · Back: ', ' · Rück: ') + (end ? formatDate(end) : open)
    : !first ? t('No date', 'Ohne Datum') : start && end && start !== end ? formatDate(first) + ' – ' + formatDate(last) : formatDate(first);
  const more = picker.dataset.picking ? t(' · now tap the last day for a period', ' · für Zeitraum letzten Tag antippen') : '';
  picker.querySelector('[data-chosen]').textContent = words + more;
  picker.querySelector('[data-date-clear]').hidden = 'required' in picker.dataset || !first;
}

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-day], [data-month-step], [data-date-clear]');
  const picker = button?.closest('[data-date-picker]');
  if (!picker) return;
  if (button.dataset.monthStep) {
    picker.dataset.month = addMonths(picker.dataset.month + '-01', Number(button.dataset.monthStep)).slice(0, 7);
    picker.querySelector('[data-month-title]').textContent = monthTitle(picker.dataset.month);
    picker.querySelector('[data-month-days]').innerHTML = monthDays(picker.dataset.month);
    paintDates(picker);
    return;
  }
  const start = picker.querySelector('[data-role="start"]');
  const end = picker.querySelector('[data-role="end"]');
  const [main, other] = picker.dataset.main === 'end' ? [end, start] : [start, end];
  const { day } = button.dataset;
  if (!day) {
    start.value = end.value = '';
    delete picker.dataset.picking;
  } else if (picker.dataset.picking && (day > main.value || ('sameDay' in picker.dataset && day === main.value))) {
    const from = main.value;
    start.value = from;
    end.value = day;
    delete picker.dataset.picking;
  } else {
    // The first tap after opening (or after a period) always starts anew.
    main.value = day;
    other.value = '';
    picker.dataset.picking = 'true';
  }
  paintDates(picker);
  main.dispatchEvent(new Event('change', { bubbles: true }));
});
