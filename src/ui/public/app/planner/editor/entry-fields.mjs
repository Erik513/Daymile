/** Fields that several kinds of entry have: title, categories, steps, notes and templates; and which fields a kind shows. */
import { flag, html, raw } from '../../core/format.mjs';
import { t } from '../../core/i18n.mjs';
import { icon } from '../../core/icons.mjs';
import { store } from '../../core/store.mjs';
import { fitnessOption, goalNumber, goalPeriodFields, goalTimesOption, goalValueFields, levelsOf, linkedRoutineOption, measurementOption, milestoneBody, routineMeasurement } from './goal-fields.mjs';
import { dialog, optional, optionList, optionRow, state } from './parts.mjs';
import { cadenceFields, dayWindowOption, dueFields, eventDateFields, pauseOption, routineDateFields, startOption, timesOption } from './schedule-fields.mjs';
import { sortedCategories } from '../entry-parts.mjs';

function titleField(kind, entry) {
  const placeholder = { task: t('e.g. Plan the week', 'z. B. Woche planen'),
    routine: t('e.g. Water the plants', 'z. B. Pflanzen gießen'), goal: t('e.g. Read 12 books', 'z. B. 12 Bücher lesen'), event: t('e.g. Dentist', 'z. B. Zahnarzt') }[kind];
  return html`<div class="title-row">
    <label class="field">${t('Title', 'Titel')}<input name="title" required maxlength="110" placeholder="${placeholder}" value="${entry?.title ?? ''}"></label>
    <label class="flag-toggle" title="${t('Important', 'Wichtig')}"><input type="checkbox" name="important"${flag('checked', entry?.important)}><span>${raw(icon('flag'))}${t('Important', 'Wichtig')}</span></label>
  </div>`;
}

function categoryField(entry) {
  const chosen = entry?.categoryIds ?? [];
  const categories = sortedCategories(store.data);
  const chips = categories.map((category) => html`<label class="chip category-chip" data-color="${category.color ?? 'slate'}"><input type="checkbox" name="categoryIds" value="${category.id}"${flag('checked', chosen.includes(category.id))}><span><i class="dot"></i>${category.name}</span></label>`).join('');
  return html`<fieldset class="field"><legend>${t('Categories', 'Kategorien')}${raw(optional())}</legend>
    <div class="chips">${raw(chips)}${raw(categories.length ? html`<button type="button" class="chip-button" data-new-category>${raw(icon('plus'))}${t('New', 'Neu')}</button>` : '')}</div>
    <input name="newCategoryName" maxlength="48" placeholder="${t('New category, e.g. Health', 'Neue Kategorie, z. B. Gesundheit')}" aria-label="${t('New category name', 'Name der neuen Kategorie')}"${flag('hidden', categories.length)}>
  </fieldset>`;
}

export function checklistRow(item) {
  return html`<div class="checklist-row">
    <input type="hidden" name="checklistId" value="${item?.id ?? ''}">
    <input name="checklistTitle" maxlength="110" required placeholder="${t('e.g. Start the washing machine', 'z. B. Waschmaschine anmachen')}" value="${item?.title ?? ''}" aria-label="${t('Step', 'Zwischenschritt')}">
    <button type="button" class="icon-button move" data-move-checklist="-1" aria-label="${t('Move up', 'Nach oben')}" title="${t('Move up', 'Nach oben')}">${raw(icon('up'))}</button>
    <button type="button" class="icon-button move" data-move-checklist="1" aria-label="${t('Move down', 'Nach unten')}" title="${t('Move down', 'Nach unten')}">${raw(icon('down'))}</button>
    <button type="button" class="icon-button" data-remove-checklist aria-label="${t('Remove step', 'Zwischenschritt entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

/**
 * Steps of a task (stored as `checklist`): what has to happen first, right below the date so it is
 * found at once. The task itself is still ticked on its own.
 */
/** The first step cannot go up, the last one not down. */
export function updateStepMoves() {
  const rows = [...dialog.querySelectorAll('.checklist-row')];
  rows.forEach((row, index) => {
    row.querySelector('[data-move-checklist="-1"]').disabled = index === 0;
    row.querySelector('[data-move-checklist="1"]').disabled = index === rows.length - 1;
  });
}

function stepsField(entry, kind) {
  const items = entry?.checklist ?? [];
  const hint = kind === 'routine' ?
    t('What has to happen first. They start unticked every time; you tick off the routine itself as usual.', 'Was vorher zu erledigen ist. Sie starten jedes Mal neu; die Routine selbst hakst du wie gewohnt ab.') :
    t('What has to happen first. You tick off the task itself as usual.', 'Was vorher zu erledigen ist. Die Aufgabe selbst hakst du wie gewohnt ab.');
  return html`<fieldset class="field steps-field"><legend>${t('Steps', 'Zwischenschritte')}${raw(optional())}</legend>
    <div class="checklist-rows">${raw(items.map(checklistRow).join(''))}</div>
    <button type="button" class="add-row" data-add-checklist>${raw(icon('plus'))}${t('Add step', 'Zwischenschritt hinzufügen')}</button>
    <span class="hint">${hint}</span>
  </fieldset>`;
}

/** New entries can start from a saved template. */
function templatePicker(kind) {
  const templates = (store.data.templates ?? []).filter((template) => template.kind === kind);
  if (state.editing.entry || !templates.length) return '';
  const options = templates.map((template) => html`<option value="${template.id}"${flag('selected', template.id === state.editing.templateId)}>${template.name}</option>`).join('');
  return html`<label class="field template-picker">${raw(icon('bookmark'))}<span>${t('Start from a template', 'Mit einer Vorlage starten')}</span>
    <select id="template-picker"><option value="">${t('Empty', 'Leer')}</option>${raw(options)}</select></label>`;
}

/** The starting values of a template: its settings, dated from today. */
export function templateValues(template) {
  const values = structuredClone(template.entry);
  const existing = new Set(store.data.categories.map(({ id }) => id));
  values.categoryIds = (values.categoryIds ?? []).filter((id) => existing.has(id));
  if (template.kind === 'routine') values.start = store.data.today;
  return values;
}

const notesOption = (entry) => optionRow('notes', 'note', t('Notes', 'Notizen'),
  html`<textarea name="notes" maxlength="1000" rows="3" aria-label="${t('Notes', 'Notizen')}">${entry?.notes ?? ''}</textarea>`);

export function fieldsFor(kind, entry) {
  const head = templatePicker(kind) + titleField(kind, entry);
  const category = categoryField(entry);
  if (kind === 'routine') {
    return head + cadenceFields(entry) + routineDateFields(entry) + stepsField(entry, kind) + category +
      optionList([timesOption(entry), routineMeasurement(entry), pauseOption(entry), dayWindowOption(entry), notesOption(entry)].filter(Boolean));
  }
  if (kind === 'event') return head + eventDateFields(entry) + category + optionList([notesOption(entry)]);
  if (kind === 'task') {
    return head + dueFields(kind, entry) + stepsField(entry, kind) + category +
      optionList([startOption(entry), measurementOption(entry?.measurement), dayWindowOption(entry), notesOption(entry)].filter(Boolean));
  }
  return head + goalPeriodFields(entry) + goalValueFields(entry) + category +
    optionList([fitnessOption(entry), linkedRoutineOption(entry), optionRow('milestones', 'goal', t('Levels', 'Stufen'), milestoneBody(levelsOf(entry, entry?.target ?? 1), false, goalNumber(entry))), goalTimesOption(entry), notesOption(entry)]);
}
