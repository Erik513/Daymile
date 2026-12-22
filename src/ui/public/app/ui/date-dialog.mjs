/** The calendar in its own sheet, and the pair of date buttons that open it in a form. */
import { datePicker, datesComplete, paintDates, pickedDates } from './date-picker.mjs';
import { formatDate, html, raw } from '../core/format.mjs';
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

/** From and to of a pause: both needed. */
export const pauseDates = ({ names, start, end, min }) => {
  const side = (label) => ({ label, required: true, empty: t('Choose', 'Wählen') });
  return dateFields({ title: t('Pause', 'Pause'), names, start, end, min, className: 'date-pair', sides: [side(t('From', 'Von')), side(t('To', 'Bis'))] });
};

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
