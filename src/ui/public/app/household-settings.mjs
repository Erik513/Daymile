/**
 * The "Household" section of the settings: categories (in the order of the shop, which sorts the
 * shopping list) and storage locations. Built like the planner categories: a form on top, the list below.
 */
import { confirmAction, notify } from './dialogs.mjs';
import { html, raw } from './format.mjs';
import { groupName } from './household-format.mjs';
import { changeHousehold, deleteHousehold, household, householdName, switchHousehold } from './household-store.mjs';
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
    hint: t('Where things are kept: the stock is grouped by them. A private location (lock) is only for you once you share the household, e.g. your room.',
      'Wo etwas liegt: danach ist der Vorrat gruppiert. Ein privater Lagerort (Schloss) ist nur für dich, sobald du den Haushalt teilst, z. B. dein Zimmer.'),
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
      ${raw(list === 'locations' ? html`<button type="button" class="icon-button lock-toggle" data-group-private="${group.private ? 'false' : 'true'}" data-list="${list}" data-id="${group.id}" aria-pressed="${Boolean(group.private)}" aria-label="${(group.private ? t('Private (only you): ', 'Privat (nur du): ') : t('Shared with the household: ', 'Für den ganzen Haushalt: ')) + name}" title="${group.private ? t('Private: only you will see it', 'Privat: nur du wirst ihn sehen') : t('Shared: everyone in the household will see it', 'Geteilt: alle im Haushalt werden ihn sehen')}">${raw(icon(group.private ? 'lock' : 'users'))}</button>` : '')}
      <button type="button" class="icon-button" data-group-edit data-list="${list}" data-id="${group.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + name}">${raw(icon('edit'))}</button>
      <button type="button" class="icon-button danger" data-group-delete data-list="${list}" data-id="${group.id}" aria-label="${t('Delete ', 'Löschen: ') + name}">${raw(icon('remove'))}</button>
    </li>`;
  }).join('');
  return html`<p class="hint">${text.hint}</p>
    <form autocomplete="off" class="panel stack" data-household-group-form="${list}">
      <label class="field">${current ? text.rename : text.add}
        <input name="name" required maxlength="48" autocomplete="off" value="${current ? groupName(current) : ''}" placeholder="${text.placeholder}"></label>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(current ? html`<button type="button" class="button ghost" data-group-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${current ? t('Save', 'Speichern') : text.create}</button></div>
    </form>
    ${raw(rows ? '<ul class="category-list group-list">' + rows + '</ul>' : '')}`;
}

/** The households of this browser: the open one can be renamed; others can be opened or deleted. */
function householdsSection(data) {
  const rows = household.list.map(({ key, name, active }) => html`<li>
      <span class="kind-icon box">${raw(icon('home'))}</span><span class="category-name">${householdName(name)}</span>
      ${raw(active ? html`<span class="badge">${t('Open', 'Geöffnet')}</span>` : html`<button type="button" class="button ghost small" data-household-open="${key}">${t('Open', 'Öffnen')}</button>`)}
      <button type="button" class="icon-button danger" data-household-delete="${key}" aria-label="${t('Delete ', 'Löschen: ') + householdName(name)}"${raw(household.list.length < 2 ? ' disabled' : '')}>${raw(icon('remove'))}</button>
    </li>`).join('');
  return html`<p class="hint">${t('Categories and locations below belong to the open household. Add a household from the household button on the shopping list or stock.',
      'Kategorien und Lagerorte unten gehören zum geöffneten Haushalt. Einen Haushalt legst du über die Haushalt-Schaltfläche auf der Einkaufsliste oder im Vorrat an.')}</p>
    <form autocomplete="off" class="panel stack" data-household-name-form>
      <label class="field">${t('Name of the open household', 'Name des geöffneten Haushalts')}<input name="name" required maxlength="40" autocomplete="off" value="${householdName(data.name)}"></label>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer"><button type="submit" class="button primary">${t('Rename', 'Umbenennen')}</button></div>
    </form>
    <ul class="category-list group-list">${raw(rows)}</ul>`;
}

/** The panel, made of groups that fold (`group` from the settings: key, title, body, options). */
export function householdPanel(group) {
  const data = household.data;
  if (!data) return html`<p class="hint">${household.loadError ?? t('The household is loading …', 'Der Haushalt wird geladen …')}</p>`;
  const text = LISTS();
  return group('households', t('Households', 'Haushalte'), householdsSection(data), { count: household.list.length, first: true }) +
    group('categories', text.categories.title, groupSection(data, 'categories'), { count: data.categories.length }) +
    group('locations', text.locations.title, groupSection(data, 'locations'), { count: data.locations.length });
}

/** Clicks in the panel; returns true when it handled one. `rerender` draws the panel again. */
export function householdSettingsClick(target, rerender) {
  const { list, id, groupMove, groupPrivate, householdOpen, householdDelete } = target.dataset;
  if (groupPrivate) {
    changeHousehold({ action: 'setGroupPrivate', list, id, private: groupPrivate === 'true' }, true)
      .then(() => notify(groupPrivate === 'true' ? t('Private: only for you', 'Privat: nur für dich') : t('Shared with the household', 'Für den ganzen Haushalt')))
      .catch((error) => notify(error.message, 'error'));
    return true;
  }
  if (householdOpen) {
    editing = undefined;
    switchHousehold(householdOpen).then(() => notify(t('Household opened', 'Haushalt geöffnet')));
    return true;
  }
  if (householdDelete) {
    const entry = household.list.find(({ key }) => key === householdDelete);
    if (!entry) return true;
    confirmAction({
      apply: () => deleteHousehold(householdDelete),
      title: t('Delete household?', 'Haushalt löschen?'),
      text: t('“' + householdName(entry.name) + '” with its shopping list and stock will be deleted for good.', '„' + householdName(entry.name) + '“ wird mit Einkaufsliste und Vorrat endgültig gelöscht.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Household deleted', 'Haushalt gelöscht')
    });
    return true;
  }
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
  if ('householdNameForm' in form.dataset) {
    const errorText = form.querySelector('.form-error');
    errorText.hidden = true;
    const input = form.elements.name;
    // An untouched default name shown in English stays the stored one.
    if (input.value === input.defaultValue) return true;
    try {
      if (await changeHousehold({ action: 'renameHousehold', name: input.value }, true)) notify(t('Household renamed', 'Haushalt umbenannt'));
    } catch (error) {
      errorText.textContent = error.message;
      errorText.hidden = false;
    }
    return true;
  }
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
