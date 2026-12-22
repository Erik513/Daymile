/**
 * A month calendar for one day or a period, as on travel sites: the first tap chooses a day, a second tap on a
 * later day makes it a period. The choice is kept in two hidden fields named by the caller; for one day only the
 * `main` one is filled. A tap is announced by a `change` event on the main field.
 */
import { addDays, addMonths, isoWeekday } from '../../../../model/shared/calendar.mjs';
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
 * `names` are the fields of the first and last day. Either a day or period (`main`, 'start' or 'end', holds a single
 * day; `required` leaves out "No date"), or two dates with their own `sides` ({ label, required, empty }): a tap sets
 * the `active` one ('start' or 'end'). Days before `min` cannot be chosen.
 */
export function datePicker({ start = '', end = '', names, main = 'start', required = false, sides, active = 'start', min = '', max = '', single = false, quick = false }) {
  const month = ((active === 'end' ? end || start : start || end) || store.data.today).slice(0, 7);
  const arrow = (step, label) => html`<button type="button" class="icon-button date-step" data-month-step="${step}" aria-label="${label}">${raw(icon('chevron'))}</button>`;
  const side = (which, { label }) => html`<button type="button" data-side="${which}"><small>${label}</small><span></span></button>`;
  // Quick choices first; the calendar opens only on request.
  const chip = (value, label) => html`<button type="button" class="filter-chip" data-quick-date="${value}">${label}</button>`;
  const quickRow = quick ? '<div class="date-quick">' + chip('today', t('Today', 'Heute')) + chip('tomorrow', t('Tomorrow', 'Morgen')) +
    (required ? '' : chip('none', t('No date', 'Ohne'))) + html`<button type="button" class="filter-chip" data-date-calendar aria-expanded="false">${t('Calendar', 'Kalender')}</button></div>` : '';
  return html`<div class="date-picker" data-date-picker data-month="${month}" data-main="${main}" data-min="${min}" data-max="${max}"${flag('data-required', required)}${flag('data-single', single)}
      data-active="${sides ? active : ''}" data-sides="${sides ? JSON.stringify(sides) : ''}">
    <input type="hidden" name="${names[0]}" data-role="start" value="${start}"><input type="hidden" name="${names[1]}" data-role="end" value="${end}">
    ${raw(sides ? html`<div class="segmented date-sides">${raw(side('start', sides[0]) + side('end', sides[1]))}</div>` : '')}
    ${raw(quickRow)}
    <div class="date-body"${flag('hidden', quick)}>
    <div class="date-head">${raw(arrow(-1, t('Previous month', 'Voriger Monat')))}<strong data-month-title>${monthTitle(month)}</strong>${raw(arrow(1, t('Next month', 'Nächster Monat')))}</div>
    <div class="date-grid date-weekdays" aria-hidden="true">${raw(orderedWeekdays(preferences().weekStart).map((day) => html`<span>${weekdayName(day, 'short')}</span>`).join(''))}</div>
    <div class="date-grid" data-month-days>${raw(monthDays(month))}</div>
    </div>
    <div class="date-chosen"><span data-chosen></span><button type="button" class="link small" data-date-clear>${sides ? t('Clear', 'Leeren') : t('No date', 'Ohne Datum')}</button></div>
  </div>`;
}

export const pickedDates = (picker) => ({
  start: picker.querySelector('[data-role="start"]').value,
  end: picker.querySelector('[data-role="end"]').value
});

const sidesOf = (picker) => picker.dataset.sides ? JSON.parse(picker.dataset.sides) : null;

