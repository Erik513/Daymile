/**
 * The household menu, opened from the household button on the shopping list and the stock: switch,
 * add, rename and delete households, and keep the categories (in the order of the shop, which sorts
 * the shopping list) and storage locations of the open one. Groups that fold, as in the settings.
 */
import { confirmAction, notify, showError } from '../ui/dialogs.mjs';
import { flag, foldingGroup, html, raw } from '../core/format.mjs';
import { groupName } from './household-format.mjs';
import { changeHousehold, createHousehold, deleteHousehold, household, householdName, switchHousehold } from './household-store.mjs';
import { memberName } from './household-people.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

const menu = document.querySelector('#household-menu');
const body = menu.querySelector('.dialog-body');
/** Which groups are open; untouched, only the households. */
const groupState = new Map();

/** The group being renamed: `{ list, id }`. */
let editing;
/** The person being renamed (id). */
let editingPerson;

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

/** The people of the household: what is for whom (shopping list, stock) refers to them. Everyone is the default. */
function peopleSection(data) {
  const current = data.members.find(({ id }) => id === editingPerson);
  const rows = data.members.map((member) => {
    const name = memberName(member);
    const count = data.articles.filter((article) => article.forIds?.includes(member.id)).length;
    return html`<li>
      <span class="category-name">${name}${raw(member.role === 'owner' ? html` <span class="optional">${t('owner', 'Besitzer')}</span>` : '')}</span>
      <span class="count" title="${t('Articles that are for them', 'Artikel, die für sie sind')}">${count}</span>
      <span class="group-actions">
        <button type="button" class="icon-button" data-person-edit="${member.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + name}">${raw(icon('edit'))}</button>
        <button type="button" class="icon-button danger" data-person-delete="${member.id}" aria-label="${t('Remove ', 'Entfernen: ') + name}"${flag('disabled', member.role === 'owner')}>${raw(icon('remove'))}</button></span>
    </li>`;
  }).join('');
  return html`<p class="hint">${t('Who things are for. On the shopping list and in the stock you can filter by person; what is for no one in particular stays for everyone.',
    'Für wen Dinge sind. In Einkaufsliste und Vorrat kannst du nach Person filtern; was für niemand Bestimmten ist, bleibt für alle.')}</p>
    <form autocomplete="off" class="panel stack" data-household-person-form>
      <label class="field">${current ? t('Rename person', 'Person umbenennen') : t('New person', 'Neue Person')}
        <input name="name" required maxlength="40" autocomplete="off" value="${current ? memberName(current) : ''}" placeholder="${t('e.g. Anna', 'z. B. Anna')}"></label>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(current ? html`<button type="button" class="button ghost" data-person-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${current ? t('Save', 'Speichern') : t('Add person', 'Person anlegen')}</button></div>
    </form>
    <ul class="category-list group-list">${raw(rows)}</ul>`;
}

function groupSection(data, list) {
  const text = LISTS()[list];
  const groups = data[list];
  const current = editing?.list === list ? groups.find(({ id }) => id === editing.id) : undefined;
  const rows = groups.map((group, index) => {
    const name = groupName(group);
    return html`<li>
      <span class="category-name">${name}</span>
      <span class="count">${data.articles.filter((article) => article[text.key] === group.id || (text.key === 'locationId' && article.otherLocationId === group.id)).length}</span>
      <span class="group-actions">
        <button type="button" class="icon-button" data-group-move="-1" data-list="${list}" data-id="${group.id}" aria-label="${t('Move up: ', 'Nach oben: ') + name}"${flag('disabled', index === 0)}>${raw(icon('up'))}</button>
        <button type="button" class="icon-button" data-group-move="1" data-list="${list}" data-id="${group.id}" aria-label="${t('Move down: ', 'Nach unten: ') + name}"${flag('disabled', index === groups.length - 1)}>${raw(icon('down'))}</button>
        ${raw(list === 'locations' ? html`<button type="button" class="icon-button lock-toggle" data-group-private="${group.private ? 'false' : 'true'}" data-list="${list}" data-id="${group.id}" aria-pressed="${Boolean(group.private)}" aria-label="${(group.private ? t('Private (only you): ', 'Privat (nur du): ') : t('Shared with the household: ', 'Für den ganzen Haushalt: ')) + name}" title="${group.private ? t('Private: only you will see it', 'Privat: nur du wirst ihn sehen') : t('Shared: everyone in the household will see it', 'Geteilt: alle im Haushalt werden ihn sehen')}">${raw(icon(group.private ? 'lock' : 'users'))}</button>` : '')}
        <button type="button" class="icon-button" data-group-edit data-list="${list}" data-id="${group.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + name}">${raw(icon('edit'))}</button>
        <button type="button" class="icon-button danger" data-group-delete data-list="${list}" data-id="${group.id}" aria-label="${t('Delete ', 'Löschen: ') + name}">${raw(icon('remove'))}</button></span>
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

/** The households of this browser: a tap opens one; the open one can be renamed, the others deleted; a new one below. */
function householdsSection(data) {
  const rows = household.list.map(({ key, name, active }) => html`<li>
      <button type="button" class="household-choice" data-household-open="${key}" aria-pressed="${active}">${raw(icon('home'))}<span>${householdName(name)}</span>${raw(active ? icon('check') : '')}</button>
      <button type="button" class="icon-button danger" data-household-delete="${key}" aria-label="${t('Delete ', 'Löschen: ') + householdName(name)}"${flag('disabled', household.list.length < 2)}>${raw(icon('remove'))}</button>
    </li>`).join('');
  return html`<ul class="household-choices">${raw(rows)}</ul>
    <form autocomplete="off" class="panel stack" data-household-name-form>
      <label class="field">${t('Name of the open household', 'Name des geöffneten Haushalts')}<input name="name" required maxlength="40" autocomplete="off" value="${householdName(data.name)}"></label>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer"><button type="submit" class="button secondary">${t('Rename', 'Umbenennen')}</button></div>
    </form>
    <form autocomplete="off" class="panel stack" data-household-new-form>
      <label class="field">${t('New household', 'Neuer Haushalt')}<input name="name" required maxlength="40" autocomplete="off" placeholder="${t('e.g. Holiday flat', 'z. B. Ferienwohnung')}"></label>
      <p class="hint">${t('It starts with the usual basic stock, all at 0. Remove what you do not need under “Set targets”.',
        'Er startet mit der üblichen Grundausstattung, alles auf 0. Was du nicht brauchst, entfernst du unter „Soll festlegen“.')}</p>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer"><button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Add household', 'Haushalt anlegen')}</span></button></div>
    </form>`;
}

const group = (key, title, content, count) => foldingGroup('household/' + key, title, content, { count, open: groupState.get('household/' + key) ?? key === 'households' });

function render() {
  for (const details of body.querySelectorAll('[data-group]')) groupState.set(details.dataset.group, details.open);
  const data = household.data;
  if (!data) {
    body.innerHTML = html`<p class="hint">${household.loadError ?? t('The household is loading …', 'Der Haushalt wird geladen …')}</p>`;
    return;
  }
  const text = LISTS();
  body.innerHTML = group('households', t('Households', 'Haushalte'), householdsSection(data), household.list.length) +
    group('people', t('People', 'Personen'), peopleSection(data), data.members.length) +
    group('categories', text.categories.title, groupSection(data, 'categories'), data.categories.length) +
    group('locations', text.locations.title, groupSection(data, 'locations'), data.locations.length);
}

export function openHouseholdMenu(openGroup) {
  if (typeof openGroup === 'string') groupState.set('household/' + openGroup, true);
  editing = undefined;
  editingPerson = undefined;
  render();
  menu.showModal();
}

/** Keeps the menu in step with the data (another tab, an undo), never while a name is being typed. */
export function renderHouseholdMenu() {
  if (menu.open && !body.contains(document.activeElement?.closest('form'))) render();
}

menu.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { list, id, groupMove, groupPrivate, householdOpen, householdDelete, personEdit, personDelete } = target.dataset;
  if (personEdit !== undefined) {
    editingPerson = personEdit;
    render();
    menu.querySelector('[data-household-person-form] [name="name"]')?.select();
    return;
  }
  if ('personCancel' in target.dataset) {
    editingPerson = undefined;
    render();
    return;
  }
  if (personDelete) {
    const person = household.data?.members.find((member) => member.id === personDelete);
    if (!person) return;
    confirmAction({
      apply: () => changeHousehold({ action: 'removeMember', id: personDelete }, true),
      title: t('Remove person?', 'Person entfernen?'),
      text: t('“' + memberName(person) + '” is removed. What was only for them is for everyone again.', '„' + memberName(person) + '“ wird entfernt. Was nur für sie war, ist danach wieder für alle.'),
      confirmLabel: t('Remove', 'Entfernen'),
      done: t('Person removed', 'Person entfernt')
    });
    return;
  }
  if (groupPrivate) {
    changeHousehold({ action: 'setGroupPrivate', list, id, private: groupPrivate === 'true' }, true)
      .then(() => notify(groupPrivate === 'true' ? t('Private: only for you', 'Privat: nur für dich') : t('Shared with the household', 'Für den ganzen Haushalt')))
      .catch((error) => notify(error.message, 'error'));
    return;
  }
  if (householdOpen) {
    editing = undefined;
    if (household.list.find(({ key }) => key === householdOpen)?.active) menu.close();
    else switchHousehold(householdOpen)
      .then(() => { menu.close(); notify(t('Household opened', 'Haushalt geöffnet')); })
      .catch((error) => notify(error.message, 'error'));
    return;
  }
  if (householdDelete) {
    const entry = household.list.find(({ key }) => key === householdDelete);
    if (!entry) return;
    confirmAction({
      apply: () => deleteHousehold(householdDelete),
      title: t('Delete household?', 'Haushalt löschen?'),
      text: t('“' + householdName(entry.name) + '” with its shopping list and stock will be deleted for good.', '„' + householdName(entry.name) + '“ wird mit Einkaufsliste und Vorrat endgültig gelöscht.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Household deleted', 'Haushalt gelöscht')
    });
    return;
  }
  if (groupMove) {
    changeHousehold({ action: 'moveGroup', list, id, direction: Number(groupMove) }, true).catch((error) => notify(error.message, 'error'));
    return;
  }
  if ('groupEdit' in target.dataset) {
    editing = { list, id };
    render();
    target.ownerDocument.querySelector(`[data-household-group-form="${list}"] [name="name"]`)?.select();
    return;
  }
  if ('groupCancel' in target.dataset) {
    editing = undefined;
    render();
    return;
  }
  if ('groupDelete' in target.dataset) {
    const group = household.data?.[list].find((entry) => entry.id === id);
    if (!group) return;
    const text = LISTS()[list];
    confirmAction({
      apply: () => changeHousehold({ action: 'deleteGroup', list, id }, true),
      title: text.deleteTitle, text: text.deleteText(groupName(group)),
      confirmLabel: t('Delete', 'Löschen'),
      done: list === 'categories' ? t('Category deleted', 'Kategorie gelöscht') : t('Storage location deleted', 'Lagerort gelöscht')
    });
    return;
  }
});

