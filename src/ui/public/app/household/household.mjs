/**
 * The household area: the shopping list and the stock (see docs/haushalt.md).
 * Rendering from the household snapshot, the quick input, ticking, the dialog of an entry
 * and "finish shopping" with undo.
 */
import { targetStock } from '../../../../model/household/articles.mjs';
import { notify, notifyUndo, showError } from '../ui/dialogs.mjs';
import { flag, formatDecimal, html, parseDecimal, raw } from '../core/format.mjs';
import { holdEntry, placed } from '../core/hold.mjs';
import { changeHousehold, household, householdName, shoppingEntryById } from './household-store.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { amountLabel, articleName, groupName, groupOptions, stockLabel, UNIT_NAMES } from './household-format.mjs';
import { openHouseholdMenu, renderHouseholdMenu } from './household-manage.mjs';
import { chosenPeople, hasPeople, isShown, personChips, personFilter, personFilterBar, personSummary, personTags } from './household-people.mjs';
import { openArticleEditor, stockActions, stockModeSwitch, stockPage } from './household-stock.mjs';
import { areaBar, cardHead, countBadge, emptyState, restoreButton, segmented } from '../ui/blocks.mjs';
export { stockProgress } from './household-stock.mjs';

/** The pages of the household area, in the order of its switch. */
export const HOUSEHOLD_PAGES = ['shopping', 'stock'];

const articleOf = (data, entry) => data.articles.find(({ id }) => id === entry.articleId);

/** Page info for the navigation and the header. */
export const householdInfo = () => ({
  icon: 'home', title: t('Household', 'Haushalt'),
  description: t('Shopping list and what is in stock at home.', 'Einkaufsliste und was zu Hause vorrätig ist.')
});

/** For the header ring and the navigation count: entries in the cart of all on the list. */
export function shoppingProgress(data = household.data) {
  if (!data) return { done: 0, total: 0 };
  return { done: data.counts.inCart, total: data.counts.open + data.counts.inCart };
}

/**
 * Why an article is on the list, for the colour of its row: "empty" (none left), "low" (running low),
 * "extra" (not kept in stock, only bought) or "" (in stock, added by hand).
 */
export function shoppingState(article) {
  if (article.stockMode === 'none') return 'extra';
  if (article.stockMode === 'level') return { empty: 'empty', low: 'low' }[article.level] ?? '';
  if (targetStock(article) === 0) return 'empty';
  return article.low ? 'low' : '';
}

const STATE_STATUS = { empty: 'overdue', low: 'dueSoon', '': 'open' };

/**
 * The badge beside the name: a counted article shows what is there of what should be ("3/8 Fl."),
 * so you see how low it is; one kept by level shows "Low" or "Empty".
 */
function stateBadge(article, state) {
  if (article.stockMode === 'amount' && article.minStock) {
    const label = formatDecimal(targetStock(article) / 1000) + '/' + stockLabel(article.minStock, article.unit);
    return html`<span class="badge" data-status="${STATE_STATUS[state] ?? 'open'}" title="${t('In stock / should have', 'Da / Soll')}">${label}</span>`;
  }
  const text = { empty: t('Empty', 'Leer'), low: t('Low', 'Knapp') }[state];
  return text ? html`<span class="badge" data-status="${STATE_STATUS[state]}">${text}</span>` : '';
}

