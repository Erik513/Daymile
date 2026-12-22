/** What each folded option shows while it is closed. */
import { formatDate } from '../../core/format.mjs';
import { t } from '../../core/i18n.mjs';
import { store } from '../../core/store.mjs';
import { dialog, form } from './parts.mjs';
import { updateRhythm } from './schedule-fields.mjs';
import { fitnessSourceLabel } from '../goal-card.mjs';

/** Short current value of each option, shown while it is folded. */
const SUMMARIES = {
  daywindow: () => form.elements.dayWindow?.selectedOptions[0]?.textContent ?? '',
  soon: () => form.elements.soonDays?.value ? form.elements.soonDays.value + ' ' + t('days before', 'Tage vorher') : t('Automatic', 'Automatisch'),
  times: () => list(form.querySelectorAll('[name="timeOfDay"]'), (input) => input.value) || t('Off', 'Aus'),
  measurement: () => form.elements.trackQuantity?.checked ?
    [form.elements.targetAmount.value, form.elements.measurementUnit.value].filter(Boolean).join(' ') : t('Off', 'Aus'),
  repeatmode: () => form.querySelector('input[name="repeat"][value="afterCompletion"]')?.checked ? t('After completion', 'Nach Erledigung') :
    form.elements.due?.value === 'start' ? t('Fixed, on the date', 'Fest, am Stichtag') : t('Fixed, by period end', 'Fest, bis Ende'),
  pauses: () => count(form.querySelectorAll('[name="pauseFrom"]').length, t('pause', 'Pause'), t('pauses', 'Pausen')),
  milestones: () => count(form.querySelectorAll('[name="milestoneTarget"]').length, t('level', 'Stufe'), t('levels', 'Stufen')),
  goaltimes: () => [form.elements.startTime?.value, form.elements.dueTime?.value].some(Boolean) ?
    (form.elements.startTime.value || '–') + ' → ' + (form.elements.dueTime.value || '–') : t('None', 'Keine'),
  start: () => form.elements.start?.value ? formatDate(form.elements.start.value) + (form.elements.startTime.value ? ' ' + form.elements.startTime.value : '') : t('None', 'Keins'),
  fitness: () => form.elements.fitnessSource?.value ? fitnessSourceLabel(store.data, JSON.parse(form.elements.fitnessSource.value)) : t('Myself', 'Selbst'),
  link: () => form.elements.linkedRoutineId?.value ? form.elements.linkedRoutineId.selectedOptions[0].textContent : t('Myself', 'Selbst'),
  notes: () => form.elements.notes?.value.trim() || t('None', 'Keine')
};
const list = (inputs, value) => [...inputs].map(value).filter(Boolean).join(', ');
const count = (number, one, many) => number ? number + ' ' + (number === 1 ? one : many) : t('None', 'Keine');

export function updateSummaries() {
  updateRhythm();
  for (const option of dialog.querySelectorAll('details.option')) {
    const summary = SUMMARIES[option.dataset.option]?.() ?? '';
    const element = option.querySelector('.option-summary');
    element.textContent = summary;
    element.classList.toggle('is-off', [t('Off', 'Aus'), t('None', 'Keine'), t('None', 'Keins'), t('Myself', 'Selbst')].includes(summary));
  }
}
