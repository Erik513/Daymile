/** The calendar in its own sheet, for dates that are not part of an editor. */
import { datePicker, paintDates, pickedDates } from './date-picker.mjs';

const dialog = document.querySelector('#date-dialog');
let save;

/** `options` as for `datePicker`; `onSave(start, end)` gets the chosen days. */
export function openDateDialog({ title, onSave, ...options }) {
  save = onSave;
  dialog.querySelector('#date-dialog-title').textContent = title;
  const body = dialog.querySelector('.dialog-body');
  body.innerHTML = datePicker({ ...options, names: ['first', 'last'] });
  paintDates(body.firstElementChild);
  dialog.showModal();
  document.activeElement?.blur?.();
}

dialog.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const { start, end } = pickedDates(dialog.querySelector('[data-date-picker]'));
  dialog.close();
  save(start, end);
});
