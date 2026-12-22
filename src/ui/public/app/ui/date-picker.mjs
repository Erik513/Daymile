/**
 * A month calendar for one day or a period, as on travel sites: the first tap chooses a day, a second tap on a
 * later day makes it a period. The choice is kept in two hidden fields, `fromDate` (empty for one day) and `date`,
 * and announced by a `change` event on `date`.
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

export function datePicker({ from, to }) {
  const month = (to || store.data.today).slice(0, 7);
  const arrow = (step, label) => html`<button type="button" class="icon-button date-step" data-month-step="${step}" aria-label="${label}">${raw(icon('chevron'))}</button>`;
  return html`<div class="date-picker" data-date-picker data-month="${month}">
    <input type="hidden" name="fromDate" value="${from}"><input type="hidden" name="date" value="${to}">
    <div class="date-head">${raw(arrow(-1, t('Previous month', 'Voriger Monat')))}<strong data-month-title>${monthTitle(month)}</strong>${raw(arrow(1, t('Next month', 'Nächster Monat')))}</div>
    <div class="date-grid date-weekdays" aria-hidden="true">${raw(orderedWeekdays(preferences().weekStart).map((day) => html`<span>${weekdayName(day, 'short')}</span>`).join(''))}</div>
    <div class="date-grid" data-month-days>${raw(monthDays(month))}</div>
    <div class="date-chosen"><span data-chosen></span><button type="button" class="link small" data-date-clear${flag('hidden', !to)}>${t('No date', 'Ohne Datum')}</button></div>
  </div>`;
}

/** Marks the chosen days and says them in words. */
export function paintDates(picker) {
  const from = picker.querySelector('[name="fromDate"]').value;
  const to = picker.querySelector('[name="date"]').value;
  for (const button of picker.querySelectorAll('[data-day]')) {
    const { day } = button.dataset;
    const end = day === to || day === from;
    button.classList.toggle('is-chosen', end);
    button.classList.toggle('is-between', Boolean(from) && day > from && day < to);
    button.classList.toggle('is-today', day === store.data.today);
    button.setAttribute('aria-pressed', String(end));
  }
  const chosen = from ? formatDate(from) + ' – ' + formatDate(to) : to ? formatDate(to) : t('No date', 'Ohne Datum');
  const more = picker.dataset.picking ? t(' · tap a later day for a period', ' · späteren Tag antippen für Zeitraum') : '';
  picker.querySelector('[data-chosen]').textContent = chosen + more;
  // Without a date the text says it already.
  picker.querySelector('[data-date-clear]').hidden = !to;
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
  const from = picker.querySelector('[name="fromDate"]');
  const to = picker.querySelector('[name="date"]');
  const { day } = button.dataset;
  if (!day) {
    from.value = to.value = '';
    delete picker.dataset.picking;
  } else if (picker.dataset.picking && day > to.value) {
    from.value = to.value;
    to.value = day;
    delete picker.dataset.picking;
  } else {
    // The first tap after opening (or after a period) always starts anew.
    from.value = '';
    to.value = day;
    picker.dataset.picking = 'true';
  }
  paintDates(picker);
  to.dispatchEvent(new Event('change', { bubbles: true }));
});
