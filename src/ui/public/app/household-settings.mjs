/**
 * The "Household" section of the settings: categories (in the order of the shop, which sorts the
 * shopping list) and storage locations. Built like the planner categories: a form on top, the list below.
 */
import { confirmAction, notify } from './dialogs.mjs';
import { html, raw } from './format.mjs';
import { groupName } from './household-format.mjs';
import { changeHousehold, household } from './household-store.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';

/** The group being renamed: `{ list, id }`. */
let editing;
export const stopHouseholdEditing = () => { editing = undefined; };

const LISTS = () => ({
  categories: {
    title: t('Categories', 'Kategorien'),
    hint: t('In the order of your shop: the shopping list follows it.', 'In der Reihenfolge deines Ladens: so ist die Einkaufsliste sortiert.'),
    add: t('New category', 'Neue Kategorie'), rename: t('Rename category', 'Kategorie umbenennen'), create: t('Add category', 'Kategorie anlegen'),
    placeholder: t('e.g. Organic shop', 'z. B. Bioladen'), key: 'categoryId',
    deleteTitle: t('Delete category?', 'Kategorie löschen?'),
    deleteText: (name) => t('“' + name + '” will be deleted. Its articles stay, without a category.', '„' + name + '“ wird gelöscht. Die Artikel bleiben ohne Kategorie erhalten.')
  },
  locations: {
    title: t('Storage locations', 'Lagerorte'),
    hint: t('Where things are kept at home: the stock is grouped by them.', 'Wo zu Hause etwas liegt: danach ist der Vorrat gruppiert.'),
    add: t('New storage location', 'Neuer Lagerort'), rename: t('Rename storage location', 'Lagerort umbenennen'), create: t('Add location', 'Lagerort anlegen'),
    placeholder: t('e.g. Garage', 'z. B. Garage'), key: 'locationId',
    deleteTitle: t('Delete storage location?', 'Lagerort löschen?'),
    deleteText: (name) => t('“' + name + '” will be deleted. Its articles stay, without a location.', '„' + name + '“ wird gelöscht. Die Artikel bleiben ohne Lagerort erhalten.')
  }
});

function groupSection(data, list) {
  const text = LISTS()[list];
  const groups = data[list];
  const current = editing?.list === list ? groups.find(({ id }) => id === editing.id) : undefined;
  const rows = groups.map((group, index) => {
    const name = groupName(group);
    return html`<li>
      <span class="category-name">${name}</span>
      <span class="count">${data.articles.filter((article) => article[text.key] === group.id).length}</span>
      <button type="button" class="icon-button" data-group-move="-1" data-list="${list}" data-id="${group.id}" aria-label="${t('Move up: ', 'Nach oben: ') + name}"${raw(index === 0 ? ' disabled' : '')}>${raw(icon('up'))}</button>
      <button type="button" class="icon-button" data-group-move="1" data-list="${list}" data-id="${group.id}" aria-label="${t('Move down: ', 'Nach unten: ') + name}"${raw(index === groups.length - 1 ? ' disabled' : '')}>${raw(icon('down'))}</button>
      <button type="button" class="icon-button" data-group-edit data-list="${list}" data-id="${group.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + name}">${raw(icon('edit'))}</button>
      <button type="button" class="icon-button danger" data-group-delete data-list="${list}" data-id="${group.id}" aria-label="${t('Delete ', 'Löschen: ') + name}">${raw(icon('remove'))}</button>
    </li>`;
  }).join('');
  return html`<h3 class="settings-subhead">${text.title}</h3><p class="hint">${text.hint}</p>
    <form class="panel stack" data-household-group-form="${list}">
      <label class="field">${current ? text.rename : text.add}
        <input name="name" required maxlength="48" autocomplete="off" value="${current ? groupName(current) : ''}" placeholder="${text.placeholder}"></label>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(current ? html`<button type="button" class="button ghost" data-group-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${current ? t('Save', 'Speichern') : text.create}</button></div>
    </form>
    ${raw(rows ? '<ul class="category-list group-list">' + rows + '</ul>' : '')}`;
}

export function householdPanel() {
  const data = household.data;
  if (!data) return html`<p class="hint">${household.loadError ?? t('The household is loading …', 'Der Haushalt wird geladen …')}</p>`;
  return html`<p class="scope-note">${raw(icon('info'))}${t('Saved with your household data.', 'Wird mit deinen Haushaltsdaten gespeichert.')}</p>` +
    groupSection(data, 'categories') + groupSection(data, 'locations');
}

/** Clicks in the panel; returns true when it handled one. `rerender` draws the panel again. */
export function householdSettingsClick(target, rerender) {
  const { list, id, groupMove } = target.dataset;
  if (groupMove) {
    changeHousehold({ action: 'moveGroup', list, id, direction: Number(groupMove) }, true).catch((error) => notify(error.message, 'error'));
    return true;
  }
  if ('groupEdit' in target.dataset) {
    editing = { list, id };
    rerender();
    target.ownerDocument.querySelector(`[data-household-group-form="${list}"] [name="name"]`)?.select();
    return true;
  }
  if ('groupCancel' in target.dataset) {
    editing = undefined;
    rerender();
    return true;
  }
  if ('groupDelete' in target.dataset) {
    const group = household.data?.[list].find((entry) => entry.id === id);
    if (!group) return true;
    const text = LISTS()[list];
    confirmAction({
      apply: () => changeHousehold({ action: 'deleteGroup', list, id }, true),
      title: text.deleteTitle, text: text.deleteText(groupName(group)),
      confirmLabel: t('Delete', 'Löschen'),
      done: list === 'categories' ? t('Category deleted', 'Kategorie gelöscht') : t('Storage location deleted', 'Lagerort gelöscht')
    });
    return true;
  }
  return false;
}

/** Saves the form of a category or location; returns false for other forms. */
export async function submitHouseholdSettings(form, rerender) {
  const list = form.dataset.householdGroupForm;
  if (!list) return false;
  const errorText = form.querySelector('.form-error');
  errorText.hidden = true;
  const renaming = editing?.list === list ? editing.id : undefined;
  try {
    if (await changeHousehold({ action: 'saveGroup', list, ...(renaming ? { id: renaming } : {}), name: form.elements.name.value }, true)) {
      notify(renaming ? t('Saved', 'Gespeichert') : list === 'categories' ? t('Category added', 'Kategorie angelegt') : t('Storage location added', 'Lagerort angelegt'));
      editing = undefined;
      rerender();
      form.ownerDocument.querySelector(`[data-household-group-form="${list}"] [name="name"]`)?.focus();
    }
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
  }
  return true;
}