menu.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if ('householdNewForm' in form.dataset) {
    const errorText = form.querySelector('.form-error');
    errorText.hidden = true;
    try {
      await createHousehold(form.elements.name.value);
      menu.close();
      notify(t('Household added', 'Haushalt angelegt'));
    } catch (error) {
      showError(errorText, error);
    }
    return;
  }
  if ('householdNameForm' in form.dataset) {
    const errorText = form.querySelector('.form-error');
    errorText.hidden = true;
    const input = form.elements.name;
    // An untouched default name shown in English stays the stored one.
    if (input.value === input.defaultValue) return;
    try {
      if (await changeHousehold({ action: 'renameHousehold', name: input.value }, true)) notify(t('Household renamed', 'Haushalt umbenannt'));
    } catch (error) {
      showError(errorText, error);
    }
    return;
  }
  if ('householdPersonForm' in form.dataset) {
    const errorText = form.querySelector('.form-error');
    errorText.hidden = true;
    const renaming = editingPerson;
    try {
      if (await changeHousehold({ action: renaming ? 'renameMember' : 'addMember', ...(renaming ? { id: renaming } : {}), name: form.elements.name.value }, true)) {
        notify(renaming ? t('Saved', 'Gespeichert') : t('Person added', 'Person angelegt'));
        editingPerson = undefined;
        render();
        menu.querySelector('[data-household-person-form] [name="name"]')?.focus();
      }
    } catch (error) {
      showError(errorText, error);
    }
    return;
  }
  const list = form.dataset.householdGroupForm;
  if (!list) return;
  const errorText = form.querySelector('.form-error');
  errorText.hidden = true;
  const renaming = editing?.list === list ? editing.id : undefined;
  try {
    if (await changeHousehold({ action: 'saveGroup', list, ...(renaming ? { id: renaming } : {}), name: form.elements.name.value }, true)) {
      notify(renaming ? t('Saved', 'Gespeichert') : list === 'categories' ? t('Category added', 'Kategorie angelegt') : t('Storage location added', 'Lagerort angelegt'));
      editing = undefined;
      render();
      form.ownerDocument.querySelector(`[data-household-group-form="${list}"] [name="name"]`)?.focus();
    }
  } catch (error) {
    showError(errorText, error);
  }
});
