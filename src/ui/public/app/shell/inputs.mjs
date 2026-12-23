/** What is typed, chosen or sent on the pages: filters, the fields of Today, amounts and forms. */
import { addDays } from '../../../../model/shared/calendar.mjs';
import { pastDay } from '../../../../model/planner/past-day.mjs';
import { toggle } from '../ui/blocks.mjs';
import { importCalendar } from '../planner/calendar-exchange.mjs';
import { askForWeightFile, importNotes } from '../fitness/import-help.mjs';
import { parseWeights } from '../../../../model/fitness/weight-import.mjs';
import { formatDate, parseDecimal } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { setPreference } from '../core/preferences.mjs';
import { change, entryOf, refresh, store } from '../core/store.mjs';
import { fitnessView } from '../fitness/fitness.mjs';
import { renderPlansView } from '../fitness/plans-view.mjs';
import { submitHouseholdForm } from '../household/household.mjs';
import { chooseNoteList, noteView } from '../notes/notes.mjs';
import { view } from './areas.mjs';
import { adjustMeasurement } from './actions.mjs';
import { main, render, viewContent } from './render.mjs';
import { saveTripField, submitTripForm } from '../trips/forms.mjs';
import { confirmAction, notify } from '../ui/dialogs.mjs';

/** Imports body weights from a text or CSV file after showing what it contains. */
async function importWeightFile(input) {
  const [file] = input.files;
  input.value = '';
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw new Error(t('This file is too large.', 'Diese Datei ist zu groß.'));
    const read = parseWeights(await file.text(), store.data.fitnessToday ?? store.data.today);
    const { weights, steps, marks, skipped } = read;
    const dates = [...new Set([...Object.keys(weights), ...Object.keys(steps), ...Object.keys(marks)])].sort();
    // Nothing to take: say why, with the rules next to it.
    if (!dates.length) return askForWeightFile(read);
    const have = store.data.fitness;
    const existing = [[weights, have.weights], [steps, have.steps], [marks, have.days ?? {}]];
    const known = existing.reduce((sum, [from, to]) => sum + Object.keys(from).filter((date) => Object.hasOwn(to, date)).length, 0);
    // Days that bring something even when the existing values stay.
    const added = new Set(existing.flatMap(([from, to]) => Object.keys(from).filter((date) => !Object.hasOwn(to, date)))).size;
    const kinds = [[Object.keys(weights).length, t('weights', 'Körpergewichte')], [Object.keys(steps).length, t('days with steps', 'Tage mit Schritten')],
      [Object.keys(marks).length, t('days with marks', 'Tage mit Markierungen')]].filter(([count]) => count).map(([count, label]) => count + ' ' + label).join(', ');
    const period = formatDate(dates[0]) + ' – ' + formatDate(dates.at(-1));
    const question = t('Import ' + kinds + ' (' + period + ')?', kinds + ' (' + period + ') importieren?') +
      (known ? t(' Values that exist already: ', ' Schon vorhandene Werte: ') + known + '.' : '') +
      (skipped ? t(' Lines skipped: ' + skipped + '.', ' Übersprungene Zeilen: ' + skipped + '.') : '');
    confirmAction({
      title: t('Import data?', 'Daten importieren?'),
      text: question,
      option: importNotes(read) + (known ? toggle({ attributes: 'data-keep-existing', checked: true, text: t('Keep existing values', 'Vorhandene Werte behalten') }) : ''),
      confirmLabel: t('Import', 'Importieren'),
      adds: true,
      async apply() {
        const keep = Boolean(document.querySelector('#confirm-option [data-keep-existing]')?.checked);
        if (!await change({ action: 'importWeights', weights, steps, marks, keep })) return false;
        const count = keep ? added : dates.length;
        notify(t('Days imported: ', 'Importierte Tage: ') + count);
        return true;
      }
    });
  } catch (error) {
    notify(error.message, 'error');
  }
}

/** Shows next to a Fitness field that the typed value was not saved (and why), and marks the field. */
function rejectWeight(input, message) {
  input.setAttribute('aria-invalid', 'true');
  const note = input.closest('form')?.querySelector('.save-note');
  if (note) {
    note.dataset.saved = 'error';
    note.textContent = t('Not saved: ', 'Nicht gespeichert: ') + message;
  }
  notify(message, 'error');
}

/** Saves the weight typed into today's field when it changed and is valid; the marks save by themselves too. */
async function saveTodayWeight(input) {
  const text = input.value.trim();
  if (!text) return;
  const weight = parseDecimal(text);
  input.removeAttribute('aria-invalid');
  if (!input.checkValidity()) {
    rejectWeight(input, t('Enter the weight like 82.45', 'Gib das Körpergewicht so ein: 82,45'));
    return;
  }
  if (weight === store.data.fitness.weights[store.data.fitnessToday ?? store.data.today]) return;
  try {
    if (await change({ action: 'logWeight', weight })) notify(t('Weight saved', 'Körpergewicht gespeichert'));
  } catch (error) {
    rejectWeight(input, error.message);
  }
}

/** Saves the steps typed into today's field when they changed and are valid (emptying the field takes them back). */
async function saveTodaySteps(input) {
  const text = input.value.trim();
  input.removeAttribute('aria-invalid');
  if (!input.checkValidity()) {
    rejectWeight(input, t('Enter the steps as a whole number, e.g. 8000', 'Gib die Schritte als ganze Zahl ein, z. B. 8000'));
    return;
  }
  const steps = text ? Number(text) : 0;
  if (steps === (store.data.fitness.steps[store.data.fitnessToday ?? store.data.today] ?? 0)) return;
  try {
    if (await change({ action: 'logSteps', steps })) notify(steps ? t('Steps saved', 'Schritte gespeichert') : t('Steps removed', 'Schritte entfernt'));
  } catch (error) {
    rejectWeight(input, error.message);
  }
}