function itemRow(data, entry) {
  const article = articleOf(data, entry);
  const checked = Boolean(entry.checkedAt);
  const amount = amountLabel(entry.quantity, entry.unit);
  const state = shoppingState(article);
  const low = stateBadge(article, state);
  return html`<li class="row shopping-row${raw(checked ? ' is-done' : '')}" data-stock="${state}">
    <button type="button" class="check${raw(checked ? ' is-done' : '')}" data-action="shopping-check" data-id="${entry.id}" aria-pressed="${checked}" aria-label="${articleName(article)}"><span class="check-box">${raw(checked ? icon('check') : '')}</span></button>
    <div class="row-body"><button type="button" class="row-main" data-action="shopping-menu" data-id="${entry.id}" aria-haspopup="dialog" title="${t('Amount, category, for whom, delete …', 'Menge, Kategorie, für wen, löschen …')}"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span>${raw(personTags(data, entry))}${raw(low)}</span>${raw(article.notes ? html`<span class="shopping-note">${article.notes}</span>` : '')}</button></div>
    <span class="shopping-amount">${amount}</span>
    <button type="button" class="icon-button" data-action="shopping-menu" data-id="${entry.id}" aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + articleName(article)}" title="${t('Amount, category, for whom, delete …', 'Menge, Kategorie, für wen, löschen …')}">${raw(icon('more'))}</button>
  </li>`;
}

/** The entries waiting on the list, grouped by category in the order of the shop. */
function groupedRows(data, entries) {
  const groups = [...data.categories, { id: '', name: t('No category', 'Ohne Kategorie') }].map((category) => ({
    category,
    rows: entries.filter((entry) => (articleOf(data, entry).categoryId || '') === category.id)
  })).filter(({ rows }) => rows.length);
  return groups.map(({ category, rows }) => html`<h3 class="shopping-group">${groupName(category)}<span class="count">${rows.length}</span></h3>
    <ul class="rows">${raw(rows.map((entry) => itemRow(data, entry)).join(''))}</ul>`).join('');
}

/** "For whom" next to the quick input: a button that opens the chips; a filtered view starts with its person. */
function quickPeople(data) {
  const forIds = personFilter(data) ? [personFilter(data)] : [];
  return html`<details class="shopping-for"><summary title="${t('For whom', 'Für wen')}">${raw(icon('users'))}<span class="sr-only">${t('For', 'Für')}</span><span data-for-summary>${personSummary(data, forIds)}</span></summary>
    <div class="shopping-for-panel">${raw(personChips(data, { forIds }))}</div></details>`;
}

/** The button says what is chosen; a tap elsewhere or Escape closes the chips. */
document.addEventListener('change', (event) => {
  const box = event.target.closest?.('.shopping-for');
  if (!box) return;
  const { forIds, forAll } = chosenPeople(box);
  box.querySelector('[data-for-summary]').textContent = personSummary(household.data, forIds, forAll);
});
for (const type of ['click', 'keydown']) {
  document.addEventListener(type, (event) => {
    if (type === 'keydown' && event.key !== 'Escape') return;
    for (const box of document.querySelectorAll('.shopping-for[open]')) if (type === 'keydown' || !box.contains(event.target)) box.open = false;
  });
}

