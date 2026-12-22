/** One day of Fitness at a time: weight, steps and marks together, for a forgotten or wrong day. */
import { addDays } from '../../../../model/shared/calendar.mjs';
import { marksOf } from '../../../../model/fitness/fitness.mjs';
import { checkedMarks, markEditors } from './details-marks.mjs';
import { fitnessData } from './fitness.mjs';
import { formatDecimal, html, parseDecimal, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { change, store } from '../core/store.mjs';
import { notify, showError } from '../ui/dialogs.mjs';
import { dateInput } from '../ui/date-dialog.mjs';

const dialog = document.querySelector('#day-editor');
const form = dialog.querySelector('form');
const fields = dialog.querySelector('#day-editor-fields');
const errorText = dialog.querySelector('#day-editor-error');

/** The fields show what the day already has; emptying one removes it. */
function show(date) {
  const { fitness, today } = fitnessData(store.data);
  const weight = fitness.weights[date];
  const steps = fitness.steps[date];
  fields.innerHTML = html`<div class="stack">
    <div class="field"><span>${t('Date', 'Datum')}</span>${raw(dateInput({ name: 'date', value: date, max: today, label: t('Date', 'Datum'), required: true }))}</div>
    <div class="grid-2">
      <label class="field">${t('Weight in kg', 'Gewicht in kg')}<input name="weight" type="text" inputmode="decimal" autocomplete="off" value="${weight === undefined ? '' : formatDecimal(weight)}"></label>
      <label class="field">${t('Steps', 'Schritte')}<input name="steps" type="text" inputmode="numeric" pattern="[0-9]{1,6}" autocomplete="off" value="${steps ?? ''}"></label>
    </div>
    <div class="field"><span class="label">${t('Marks', 'Markiert')}</span><div class="wd-add-marks">${raw(markEditors(marksOf(fitness, date), '', true))}</div></div>
  </div>`;
}

export function openDayEditor() {
  if (!store.data) return;
  errorText.hidden = true;
  // Mostly it is yesterday that was forgotten.
  show(addDays(fitnessData(store.data).today, -1));
  dialog.showModal();
  document.activeElement?.blur?.();
}

fields.addEventListener('change', (event) => {
  if (event.target.name === 'date' && event.target.value) show(event.target.value);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorText.hidden = true;
  const { fitness } = fitnessData(store.data);
  const date = form.elements.date.value;
  const weight = form.elements.weight.value.trim();
  const steps = form.elements.steps.value.trim();
  try {
    const command = { action: 'saveDay', date, marks: { ...marksOf(fitness, date), ...checkedMarks(form) } };
    if (weight) command.weight = parseDecimal(weight);
    else if (fitness.weights[date] !== undefined) command.weight = null;
    if (steps) command.steps = steps;
    else if (fitness.steps[date] !== undefined) command.steps = 0;
    if (await change(command)) {
      dialog.close();
      notify(t('Day saved', 'Tag gespeichert'));
    }
  } catch (error) {
    showError(errorText, error);
  }
});
