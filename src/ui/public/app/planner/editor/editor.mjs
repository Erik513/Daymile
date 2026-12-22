/**
 * Dialog for creating and editing tasks, routines and goals.
 *
 * Every editor has the same shape: the title (with the "important" flag), the
 * essentials for that kind, categories, and then a list of folded options that
 * show their current value (e.g. "Off", "6000 steps") until opened.
 */
import { exerciseValue } from '../../../../../model/fitness/limits.mjs';
import { latestWeight, stepsProgress } from '../../../../../model/fitness/fitness.mjs';
import { decimalInputValue, formatWeight } from '../../core/format.mjs';
import { displayEntry, t } from '../../core/i18n.mjs';
import { change, store } from '../../core/store.mjs';
import { checklistRow, fieldsFor, templateValues, updateStepMoves } from './entry-fields.mjs';
import { milestoneRow } from './goal-fields.mjs';
import { dialog, errorText, fieldsContainer, form, state, toggleFields } from './parts.mjs';
import { readFields } from './read-fields.mjs';
import { applyCadence, applyEventRepeat, countTimesPerWeek, applyEventWeekday, applyMonthlyChoice, applyDates, pauseRow, timeRow, updateEventUnit, updateEveryUnit } from './schedule-fields.mjs';
import { updateSummaries } from './summaries.mjs';
import { addLabel } from '../entry-parts.mjs';
import { deleteWithUndo, notify, showError } from '../../ui/dialogs.mjs';

/**
 * Opens the editor. `entry` edits an existing entry; without one the editor creates a new entry,
 * optionally starting from `prefill` (values of a template or from Fitness) and `templateId`.
 */
export function openEditor(kind, entry, prefill, templateId) {
  state.editing = { kind, entry, templateId };
  const titles = { task: t('Edit task', 'Aufgabe bearbeiten'), routine: t('Edit routine', 'Routine bearbeiten'), goal: t('Edit goal', 'Ziel bearbeiten'), event: t('Edit event', 'Termin bearbeiten') };
  dialog.querySelector('#editor-title').textContent = entry ? titles[kind] : addLabel(kind);
  dialog.dataset.kind = kind;
  errorText.hidden = true;
  dialog.querySelector('#delete-entry').hidden = !entry;
  fieldsContainer.innerHTML = fieldsFor(kind, displayEntry(entry) ?? prefill);
  updateSummaries();
  updateStepMoves();
  applyDates();
  if (!dialog.open) dialog.showModal();
  // Only a new entry opens the keyboard; editing an existing one does not.
  if (entry) document.activeElement?.blur?.();
  else form.elements.title.focus();
}

const changeHandlers = {
  direction(target) {
    toggleFields(dialog.querySelector('#goal-baseline'), target.value === 'decrease');
    const link = dialog.querySelector('#goal-link');
    toggleFields(link, target.value !== 'decrease');
    if (target.value === 'decrease') link.querySelector('select').value = '';
  },
  fitnessSource(target) {
    if (!target.value) return;
    const source = JSON.parse(target.value);
    // A goal follows a routine or a fitness value, not both; start from the current value.
    if (form.elements.linkedRoutineId) form.elements.linkedRoutineId.value = '';
    const { fitness } = store.data;
    const exercise = source.type === 'exercise' && fitness.plans.flatMap((plan) => plan.days.flatMap((day) => day.exercises)).find(({ id }) => id === source.id);
    const value = source.type === 'bodyweight' ? latestWeight(fitness.weights)?.weight : source.type === 'steps' ? stepsProgress(fitness.steps, source.metric, form.elements.start?.value) : exercise && exerciseValue(exercise);
    if (value !== undefined) form.elements.progress.value = decimalInputValue(source.type === 'bodyweight' ? formatWeight(value) : value);
    if (!form.elements.unit.value) form.elements.unit.value = source.type === 'bodyweight' ? 'kg' : source.type === 'steps' ? t('steps', 'Schritte') : source.metric === 'weight' ? 'kg' : '';
  },
  linkedRoutineId(target) {
    if (target.value && form.elements.fitnessSource) form.elements.fitnessSource.value = '';
    // Take over the routine unit when the goal has none yet.
    const routine = store.data.routines.find(({ id }) => id === target.value);
    if (routine?.measurement?.unit && !form.elements.unit.value) form.elements.unit.value = routine.measurement.unit;
  },
  every(target) {
    if (!target.value || target.valueAsNumber < 1) target.value = '1';
    updateEveryUnit();
    updateEventUnit();
  },
  recurrence: () => applyEventRepeat(),
  cadence: () => applyCadence(),
  repeat: () => applyCadence(),
  trackQuantity(target) { toggleFields(dialog.querySelector('#measurement-fields'), target.checked); },
  start(target) {
    const end = form.elements.end;
    if (end) end.min = target.value;
    if (form.elements.startTime) form.elements.startTime.disabled = !target.value;
    if (state.editing.kind === 'goal' && form.elements.date) form.elements.date.min = target.value;
    // A goal on the steps counts from its start: another start, another current value.
    const source = form.elements.fitnessSource?.value && JSON.parse(form.elements.fitnessSource.value);
    if (source?.type === 'steps') form.elements.progress.value = decimalInputValue(stepsProgress(store.data.fitness.steps, source.metric, target.value));
  },
  date(target) {
    if (state.editing.kind === 'event') { if (form.elements.until) form.elements.until.min = target.value; }
    if (form.elements.dueTime) form.elements.dueTime.disabled = !target.value;
    applyMonthlyChoice();
    if (state.editing.kind === 'event') applyEventWeekday();
    applyDates();
  },
  early: () => applyDates(),
  allDay(target) { toggleFields(dialog.querySelector('#event-times'), !target.checked); }
};