function shoppingPage(data) {
  // A just ticked entry keeps its place for a while (as in the planner), so the next tap does not hit the entry that moved up.
  const inCart = (entry) => Boolean(placed('shopping', entry).checkedAt);
  const visible = data.shopping.filter((entry) => isShown(entry.forIds, data));
  const waiting = visible.filter((entry) => !inCart(entry));
  const cart = visible.filter(inCart).sort((a, b) => placed('shopping', a).checkedAt.localeCompare(placed('shopping', b).checkedAt));
  const add = html`<form autocomplete="off" class="card shopping-add" data-household-form="add">
    <label class="sr-only" for="shopping-input">${t('Add to the list', 'Zur Liste hinzufügen')}</label>
    <input id="shopping-input" name="text" maxlength="300" autocomplete="off" enterkeyhint="done" placeholder="${t('e.g. 2 milk', 'z. B. 2 Milch')}">
    ${raw(hasPeople(data) ? quickPeople(data) : '')}
    <button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Add', 'Hinzufügen')}</span></button>
    ${raw(hasPeople(data) ? '' : html`<button type="button" class="button ghost small shopping-people-link" data-action="household-people">${raw(icon('users'))}<span>${t('Add people to share who needs what', 'Personen anlegen: wer braucht was')}</span></button>`)}
  </form>`;
  const list = html`<section class="card list-card shopping-list">
    ${raw(cardHead({ tone: 'household', iconName: 'cart', title: t('To buy', 'Einkaufen'), note: countBadge(waiting.length) }))}
    ${raw(waiting.length ? groupedRows(data, waiting) : emptyState('cart', cart.length ? t('Everything is in the cart.', 'Alles ist im Wagen.') : data.shopping.length ? t('Nothing on the list for this person.', 'Für diese Person steht nichts auf der Liste.') : t('The shopping list is empty. Add something above, e.g. “2 milk”.', 'Die Einkaufsliste ist leer. Füge oben etwas hinzu, z. B. „2 Milch“.')))}
  </section>`;
  // The finish button counts everything ticked, also entries that still keep their place above.
  const cartSection = data.counts.inCart ? html`<section class="card today-section shopping-cart" data-tone="done">
    <header class="section-title"><span class="tone-dot"></span><h2>${t('In the cart', 'Im Wagen')}</h2><span class="count">${data.counts.inCart}</span><span class="hint">${t('Ticked while shopping', 'Beim Einkaufen abgehakt')}</span></header>
    ${raw(cart.length ? '<ul class="rows">' + cart.map((entry) => itemRow(data, entry)).join('') + '</ul>' : '')}
    <div class="shopping-finish"><button type="button" class="button primary" data-action="shopping-finish">${raw(icon('check'))}<span>${t('Finish shopping', 'Einkauf abschließen')}</span></button>
      <p class="hint">${t('Clears the ticked entries from the list.', 'Entfernt die abgehakten Einträge von der Liste.')}${raw(data.counts.inCart > cart.length + waiting.filter((entry) => entry.checkedAt).length ?
        ' ' + t('Also those of other people, which the filter hides.', 'Auch die anderer Personen, die der Filter ausblendet.') : '')}</p></div>
  </section>` : '';
  return add + list + cartSection;
}

/**
 * Switches between the pages of the household area, like the switch of the Plan area, and
 * shows which household is open (a tap opens the list of households).
 */
function householdSwitch(active, data) {
  const titles = { shopping: t('Shopping list', 'Einkaufsliste'), stock: t('Stock', 'Vorrat') };
  return areaBar(segmented({ label: t('Household', 'Haushalt'), action: 'plan-page', key: 'page', active, className: 'plan-switch',
    options: HOUSEHOLD_PAGES.map((key) => [key, titles[key]]) }) + html`
    <div class="household-line"><button type="button" class="button secondary household-picker" data-action="household-menu" aria-haspopup="dialog" title="${t('Manage household', 'Haushalt verwalten')}">${raw(icon('home'))}<span>${householdName(data.name)}</span>${raw(icon('chevron'))}</button>${raw(personFilterBar(data))}${raw(active === 'stock' ? stockModeSwitch() : '')}</div>`, 'household-bar');
}

/** The household page `key`, or a loading state until the household is read. */
export function householdPage(key) {
  const data = household.data;
  if (!data) {
    return household.loadError ? html`<div class="card welcome"><h2>${t('The household could not be loaded', 'Der Haushalt konnte nicht geladen werden')}</h2><p class="hint">${household.loadError}</p>${raw(restoreButton())}</div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading …', 'Wird geladen …')}"><div></div><div></div></div>`;
  }
  return householdSwitch(key, data) + { shopping: shoppingPage, stock: stockPage }[key](data);
}

/* ----- The dialog of an entry: amount, category, delete ----- */

const dialog = document.querySelector('#household-item');
const dialogError = dialog.querySelector('#household-item-error');
let openEntryId;