/** Whether each of the two dates that must be there is chosen. */
export function datesComplete(picker) {
  const dates = pickedDates(picker);
  return (sidesOf(picker) ?? []).every((side, index) => !side.required || (index ? dates.end : dates.start));
}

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
    button.disabled = Boolean(picker.dataset.min) && day < picker.dataset.min || Boolean(picker.dataset.max) && day > picker.dataset.max;
    button.setAttribute('aria-pressed', String(chosen));
  }
  const sides = sidesOf(picker);
  const clear = picker.querySelector('[data-date-clear]');
  if (sides) {
    const { active } = picker.dataset;
    for (const [index, button] of picker.querySelectorAll('[data-side]').entries()) {
      const value = index ? end : start;
      button.setAttribute('aria-pressed', String(button.dataset.side === active));
      button.querySelector('span').textContent = value ? formatDate(value) : sides[index].empty;
    }
    const side = active === 'end' ? sides[1] : sides[0];
    clear.hidden = side.required || !(active === 'end' ? end : start);
    return;
  }
  const words = !first ? t('No date', 'Ohne Datum') : start && end && start !== end ? formatDate(first) + ' – ' + formatDate(last) : formatDate(first);
  const more = picker.dataset.picking ? t(' · now tap the last day for a period', ' · für Zeitraum letzten Tag antippen') : '';
  picker.querySelector('[data-chosen]').textContent = words + more;
  const quick = picker.querySelector('.date-quick');
  clear.hidden = Boolean(quick) || 'required' in picker.dataset || !first;
  if (!quick) return;
  const single = !start || !end || start === end ? first : null;
  const days = { today: store.data.today, tomorrow: addDays(store.data.today, 1), none: '' };
  for (const button of quick.querySelectorAll('[data-quick-date]')) button.setAttribute('aria-pressed', String(single === days[button.dataset.quickDate]));
  quick.querySelector('[data-date-calendar]').setAttribute('aria-pressed', String(!Object.values(days).includes(single)));
}

/** "Today", "Tomorrow" or "No date" sets the day at once; "Calendar" shows or hides the month. */
function quickChoice(chip) {
  const picker = chip.closest('[data-date-picker]');
  if (chip.hasAttribute('data-date-calendar')) {
    const body = picker.querySelector('.date-body');
    body.hidden = !body.hidden;
    chip.setAttribute('aria-expanded', String(!body.hidden));
    return;
  }
  const { quickDate } = chip.dataset;
  const day = quickDate === 'none' ? '' : addDays(store.data.today, quickDate === 'tomorrow' ? 1 : 0);
  const [main, other] = ['start', 'end'].map((role) => picker.querySelector('[data-role="' + role + '"]'));
  const [field, rest] = picker.dataset.main === 'end' ? [other, main] : [main, other];
  field.value = day;
  rest.value = '';
  delete picker.dataset.picking;
  if (day) showMonth(picker, day.slice(0, 7));
  paintDates(picker);
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Shows the month of `date` (only when it is another one). */
function showMonth(picker, month) {
  picker.dataset.month = month;
  picker.querySelector('[data-month-title]').textContent = monthTitle(month);
  picker.querySelector('[data-month-days]').innerHTML = monthDays(month);
}

document.addEventListener('click', (event) => {
  const chip = event.target.closest?.('[data-quick-date], [data-date-calendar]');
  if (chip) return void quickChoice(chip);
  const button = event.target.closest?.('[data-day], [data-month-step], [data-date-clear], [data-side]');
  const picker = button?.closest('[data-date-picker]');
  if (!picker) return;
  const start = picker.querySelector('[data-role="start"]');
  const end = picker.querySelector('[data-role="end"]');
  const { day, monthStep, side } = button.dataset;
  if (monthStep) {
    showMonth(picker, addMonths(picker.dataset.month + '-01', Number(monthStep)).slice(0, 7));
    paintDates(picker);
    return;
  }
  if (side) {
    picker.dataset.active = side;
    const value = (side === 'end' ? end : start).value;
    if (value) showMonth(picker, value.slice(0, 7));
    paintDates(picker);
    return;
  }
  const [main, other] = picker.dataset.main === 'end' ? [end, start] : [start, end];
  let changed = main;
  if (picker.dataset.sides) {
    const atEnd = picker.dataset.active === 'end';
    const [field, rest] = atEnd ? [end, start] : [start, end];
    field.value = day ?? '';
    // The last day is never before the first: the other one gives way.
    if (start.value && end.value && start.value > end.value) rest.value = '';
    if (day && !atEnd) picker.dataset.active = 'end';
    changed = field;
  } else if ('single' in picker.dataset) {
    start.value = day ?? '';
    end.value = '';
  } else if (!day) {
    start.value = end.value = '';
    delete picker.dataset.picking;
  } else if (picker.dataset.picking && day > main.value) {
    start.value = main.value;
    end.value = day;
    delete picker.dataset.picking;
  } else {
    // The first tap after opening (or after a period) always starts anew.
    main.value = day;
    other.value = '';
    picker.dataset.picking = 'true';
  }
  paintDates(picker);
  changed.dispatchEvent(new Event('change', { bubbles: true }));
});
