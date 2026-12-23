/** The calendar in its own sheet, and the date buttons that open it in a form: one day, or from and to. */
import { datePicker, datesComplete, paintDates, pickedDates } from './date-picker.mjs';
import { flag, formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

const dialog = document.querySelector('#date-dialog');
const body = dialog.querySelector('.dialog-body');
const submit = dialog.querySelector('[type="submit"]');
let save;

/** `options` as for `datePicker`; `onSave(start, end)` gets the chosen days. */
export function openDateDialog({ title, onSave, ...options }) {
  save = onSave;
  dialog.querySelector('#date-dialog-title').textContent = title;
  body.innerHTML = datePicker({ ...options, names: ['first', 'last'] });
  paintDates(body.firstElementChild);
  submit.disabled = !datesComplete(body.firstElementChild);
  dialog.showModal();
  document.activeElement?.blur?.();
}

body.addEventListener('click', () => queueMicrotask(() => { submit.disabled = !datesComplete(body.firstElementChild); }));
// The calendar's own fields are no business of the form behind it.
body.addEventListener('change', (event) => event.stopPropagation());

dialog.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const { start, end } = pickedDates(body.firstElementChild);
  dialog.close();
  save(start, end);
});

/** A date as a button that opens the calendar. */
export const dateButton = (label, text, attributes) => html`<button type="button" class="date-button" ${raw(attributes)} aria-label="${label + ': ' + text}">
  ${raw(icon('calendar'))}<span>${text}</span></button>`;

/** A labelled column around a date button. */
export const dateColumn = (label, content, className = '') => html`<div class="field${raw(className ? ' ' + className : '')}"><span>${label}</span>${raw(content)}</div>`;

const shown = (value, side) => value ? formatDate(value) : side.empty;

/**
 * Two dates of a form, side by side: a button each, both opening one calendar. The values are kept in hidden fields
 * named by `names`; `sides` and `min` as for `datePicker`.
 */
export function dateFields({ title, names, start = '', end = '', sides, min = '', className = 'grid-pair' }) {
  const side = (which, value, index) => dateColumn(sides[index].label, html`<input type="hidden" name="${names[index]}" data-role="${which}" value="${value}">` +
    dateButton(sides[index].label, shown(value, sides[index]), html`data-date-open="${which}"`));
  return html`<div class="${className}" data-date-fields data-title="${title}" data-min="${min}" data-sides="${JSON.stringify(sides)}">
    ${raw(side('start', start, 0) + side('end', end, 1))}</div>`;
}

const periodWords = (start, end) => !start || !end ? t('Choose', 'Wählen') : start === end ? formatDate(start) : formatDate(start) + ' – ' + formatDate(end);

/**
 * A period that always has both ends, in one field: a button that opens the calendar, where one tap is a single day
 * and a second tap on a later day makes it a period. Kept in two hidden fields named by `names`.
 */
export function periodField({ title, names, start = '', end = '', min = '' }) {
  return html`<div class="field period-field" data-period data-title="${title}" data-min="${min}"><span>${t('Period', 'Zeitraum')}</span>
    <input type="hidden" name="${names[0]}" data-role="start" value="${start}"><input type="hidden" name="${names[1]}" data-role="end" value="${end}">
    ${raw(dateButton(t('Period', 'Zeitraum'), periodWords(start, end), 'data-period-open'))}</div>`;
}

export const pauseDates = ({ names, start, end, min }) => periodField({ title: t('Pause', 'Pause'), names, start, end, min });

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-period-open]');
  if (!button) return;
  const field = button.closest('[data-period]');
  const inputs = ['start', 'end'].map((which) => field.querySelector('input[data-role="' + which + '"]'));
  const [from, to] = inputs.map((input) => input.value);
  openDateDialog({
    title: field.dataset.title, required: true, min: field.dataset.min, start: from && to ? from : '', end: from && to && to !== from ? to : '',
    onSave(first, last) {
      if (!first) return;
      const dates = [first, last || first];
      if (dates.every((date, index) => inputs[index].value === date)) return;
      dates.forEach((date, index) => { inputs[index].value = date; });
      button.querySelector('span').textContent = periodWords(...dates);
      button.setAttribute('aria-label', t('Period', 'Zeitraum') + ': ' + periodWords(...dates));
      inputs[0].dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
});

/**
 * One date of a form. The value is kept in a hidden field (with the usual `min` and `max`), shown on a button that
 * opens the calendar. `empty` is what the button says without a date; a `required` one cannot be cleared.
 */
export function dateInput({ name, value = '', min = '', max = '', label, empty = t('Choose', 'Wählen'), required = false, disabled = false }) {
  return html`<span class="date-input"><input type="hidden" name="${name}" value="${value}" min="${min}" max="${max}"${flag('disabled', disabled)}>
    <button type="button" class="date-button" data-date-single data-label="${label}" data-empty="${empty}"${flag('data-required', required)} aria-label="${label + ': ' + (value ? formatDate(value) : empty)}">
      ${raw(icon('calendar'))}<span>${value ? formatDate(value) : empty}</span></button></span>`;
}

/** After the value was set in code: the button says it. */
export function syncDateInput(input) {
  const button = input.parentElement.querySelector('[data-date-single]');
  const words = input.value ? formatDate(input.value) : button.dataset.empty;
  button.querySelector('span').textContent = words;
  button.setAttribute('aria-label', button.dataset.label + ': ' + words);
}

/** Opens the calendar for `input` and announces a new date like a date field does. */
export function chooseDate(input, { label, required }) {
  openDateDialog({
    title: label, single: true, required, min: input.min, max: input.max, start: input.value,
    onSave(date) {
      if (input.value === date) return;
      input.value = date;
      if (input.parentElement.querySelector('[data-date-single]')) syncDateInput(input);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
}

document.addEventListener('click', (event) => {
  const single = event.target.closest?.('[data-date-single]');
  if (single) chooseDate(single.parentElement.querySelector('input'), { label: single.dataset.label, required: 'required' in single.dataset });
});

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-date-open]');
  const fields = button?.closest('[data-date-fields]');
  if (!fields) return;
  const sides = JSON.parse(fields.dataset.sides);
  const inputs = ['start', 'end'].map((which) => fields.querySelector('input[data-role="' + which + '"]'));
  openDateDialog({
    title: fields.dataset.title, sides, active: button.dataset.dateOpen, min: fields.dataset.min, start: inputs[0].value, end: inputs[1].value,
    onSave(...dates) {
      inputs.forEach((input, index) => {
        if (input.value === dates[index]) return;
        input.value = dates[index];
        const own = input.parentElement.querySelector('.date-button');
        own.querySelector('span').textContent = shown(input.value, sides[index]);
        own.setAttribute('aria-label', sides[index].label + ': ' + shown(input.value, sides[index]));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
  });
});
