/** The section Plan: planner day, categories and templates. */
import { flag, html, raw, timeZoneLabel } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { store } from '../core/store.mjs';
import { PAGE_PREFERENCE, pageInfo } from '../planner/areas.mjs';
import { sortedCategories } from '../planner/entry-parts.mjs';
import { CATEGORY_COLORS, preferenceSwitch, settingRow, settingsGroup, shown } from './parts.mjs';

function timeZones() {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const current = store.data?.timeZone;
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

export function plannerPanel() {
  // Which lists of the Plan area are shown: one switch each.
  const pages = settingsGroup('pages', t('Lists', 'Listen'), ['tasks', 'routines', 'goals', 'events']
    .map((key, index, lists) => settingRow(pageInfo(key).title, pageInfo(key).description,
      // The last list stays: the Plan area is always there.
      preferenceSwitch(PAGE_PREFERENCE[key], preferences()[PAGE_PREFERENCE[key]] && lists.filter((other) => preferences()[PAGE_PREFERENCE[other]]).length === 1))).join(''));
  if (!store.data) return pages + html`<p class="hint">${t('Connect your workspace to change these settings.', 'Verbinde deinen Arbeitsbereich, um diese Einstellungen zu ändern.')}</p>`;
  const { timeZone, dayStart, dueSoonDays, taskRetentionDays } = store.data;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = timeZones().map((zone) => html`<option value="${zone}"${flag('selected', zone === timeZone)}>${timeZoneLabel(zone)}</option>`).join('');
  const form = html`<form autocomplete="off" id="planner-settings" class="stack">
    ${raw(settingRow(t('Time zone', 'Zeitzone'), t('Decides when a planner day begins and ends.', 'Bestimmt, wann ein Planertag beginnt und endet.'),
      html`<select id="setting-timeZone" name="timeZone">${raw(zones)}</select>${raw(deviceZone && deviceZone !== timeZone ?
        html`<button type="button" class="link small" data-use-device-zone="${deviceZone}">${t('Use ', 'Verwende ') + timeZoneLabel(deviceZone)}</button>` : '')}`, 'setting-timeZone'))}
    ${raw(settingRow(t('Day starts at', 'Tageswechsel um'), t('Until this time, completions count toward the previous day.', 'Bis zu dieser Uhrzeit zählt Erledigtes noch zum Vortag.'),
      html`<input id="setting-dayStart" name="dayStart" type="time" required value="${dayStart}">`, 'setting-dayStart'))}
    ${raw(settingRow(t('“Due soon”', '„Bald fällig“'), t('How many days before its due date an entry turns yellow (0: only on the day itself).', 'So viele Tage vor dem Fälligkeitstag wird ein Eintrag gelb (0: erst am Tag selbst).'),
      html`<div class="input-unit"><input id="setting-dueSoon" name="dueSoonDays" type="number" min="0" max="30" step="1" required value="${dueSoonDays}"><span>${t('days before', 'Tage vorher')}</span></div>`, 'setting-dueSoon'))}
    ${raw(settingRow(t('Delete completed tasks after', 'Erledigte Aufgaben löschen nach'), t('0 keeps them forever. Older ones are deleted right away.', '0 behält sie für immer. Ältere werden sofort gelöscht.'),
      html`<div class="input-unit"><input id="setting-taskRetentionDays" name="taskRetentionDays" type="number" min="0" max="3650" step="1" required value="${taskRetentionDays}"><span>${t('days', 'Tagen')}</span></div>`, 'setting-taskRetentionDays'))}
    <p class="form-status" role="status" hidden></p>
  </form>`;
  // Changes save right away, like the device settings.
  return settingsGroup('time', t('Day and time', 'Tag und Zeit'), form, { first: true }) + pages +
    settingsGroup('categories', t('Categories', 'Kategorien'), categoriesPanel(), { count: store.data.categories.length }) +
    settingsGroup('templates', t('Templates', 'Vorlagen'), templatesPanel(), { count: (store.data.templates ?? []).length });
}

function categoriesPanel() {
  if (!store.data) return html`<p class="hint">${t('Connect your workspace to manage categories.', 'Verbinde deinen Arbeitsbereich, um Kategorien zu verwalten.')}</p>`;
  const colorOptions = (selected) => CATEGORY_COLORS.map((color) => html`<button type="button" class="swatch small" role="radio" data-category-color="${color}" data-color="${color}" aria-checked="${color === selected}" aria-label="${color}" title="${color}"></button>`).join('');
  const editing = shown.categoryId && store.data.categories.find(({ id }) => id === shown.categoryId);
  const list = sortedCategories(store.data).map((category) => html`<li data-color="${category.color ?? 'slate'}">
      <span class="dot"></span><span class="category-name">${category.name}</span>
      <span class="count">${['tasks', 'routines', 'goals', 'events'].reduce((sum, list) => sum + store.data[list].filter((entry) => entry.categoryIds?.includes(category.id)).length, 0)}</span>
      <button type="button" class="icon-button" data-category-edit="${category.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + category.name}">${raw(icon('edit'))}</button>
      <button type="button" class="icon-button danger" data-category-delete="${category.id}" aria-label="${t('Delete ', 'Löschen: ') + category.name}">${raw(icon('remove'))}</button>
    </li>`).join('');
  return html`<form autocomplete="off" id="category-form" class="panel stack">
      <label class="field">${editing ? t('Rename category', 'Kategorie umbenennen') : t('New category', 'Neue Kategorie')}
        <input name="name" required maxlength="48" value="${editing?.name ?? ''}" placeholder="${t('e.g. Health', 'z. B. Gesundheit')}"></label>
      <div class="field"><span class="label">${t('Color', 'Farbe')}</span><div class="swatches" role="radiogroup">${raw(colorOptions(editing?.color ?? 'blue'))}</div></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(editing ? html`<button type="button" class="button ghost" data-category-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${editing ? t('Save', 'Speichern') : t('Add category', 'Kategorie anlegen')}</button></div>
    </form>
    ${raw(list ? '<ul class="category-list">' + list + '</ul>' :
      html`<p class="hint">${t('Create categories to group tasks, routines, goals and events.', 'Lege Kategorien an, um Aufgaben, Routinen, Ziele und Termine zu gruppieren.')}</p>`)}`;
}

const KIND_NAMES = () => ({ task: t('Task', 'Aufgabe'), routine: t('Routine', 'Routine'), goal: t('Goal', 'Ziel') });

function templatesPanel() {
  if (!store.data) return html`<p class="hint">${t('Connect your workspace to manage templates.', 'Verbinde deinen Arbeitsbereich, um Vorlagen zu verwalten.')}</p>`;
  const names = KIND_NAMES();
  const list = (store.data.templates ?? []).map((template) => html`<li>
      <span class="kind-icon ${template.kind}">${raw(icon(template.kind))}</span><span class="category-name">${template.name}</span>
      <span class="count">${names[template.kind]}</span>
      <button type="button" class="icon-button danger" data-template-delete="${template.id}" aria-label="${t('Delete template ', 'Vorlage löschen: ') + template.name}">${raw(icon('remove'))}</button>
    </li>`).join('');
  return html`<p class="hint">${t('Templates start new tasks, routines and goals with the same settings. Save one from the ⋯ menu of an entry; pick it when you create a new entry.',
    'Vorlagen starten neue Aufgaben, Routinen und Ziele mit denselben Einstellungen. Speichere sie im ⋯-Menü eines Eintrags und wähle sie beim Anlegen eines neuen Eintrags.')}</p>` +
    (list ? '<ul class="category-list template-list">' + list + '</ul>' : html`<p class="hint">${t('No templates yet.', 'Noch keine Vorlagen.')}</p>`);
}