function renderItemDialog() {
  const data = household.data;
  const entry = shoppingEntryById(openEntryId);
  if (!entry) {
    if (dialog.open) dialog.close();
    return;
  }
  const article = articleOf(data, entry);
  const unit = entry.unit ?? article.unit;
  const units = article.stockMode === 'amount' ? Object.keys(UNIT_NAMES()).filter((name) => ({ g: ['g', 'kg'], kg: ['g', 'kg'], ml: ['ml', 'l'], l: ['ml', 'l'] })[article.unit]?.includes(name) ?? name === article.unit) : Object.keys(UNIT_NAMES());
  dialog.querySelector('#household-item-title').textContent = articleName(article);
  dialog.querySelector('.dialog-body').innerHTML = html`<form autocomplete="off" id="household-item-form" class="stack" data-household-form="item">
      <div class="grid-2">
        <label class="field">${t('Amount', 'Menge')} <span class="optional">${t('optional', 'optional')}</span>
          <input name="quantity" inputmode="decimal" autocomplete="off" value="${entry.quantity ? formatDecimal(entry.quantity / 1000) : ''}" placeholder="${t('e.g. 2', 'z. B. 2')}"></label>
        <label class="field">${t('Unit', 'Einheit')}
          <select name="unit">${raw(units.map((name) => html`<option value="${name}"${flag('selected', name === unit)}>${UNIT_NAMES()[name]}</option>`).join(''))}</select></label>
      </div>
      <label class="field">${t('Category', 'Kategorie')}
        <select name="categoryId">${raw(groupOptions(data.categories, article.categoryId, t('No category', 'Ohne Kategorie')))}</select>
        <span class="hint">${t('Applies to ', 'Gilt für ') + t('“', '„') + articleName(article) + '“' + t(' from now on.', ' ab jetzt immer.')}</span></label>
      ${raw(hasPeople(data) ? html`<div class="field"><span class="label">${t('For', 'Für')}</span>${raw(personChips(data, entry))}
        <span class="hint">${t('Applies to the article: in the stock and on the list. “Everyone” and a person together: for all, and extra for them.', 'Gilt für den Artikel: im Vorrat und auf der Liste. „Alle“ und eine Person zusammen: für alle, und für sie zusätzlich.')}</span></div>` : '')}
      <label class="field">${t('Note', 'Notiz')} <span class="optional">${t('optional', 'optional')}</span>
        <input name="notes" maxlength="1000" autocomplete="off" value="${article.notes}" placeholder="${t('e.g. the lactose-free one', 'z. B. die laktosefreie')}"></label>
    </form>`;
  dialog.querySelector('#household-item-footer').innerHTML = html`<div class="action-more"><button type="button" class="button secondary danger" data-item-action="remove">${raw(icon('remove'))}<span>${t('Remove', 'Entfernen')}</span></button>
      <button type="button" class="button ghost" data-item-action="article">${raw(icon('edit'))}<span>${t('Edit article', 'Artikel bearbeiten')}</span></button></div>
    <button type="submit" form="household-item-form" class="button primary">${t('Save', 'Speichern')}</button>`;
}

function openItemDialog(id) {
  openEntryId = id;
  dialogError.hidden = true;
  renderItemDialog();
  if (!dialog.open) dialog.showModal();
  document.activeElement?.blur?.();
}

/** Takes an entry off the list right away and offers to put it back for a few seconds. */
async function removeWithUndo(entry) {
  const name = articleName(articleOf(household.data, entry));
  const backup = structuredClone(entry);
  if (!await changeHousehold({ action: 'removeItem', id: entry.id })) return false;
  notifyUndo(t('“' + name + '” removed', '„' + name + '“ entfernt'), () => changeHousehold({ action: 'restore', shopping: [backup] }, true));
  return true;
}

