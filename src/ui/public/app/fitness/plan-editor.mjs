/** Dialog to create and edit a training plan: its days (with weekdays) and exercises. */
import { EXERCISE_UNITS } from '../../../../model/fitness/limits.mjs';
import { unitName } from './units.mjs';
import { confirmAction, notify, showError } from '../ui/dialogs.mjs';
import { DECIMAL_PATTERN, decimalInputValue, flag, html, orderedWeekdays, parseDecimal, raw, weekdayName } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { change } from '../core/store.mjs';

const dialog = document.querySelector('#plan-editor');
const form = dialog.querySelector('form');
const fields = dialog.querySelector('#plan-editor-fields');
const errorText = dialog.querySelector('#plan-editor-error');
const deleteButton = dialog.querySelector('#delete-plan');
let editing;

function exerciseRow(exercise) {
  const unit = exercise?.unit ?? 'reps';
  return html`<div class="plan-exercise" data-exercise-id="${exercise?.id ?? ''}">
    <input class="ex-name" maxlength="60" required placeholder="${t('Exercise, e.g. Squats', 'Übung, z. B. Kniebeugen')}" value="${exercise?.name ?? ''}" aria-label="${t('Exercise name', 'Name der Übung')}">
    <button type="button" class="icon-button" data-remove-exercise aria-label="${t('Remove exercise', 'Übung entfernen')}">${raw(icon('remove'))}</button>
    <div class="ex-numbers">
      <label class="field">${t('Sets', 'Sätze')}<input class="ex-sets" type="number" min="1" max="20" step="1" inputmode="numeric" required value="${exercise?.sets ?? 3}"></label>
      <label class="field"><span class="ex-reps-label">${unit === 'reps' ? t('Reps', 'Wdh.') : unitName(unit)}</span><input class="ex-reps" type="number" min="1" max="${EXERCISE_UNITS[unit]}" step="1" inputmode="numeric" required value="${exercise?.reps ?? 10}"></label>
      <label class="field">${t('Unit', 'Einheit')}<select class="ex-unit">${raw(Object.keys(EXERCISE_UNITS).map((key) => html`<option value="${key}"${flag('selected', unit === key)}>${key === 'reps' ? t('Reps', 'Wdh.') : unitName(key)}</option>`).join(''))}</select></label>
      <label class="field">${t('Weight (kg)', 'Gewicht (kg)')}<input class="ex-weight" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${decimalInputValue(exercise?.weight ?? 0)}" required></label>
    </div>
  </div>`;
}

function dayBlock(day) {
  const chips = orderedWeekdays(preferences().weekStart).map((weekday) => html`<label class="chip"><input type="checkbox" class="day-weekday" value="${weekday}" aria-label="${weekdayName(weekday, 'long')}"${flag('checked', day?.weekdays?.includes(weekday))}><span aria-hidden="true">${weekdayName(weekday, 'short')}</span></label>`).join('');
  return html`<fieldset class="plan-day" data-day-id="${day?.id ?? ''}">
    <div class="plan-day-head">
      <label class="field">${t('Training day', 'Trainingstag')}<input class="day-name" maxlength="40" required placeholder="${t('e.g. Push', 'z. B. Push')}" value="${day?.name ?? ''}"></label>
      <button type="button" class="icon-button" data-remove-day aria-label="${t('Remove training day', 'Trainingstag entfernen')}">${raw(icon('remove'))}</button>
    </div>
    <div class="field"><span class="label">${t('On these days', 'An diesen Tagen')}${raw(html` <span class="optional">${t('optional', 'optional')}</span>`)}</span><div class="chips">${raw(chips)}</div></div>
    <div class="plan-exercises">${raw((day?.exercises ?? []).map(exerciseRow).join(''))}</div>
    <button type="button" class="add-row" data-add-exercise>${raw(icon('plus'))}${t('Add exercise', 'Übung hinzufügen')}</button>
  </fieldset>`;
}