/** The weight and exercise forms on the Fitness page. */
async function submitFitnessForm(form, event) {
  event.preventDefault();
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    if (form.dataset.fitnessForm === 'weight') {
      await saveTodayWeight(form.elements.weight);
    } else if (form.dataset.fitnessForm === 'steps') {
      await saveTodaySteps(form.elements.steps);
    } else if (await change({ action: 'setExerciseValue', planId: form.dataset.plan, dayId: form.dataset.day, exerciseId: form.dataset.exercise,
      weight: parseDecimal(form.elements.weight.value), reps: Number(form.elements.reps.value) })) {
      notify(t('Values saved', 'Werte gespeichert'));
      fitnessView.expanded = undefined;
      render();
      renderPlansView();
    }
  } catch (error) {
    notify(error.message, 'error');
    refresh();
  } finally {
    if (button) button.disabled = false;
  }
}

/** Listens to what is typed, chosen and sent on the pages. */
export function setupInputs() {
  // The whole card folds its details in and out; buttons, links and the opened details keep their own meaning.
  viewContent.addEventListener('click', (event) => {
    if (event.target.closest('button, a, input, select, textarea, label, summary, .entry-details, .level-switch')) return;
    event.target.closest('li.row, .goal-card')?.querySelector('.entry-title.expandable')?.click();
  });

  main.addEventListener('input', (event) => {
    if (event.target.id !== 'search' && event.target.id !== 'note-search') return;
    if (event.target.id === 'search') view.search = event.target.value;
    else noteView.search = event.target.value;
    render();
  });

  // Outside the page, as the button for it is in the statistics dialog.
  document.querySelector('#weight-import-file').addEventListener('change', (event) => importWeightFile(event.target));
  document.querySelector('#calendar-file').addEventListener('change', (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) importCalendar(file);
  });

  // The save button of a field in the Today card is on only while the typed value differs from the saved one.
  main.addEventListener('input', (event) => {
    const input = event.target;
    if (!input.matches('.weight-form input[data-saved-value]')) return;
    const value = input.value.trim();
    input.form.querySelector('button[type="submit"]').disabled = value === input.dataset.savedValue || (input.name === 'weight' && !value);
    input.removeAttribute('aria-invalid');
    input.form.querySelector('.save-note').dataset.saved = '';
    input.form.querySelector('.save-note').textContent = '';
  });

  main.addEventListener('change', (event) => {
    if (saveTripField(event.target)) return;
    if (event.target.matches('.weight-form [name="weight"]')) {
      saveTodayWeight(event.target);
      return;
    }
    if (event.target.matches('.steps-form [name="steps"]')) {
      saveTodaySteps(event.target);
      return;
    }
    if (event.target.matches('.sort-mode')) {
      setPreference(event.target.dataset.preferenceKey, event.target.value);
      return;
    }
    if (event.target.id === 'note-show' || event.target.id === 'note-sort') {
      chooseNoteList(event.target.id.slice(5), event.target.value);
      render();
      return;
    }
    if (event.target.id !== 'category-filter') return;
    view.categoryFilter = event.target.value;
    render();
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.dataset.householdForm) return submitHouseholdForm(form, event);
    if (form.dataset.tripForm) return submitTripForm(form, event);
    if (form.dataset.fitnessForm) return submitFitnessForm(form, event);
    const { id, progressForm: kind } = form.dataset;
    if (!kind) return;
    event.preventDefault();
    const entry = entryOf(kind, id);
    if (!entry) return;
    const input = form.elements.amount;
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      const saved = kind === 'goal' ?
        await change({ action: 'setGoalProgress', kind, id, progress: Number(input.value.replace(',', '.')) }) :
        await adjustMeasurement(entry, kind, input.valueAsNumber, Number(button?.value || 1));
      if (!saved) return;
      if (kind === 'goal') {
        notify(t('Progress saved', 'Stand gespeichert'));
        view.expanded = undefined;
        render();
        return;
      }
      notify(Number(button?.value || 1) < 0 ? t('Amount subtracted', 'Menge abgezogen') : t('Amount added', 'Menge hinzugefügt'));
      main.querySelector('[data-progress-form]')?.reset();
    } catch (error) {
      notify(error.message, 'error');
      refresh();
    } finally {
      if (button) button.disabled = false;
    }
  });

  // A form nobody handled must never reload the page with its values in the address.
  document.addEventListener('submit', (event) => { if (!event.defaultPrevented) event.preventDefault(); });
}

// The amount of a day that is over, typed in the list "Catch up".
document.addEventListener('change', (event) => {
  const id = event.target.dataset?.pastAmount;
  if (!id) return;
  const { kind } = event.target.dataset;
  const date = addDays(store.data.today, -view.pastBack);
  const row = pastDay(store.data, date)[kind === 'task' ? 'tasks' : 'routines'].find((each) => each[kind].id === id);
  const value = Number(event.target.value.trim().replace(',', '.') || 0);
  if (row && Number.isFinite(value) && value >= 0) change({ action: 'setPast', kind, id, date: row.occurrence ?? date, value }, true);
});
