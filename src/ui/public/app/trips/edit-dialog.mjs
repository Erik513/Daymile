/** The window of one list entry or packing category: rename, move, delete. */
import { newId } from '../../../../model/shared/ids.mjs';
import { flag, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { packing } from './lists.mjs';
import { categoryName, findItem, itemTitle, withUndo } from './names.mjs';
import { activeTrip, changeTrips } from './trips-store.mjs';
import { notify, showError } from '../ui/dialogs.mjs';

/* ----- The dialog of an entry or a packing category ----- */

export const editDialog = document.querySelector('#trip-edit');
const editForm = editDialog.querySelector('form');
const editError = editDialog.querySelector('#trip-edit-error');
const deleteButton = editDialog.querySelector('#trip-edit-delete');
/** What the dialog edits: `{ type: 'item', list, id }` or `{ type: 'category', id }` (no id: a new category). */
let editing;

function moveButtons(index, count) {
  return html`<div class="button-row trip-move"><button type="button" class="button ghost small" data-trip-move="-1"${flag('disabled', index === 0)}>${raw(icon('up'))}<span>${t('Up', 'Nach oben')}</span></button>
    <button type="button" class="button ghost small" data-trip-move="1"${flag('disabled', index === count - 1)}>${raw(icon('down'))}<span>${t('Down', 'Nach unten')}</span></button></div>`;
}

export function renderEditDialog() {
  const trip = activeTrip();
  editError.hidden = true;
  if (!trip || !editing) {
    if (editDialog.open) editDialog.close();
    return false;
  }
  const fields = editDialog.querySelector('#trip-edit-fields');
  const title = editDialog.querySelector('#trip-edit-title');
  if (editing.type === 'item') {
    const found = findItem(trip, editing.list, editing.id);
    if (!found) {
      if (editDialog.open) editDialog.close();
      return false;
    }
    const { item, category, items, index } = found;
    title.textContent = t('Edit entry', 'Eintrag bearbeiten');
    fields.innerHTML = html`<label class="field">${t('Entry', 'Eintrag')}<input name="title" required maxlength="200" autocomplete="off" value="${itemTitle(item)}"></label>
      ${raw(editing.list === 'packing' ? html`<div class="grid-2"><label class="field">${t('Quantity', 'Anzahl')} <span class="optional">${t('optional', 'optional')}</span><input name="quantity" maxlength="12" autocomplete="off" value="${item.quantity ?? ''}" placeholder="${t('e.g. 3', 'z. B. 3')}"></label>
        <label class="field">${t('Category', 'Kategorie')}<select name="categoryId">${raw(trip.packing.map((other) => html`<option value="${other.id}"${flag('selected', other === category)}>${categoryName(other)}</option>`).join(''))}</select></label></div>` : '')}
      ${raw(moveButtons(index, items.length))}`;
    deleteButton.hidden = false;
  } else {
    const index = trip.packing.findIndex(({ id }) => id === editing.id);
    const category = trip.packing[index];
    if (editing.id && !category) {
      if (editDialog.open) editDialog.close();
      return false;
    }
    title.textContent = category ? t('Edit category', 'Kategorie bearbeiten') : t('New category', 'Neue Kategorie');
    fields.innerHTML = html`<label class="field">${t('Name', 'Name')}<input name="name" required maxlength="60" autocomplete="off" value="${category ? categoryName(category) : ''}" placeholder="${t('e.g. Beach', 'z. B. Strand')}"></label>
      ${raw(category ? html`<p class="hint">${category.items.length ? t('Deleting it also deletes its ' + category.items.length + ' entries.', 'Beim Löschen gehen auch ihre ' + category.items.length + ' Einträge.') : ''}</p>` + moveButtons(index, trip.packing.length) : '')}`;
    deleteButton.hidden = !category;
  }
  return true;
}

export function openEdit(target) {
  editing = target;
  if (!renderEditDialog()) return;
  editDialog.showModal();
  if (target.type === 'category' && !target.id) editDialog.querySelector('input')?.focus();
  else document.activeElement?.blur?.();
}

editForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const trip = activeTrip();
  if (!trip || !editing) return;
  const { elements } = editForm;
  try {
    let command;
    if (editing.type === 'item') {
      const fields = { title: elements.title.value };
      if (editing.list === 'packing') Object.assign(fields, { quantity: elements.quantity.value, categoryId: elements.categoryId.value });
      // An untouched suggestion keeps its key (and so its English name) when only the quantity changes.
      const found = findItem(trip, editing.list, editing.id);
      if (found && itemTitle(found.item) === fields.title.trim()) delete fields.title;
      command = { action: 'updateItem', tripId: trip.id, list: editing.list, itemId: editing.id, fields };
    } else if (editing.id) {
      const category = trip.packing.find(({ id }) => id === editing.id);
      if (category && categoryName(category) === elements.name.value.trim()) {
        editDialog.close();
        return;
      }
      command = { action: 'renameCategory', tripId: trip.id, categoryId: editing.id, name: elements.name.value };
    } else {
      const id = newId();
      command = { action: 'addCategory', tripId: trip.id, id, name: elements.name.value };
      packing.categoryId = id;
    }
    if (await changeTrips(command, true)) {
      editDialog.close();
      notify(command.action === 'addCategory' ? t('Category added', 'Kategorie angelegt') : t('Saved', 'Gespeichert'));
    }
  } catch (error) {
    showError(editError, error);
  }
});

editDialog.addEventListener('click', async (event) => {
  const trip = activeTrip();
  if (!trip || !editing) return;
  const moveButton = event.target.closest('[data-trip-move]');
  try {
    if (moveButton) {
      const direction = Number(moveButton.dataset.tripMove);
      await changeTrips(editing.type === 'item' ? { action: 'moveItem', tripId: trip.id, list: editing.list, itemId: editing.id, direction } :
        { action: 'moveCategory', tripId: trip.id, categoryId: editing.id, direction }, true);
      renderEditDialog();
      return;
    }
    if (event.target.closest('#trip-edit-delete')) {
      if (editing.type === 'item') {
        const found = findItem(trip, editing.list, editing.id);
        const name = found ? itemTitle(found.item) : '';
        editDialog.close();
        await withUndo(trip, { action: 'removeItem', tripId: trip.id, list: editing.list, itemId: editing.id }, t('“' + name + '” removed', '„' + name + '“ entfernt'));
      } else {
        const category = trip.packing.find(({ id }) => id === editing.id);
        editDialog.close();
        if (category) await withUndo(trip, { action: 'removeCategory', tripId: trip.id, categoryId: category.id }, t('“' + categoryName(category) + '” deleted', '„' + categoryName(category) + '“ gelöscht'));
      }
    }
  } catch (error) {
    notify(error.message, 'error');
  }
});