export function openPlanEditor(plan) {
  editing = plan;
  dialog.querySelector('#plan-editor-title').textContent = plan ? t('Edit plan', 'Plan bearbeiten') : t('New plan', 'Neuer Plan');
  deleteButton.hidden = !plan;
  errorText.hidden = true;
  fields.innerHTML = html`<label class="field">${t('Plan name', 'Name des Plans')}<input name="planName" maxlength="60" required placeholder="${t('e.g. Strength, 3 days', 'z. B. Kraft, 3 Tage')}" value="${plan?.name ?? ''}"></label>
    <div class="plan-days">${raw((plan?.days ?? [{ name: '', exercises: [{}] }]).map(dayBlock).join(''))}</div>
    <button type="button" class="add-row" data-add-day>${raw(icon('plus'))}${t('Add training day', 'Trainingstag hinzufügen')}</button>`;
  if (!dialog.open) dialog.showModal();
  if (plan) document.activeElement?.blur?.();
  else fields.querySelector('[name="planName"]').focus();
}

/** Reads the form into the `plan` of the `savePlan` command. */
function readPlan() {
  const number = (element) => Number(element.value);
  return {
    name: fields.querySelector('[name="planName"]').value,
    days: [...fields.querySelectorAll('.plan-day')].map((day) => ({
      id: day.dataset.dayId || undefined,
      name: day.querySelector('.day-name').value,
      weekdays: [...day.querySelectorAll('.day-weekday:checked')].map(number),
      exercises: [...day.querySelectorAll('.plan-exercise')].map((exercise) => ({
        id: exercise.dataset.exerciseId || undefined,
        name: exercise.querySelector('.ex-name').value,
        sets: number(exercise.querySelector('.ex-sets')),
        reps: number(exercise.querySelector('.ex-reps')),
        unit: exercise.querySelector('.ex-unit').value,
        weight: parseDecimal(exercise.querySelector('.ex-weight').value || '0')
      }))
    }))
  };
}

fields.addEventListener('click', (event) => {
  const target = event.target;
  if (target.closest('[data-add-day]')) {
    fields.querySelector('.plan-days').insertAdjacentHTML('beforeend', dayBlock({ exercises: [{}] }));
    const added = fields.querySelector('.plan-day:last-child');
    added.scrollIntoView({ block: 'nearest' });
    added.querySelector('.day-name').focus();
  } else if (target.closest('[data-remove-day]')) {
    const days = fields.querySelectorAll('.plan-day');
    if (days.length > 1) target.closest('.plan-day').remove();
    else notify(t('A plan needs at least one training day.', 'Ein Plan braucht mindestens einen Trainingstag.'), 'error');
  } else if (target.closest('[data-add-exercise]')) {
    const list = target.closest('.plan-day').querySelector('.plan-exercises');
    list.insertAdjacentHTML('beforeend', exerciseRow());
    list.lastElementChild.querySelector('.ex-name').focus();
  } else if (target.closest('[data-remove-exercise]')) {
    target.closest('.plan-exercise').remove();
  }
});

// What a set counts decides the label and the limit.
fields.addEventListener('change', (event) => {
  if (!event.target.matches('.ex-unit')) return;
  const row = event.target.closest('.plan-exercise');
  const unit = event.target.value;
  row.querySelector('.ex-reps-label').textContent = unit === 'reps' ? t('Reps', 'Wdh.') : unitName(unit);
  row.querySelector('.ex-reps').max = EXERCISE_UNITS[unit];
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  errorText.hidden = true;
  submit.disabled = true;
  try {
    if (await change({ action: 'savePlan', id: editing?.id, plan: readPlan() })) {
      dialog.close();
      notify(t('Plan saved', 'Plan gespeichert'));
    }
  } catch (error) {
    showError(errorText, error);
  } finally {
    submit.disabled = false;
  }
});

deleteButton.addEventListener('click', () => {
  if (!editing) return;
  confirmAction({
    command: { action: 'deletePlan', id: editing.id },
    title: t('Delete plan?', 'Plan löschen?'),
    text: t('“' + editing.name + '” will be deleted. Goals that followed its exercises keep their progress.',
      '„' + editing.name + '“ wird gelöscht. Ziele, die seinen Übungen folgten, behalten ihren Fortschritt.'),
    confirmLabel: t('Delete', 'Löschen'),
    closeAfter: dialog,
    done: t('Plan deleted', 'Plan gelöscht')
  });
});