dialog.addEventListener('input', (event) => {
  if (event.target.name === 'every') { updateEveryUnit(); updateEventUnit(); }
  updateSummaries();
  updateStepMoves();
});

// A required field inside a folded option: open it so the browser can point at the problem.
form.addEventListener('invalid', (event) => { event.target.closest('details')?.setAttribute('open', ''); }, true);

dialog.addEventListener('change', (event) => {
  if (event.target.id === 'template-picker') {
    const template = (store.data.templates ?? []).find(({ id }) => id === event.target.value);
    openEditor(state.editing.kind, undefined, template && templateValues(template), template?.id);
    return;
  }
  changeHandlers[event.target.name]?.(event.target);
  updateSummaries();
  updateStepMoves();
});

dialog.addEventListener('click', (event) => {
  if (event.target.closest('[data-times-per-week]')) countTimesPerWeek();
  // Adding or removing rows changes the option summaries.
  queueMicrotask(updateSummaries);
  const newCategory = event.target.closest('[data-new-category]');
  if (newCategory) {
    newCategory.hidden = true;
    form.elements.newCategoryName.hidden = false;
    form.elements.newCategoryName.focus();
    return;
  }
  if (event.target.closest('[data-add-milestone]')) {
    const rows = dialog.querySelector('.milestone-rows');
    rows.insertAdjacentHTML('beforeend', milestoneRow(undefined));
    rows.lastElementChild.querySelector('input').focus();
    return;
  }
  if (event.target.closest('[data-add-time]')) {
    const rows = dialog.querySelector('.time-rows');
    rows.insertAdjacentHTML('beforeend', timeRow());
    rows.lastElementChild.querySelector('input').focus();
    return;
  }
  const removeTime = event.target.closest('[data-remove-time]');
  if (removeTime) {
    removeTime.closest('.time-row').remove();
    dialog.querySelector('[data-add-time]').focus();
    return;
  }
  const moveItem = event.target.closest('[data-move-checklist]');
  if (moveItem) {
    // The order of the rows is the order that is saved.
    const row = moveItem.closest('.checklist-row');
    const other = moveItem.dataset.moveChecklist === '-1' ? row.previousElementSibling : row.nextElementSibling;
    if (other) other.insertAdjacentElement(moveItem.dataset.moveChecklist === '-1' ? 'beforebegin' : 'afterend', row);
    updateStepMoves();
    // Sorting stays with the arrows, never in the text: at the top or bottom the other arrow of the row takes the focus.
    (moveItem.disabled ? row.querySelector('[data-move-checklist]:not(:disabled)') : moveItem)?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest('[data-add-checklist]')) {
    const rows = dialog.querySelector('.checklist-rows');
    rows.insertAdjacentHTML('beforeend', checklistRow());
    updateStepMoves();
    rows.lastElementChild.querySelector('[name="checklistTitle"]').focus();
    return;
  }
  const removeItem = event.target.closest('[data-remove-checklist]');
  if (removeItem) {
    removeItem.closest('.checklist-row').remove();
    updateStepMoves();
    dialog.querySelector('[data-add-checklist]').focus();
    return;
  }
  if (event.target.closest('[data-add-pause]')) {
    const rows = dialog.querySelector('.pause-rows');
    rows.insertAdjacentHTML('beforeend', pauseRow());
    rows.lastElementChild.querySelector('[data-date-open="end"]').focus();
    return;
  }
  const removePause = event.target.closest('[data-remove-pause]');
  if (removePause) {
    removePause.closest('.pause-row').remove();
    dialog.querySelector('[data-add-pause]').focus();
    return;
  }
  const remove = event.target.closest('[data-remove-milestone]');
  if (remove) {
    remove.closest('.milestone-row').remove();
    dialog.querySelector('[data-add-milestone]').focus();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  const { kind, entry } = state.editing;
  errorText.hidden = true;
  submit.disabled = true;
  try {
    if (await change({ action: 'save', kind, id: entry?.id, fields: readFields(kind) })) {
      dialog.close();
      notify(t('Saved', 'Gespeichert'));
    }
  } catch (error) {
    showError(errorText, error);
  } finally {
    submit.disabled = false;
  }
});

dialog.querySelector('#delete-entry').addEventListener('click', async () => {
  const { kind, entry } = state.editing;
  try {
    if (await deleteWithUndo(kind, entry, displayEntry(entry).title)) dialog.close();
  } catch (error) {
    showError(errorText, error);
  }
});