/** One Save for the entry: amount and unit, who it is for, and the category of the article. */
dialog.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.dataset.householdForm !== 'item') return;
  event.preventDefault();
  dialogError.hidden = true;
  const entry = shoppingEntryById(openEntryId);
  if (!entry) return;
  const text = form.elements.quantity.value.trim();
  const quantity = text ? parseDecimal(text) : '';
  if (text && !(quantity > 0)) return showError(dialogError, t('Enter the amount as a number, e.g. 2 or 0.5', 'Gib die Menge als Zahl ein, z. B. 2 oder 0,5'));
  try {
    const article = articleOf(household.data, entry);
    const categoryId = form.elements.categoryId.value;
    const command = { action: 'updateItem', id: openEntryId, quantity, unit: form.elements.unit.value };
    if (hasPeople(household.data)) Object.assign(command, chosenPeople(form));
    await changeHousehold(command, true);
    // Category and note belong to the article; only what was changed is written.
    const fields = {};
    if (categoryId !== (article.categoryId ?? '')) fields.categoryId = categoryId;
    const notes = form.elements.notes.value.trim();
    // A longer note from the article editor keeps its lines while this field is left alone.
    if (form.elements.notes.value !== form.elements.notes.defaultValue) fields.notes = notes;
    if (Object.keys(fields).length) await changeHousehold({ action: 'saveArticle', id: entry.articleId, fields }, true);
    dialog.close();
    notify(t('Saved', 'Gespeichert'));
  } catch (error) {
    showError(dialogError, error);
  }
});

dialog.addEventListener('click', async (event) => {
  if (event.target.closest('[data-item-action="article"]')) {
    const entry = shoppingEntryById(openEntryId);
    dialog.close();
    if (entry) openArticleEditor(entry.articleId);
    return;
  }
  if (event.target.closest('[data-item-action="remove"]')) {
    const entry = shoppingEntryById(openEntryId);
    if (!entry) return;
    try {
      if (await removeWithUndo(entry)) dialog.close();
    } catch (error) {
      showError(dialogError, error);
    }
  }
});

/* ----- Actions on the page ----- */

/** Click actions of the household pages (wired up in app.mjs together with the planner's). */
/** How long ticked entries keep their place on the list before they move to the cart. */
export const SHOPPING_HOLD_MS = 2500;

export const householdActions = {
  ...stockActions,
  'household-menu': () => openHouseholdMenu(),
  'household-people': () => openHouseholdMenu('people'),
  'shopping-check': ({ id }) => {
    const entry = shoppingEntryById(id);
    if (!entry) return;
    // Short: ticked entries go to the cart a moment after the last tick, all at once.
    holdEntry('shopping', id, structuredClone(entry), { ms: SHOPPING_HOLD_MS, together: true });
    return changeHousehold({ action: 'checkItem', id, checked: !entry.checkedAt }, true);
  },
  'shopping-menu': ({ id }) => household.data?.shopping.some((item) => item.id === id) && openItemDialog(id),
  async 'shopping-finish'() {
    const count = household.data?.counts.inCart ?? 0;
    if (!count || !await changeHousehold({ action: 'finishShopping' })) return;
    notifyUndo(t('Shopping finished: ' + count + (count === 1 ? ' entry' : ' entries') + ' cleared', 'Einkauf abgeschlossen: ' + count + (count === 1 ? ' Eintrag' : ' Einträge') + ' erledigt'),
      () => changeHousehold({ action: 'undoFinishShopping' }, true));
  }
};

/** The quick input: "2 Milch" goes on the list, the field stays ready for the next one. */
export async function submitHouseholdForm(form, event) {
  if (form.dataset.householdForm !== 'add') return false;
  event.preventDefault();
  const input = form.elements.text;
  const text = input.value.trim();
  if (!text) {
    input.focus();
    return true;
  }
  try {
    const people = form.querySelector('[data-persons]') ? chosenPeople(form) : {};
    if (await changeHousehold({ action: 'addItem', text, ...(people.forIds?.length ? people : {}) }, true)) {
      const field = document.querySelector('#shopping-input');
      if (field) {
        field.value = '';
        field.focus({ preventScroll: true });
      }
    }
  } catch (error) {
    notify(error.message, 'error');
  }
  return true;
}

/** Keeps the dialogs in step with the data (another tab, an undo). */
export const renderHouseholdDialog = () => {
  if (dialog.open) renderItemDialog();
  renderHouseholdMenu();
};
