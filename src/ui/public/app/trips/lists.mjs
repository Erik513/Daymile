/** The lists of a trip: to-dos, shopping and the packing list by category. */
import { flag, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { categoryName, itemTitle, LIST_TITLES } from './names.mjs';
import { checkButton, input, isOpen } from './parts.mjs';
import { cardHead, countBadge, emptyState } from '../ui/blocks.mjs';

/* ----- Lists: to-dos, shopping, packing ----- */

function itemRow(list, item) {
  const title = itemTitle(item);
  return html`<li class="row trip-row${raw(item.done ? ' is-done' : '')}">
    ${raw(checkButton('trip-check', item.done, title, html`data-list="${list}" data-id="${item.id}"`))}
    <div class="row-body"><button type="button" class="entry-title opens" data-action="trip-item-edit" data-list="${list}" data-id="${item.id}" aria-haspopup="dialog"><span>${title}</span></button></div>
    <span class="shopping-amount">${item.quantity ?? ''}</span>
    <button type="button" class="icon-button" data-action="trip-item-edit" data-list="${list}" data-id="${item.id}" aria-haspopup="dialog" aria-label="${t('Edit ', 'Bearbeiten: ') + title}">${raw(icon('more'))}</button>
  </li>`;
}

const counted = (items) => items.filter((item) => item.done).length + '/' + items.length;

function addForm(list, placeholder, extra = '') {
  return html`<form autocomplete="off" class="shopping-add trip-add-form${raw(extra ? ' has-select' : '')}" data-trip-form="add" data-list="${list}">
    <label class="sr-only" for="trip-add-${list}">${t('Add to ', 'Hinzufügen zu ') + LIST_TITLES()[list]}</label>
    <input id="trip-add-${list}" name="title" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="${placeholder}">
    ${raw(extra)}
    <button type="submit" class="button primary" aria-label="${t('Add', 'Hinzufügen')}">${raw(icon('plus'))}<span>${t('Add', 'Hinzufügen')}</span></button>
  </form>`;
}

const clearButton = (list, count) => count ? html`<button type="button" class="button ghost small" data-action="trip-clear" data-list="${list}" aria-label="${t('Empty the list: ', 'Liste leeren: ') + LIST_TITLES()[list]}" title="${t('Empty the list', 'Liste leeren')}">${raw(icon('remove'))}<span>${t('Empty', 'Leeren')}</span></button>` : '';

function simpleList(trip, list) {
  const items = trip[list];
  const [iconName, placeholder, emptyText] = list === 'todos' ?
    ['task', t('e.g. book the hotel', 'z. B. Hotel buchen'), t('Nothing to do yet. What has to be done before you leave?', 'Noch nichts zu tun. Was muss vor der Abfahrt erledigt werden?')] :
    ['cart', t('e.g. sun cream', 'z. B. Sonnencreme'), t('Nothing to buy yet.', 'Noch nichts zu kaufen.')];
  return html`<section class="card list-card trip-list">
    ${raw(cardHead({ tone: 'trip', iconName, title: LIST_TITLES()[list], note: countBadge(counted(items)), tools: html`
      <div class="card-actions">${raw(clearButton(list, items.length))}</div>` }))}
    ${raw(addForm(list, placeholder))}
    ${raw(items.length ? '<ul class="rows">' + items.map((item) => itemRow(list, item)).join('') + '</ul>' : emptyState(iconName, emptyText))}
  </section>`;
}

export const listsPage = (trip) => simpleList(trip, 'todos') + simpleList(trip, 'shopping');

/** The packing category chosen last for quick input, so several things go into the same one. */
/** The category the quick input of the packing list adds to. */
export const packing = { categoryId: '' };

/** A packing entry edited right in the list: name and quantity are fields, the buttons move it or delete it. */
function packingRow(trip, category, item, index) {
  const title = itemTitle(item);
  const base = { kind: 'item', journey: 'packing', leg: item.id };
  const move = (direction, symbol, label, disabled) => html`<button type="button" class="icon-button" data-action="trip-item-move" data-id="${item.id}" data-direction="${direction}" aria-label="${label + title}"${flag('disabled', disabled)}>${raw(icon(symbol))}</button>`;
  return html`<li class="row trip-row packing-row${raw(item.done ? ' is-done' : '')}">
    ${raw(checkButton('trip-check', item.done, title, html`data-list="packing" data-id="${item.id}"`))}
    <div class="packing-fields">
      ${raw(input({ ...base, name: 'title', value: title, label: t('Name of the entry', 'Name des Eintrags'), extra: ' maxlength="200" enterkeyhint="done"' }))}
      ${raw(input({ ...base, name: 'quantity', value: item.quantity ?? '', label: t('Quantity of ', 'Anzahl von ') + title, placeholder: t('Qty', 'Anz.'), extra: ' maxlength="12" enterkeyhint="done"' }))}
    </div>
    <div class="packing-tools">
      <label class="select-field compact"><span class="sr-only">${t('Category of ', 'Kategorie von ') + title}</span><select data-trip-input="item" data-name="categoryId" data-journey="packing" data-leg="${item.id}" aria-label="${t('Move to category: ', 'In Kategorie verschieben: ') + title}">${raw(trip.packing.map((other) =>
        html`<option value="${other.id}"${flag('selected', other === category)}>${categoryName(other)}</option>`).join(''))}</select></label>
      ${raw(move(-1, 'up', t('Move up: ', 'Nach oben: '), index === 0))}${raw(move(1, 'down', t('Move down: ', 'Nach unten: '), index === category.items.length - 1))}
      <button type="button" class="icon-button danger" data-action="trip-item-delete" data-id="${item.id}" aria-label="${t('Delete ', 'Löschen: ') + title}">${raw(icon('remove'))}</button>
    </div>
  </li>`;
}

export function packingPage(trip) {
  const items = trip.packing.flatMap((category) => category.items);
  const empty = !items.length;
  if (!trip.packing.some(({ id }) => id === packing.categoryId)) packing.categoryId = trip.packing[0]?.id ?? '';
  const select = trip.packing.length ? html`<label class="select-field compact"><span class="sr-only">${t('Category', 'Kategorie')}</span><select name="categoryId">${raw(trip.packing.map((category) =>
    html`<option value="${category.id}"${flag('selected', category.id === packing.categoryId)}>${categoryName(category)}</option>`).join(''))}</select></label>` : '';
  // Each category folds (open unless folded); its head also holds the way to rename or delete it.
  const groups = trip.packing.map((category) => html`<details class="trip-category" data-trip-fold="cat-${category.id}"${flag('open', isOpen('cat-' + category.id))}>
      <summary class="shopping-group trip-group"><span class="trip-group-name">${categoryName(category)}</span><span class="count">${counted(category.items)}</span>
        <button type="button" class="icon-button" data-action="trip-category-edit" data-id="${category.id}" aria-haspopup="dialog" aria-label="${t('Rename or delete category ', 'Kategorie umbenennen oder löschen: ') + categoryName(category)}">${raw(icon('edit'))}</button></summary>
      ${raw(category.items.length ? '<ul class="rows">' + category.items.map((item, index) => packingRow(trip, category, item, index)).join('') + '</ul>' : html`<p class="hint trip-empty">${t('Nothing in here yet.', 'Hier ist noch nichts drin.')}</p>`)}</details>`).join('');
  return html`<section class="card list-card trip-list trip-packing">
    ${raw(cardHead({ tone: 'trip', iconName: 'suitcase', title: LIST_TITLES().packing, note: countBadge(counted(items)), tools: html`
      <div class="card-actions">${raw(clearButton('packing', items.length))}</div>` }))}
    <div class="packing-tasks">
      <button type="button" class="button ${empty ? 'primary' : 'secondary'} small" data-action="trip-suggestions">${raw(icon('sparkle'))}<span>${t('Insert example entries', 'Beispieleinträge einfügen')}</span></button>
      <button type="button" class="button secondary small" data-action="trip-category-new">${raw(icon('plus'))}<span>${t('New category', 'Neue Kategorie')}</span></button>
    </div>
    ${raw(trip.packing.length ? addForm('packing', t('e.g. swimwear', 'z. B. Badesachen'), select) : '')}
    ${raw(empty ? html`<p class="hint trip-empty">${t('“Insert example entries” adds typical things to pack, sorted into categories. You can change or delete every one afterwards, and take the whole insert back.', '„Beispieleinträge einfügen“ ergänzt typische Dinge zum Einpacken, nach Kategorien sortiert. Du kannst jeden danach ändern oder löschen und das ganze Einfügen rückgängig machen.')}</p>` : '')}
    ${raw(trip.packing.length ? groups : emptyState('suitcase', t('No categories yet. Add one or insert the examples.', 'Noch keine Kategorien. Lege eine an oder füge die Beispiele ein.')))}
  </section>`;
}
