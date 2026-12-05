/**
 * The household area: the shopping list and the stock (see docs/haushalt-plan.md).
 * Rendering from the household snapshot, the quick input, ticking, the dialog of an entry
 * and "finish shopping" with undo.
 */
import { notify } from './dialogs.mjs';
import { formatDecimal, html, parseDecimal, raw } from './format.mjs';
import { holdEntry, placed } from './hold.mjs';
import { changeHousehold, createHousehold, household, householdName, switchHousehold } from './household-store.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { amountLabel, articleName, groupName, groupOptions, UNIT_NAMES } from './household-format.mjs';
import { nextStockField, openArticleEditor, saveStockField, stockActions, stockPage, submitStockAdd } from './household-stock.mjs';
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
 * The card on Today: only when something is on the list or running low, e.g. "5 things to buy · coffee low".
 * Leads to the shopping list, or to the stock when only something is low.
 */
export function householdReminder(data = household.data) {
  if (!data) return '';
  const toBuy = data.counts.open + data.counts.inCart;
  const low = data.articles.filter((article) => article.low).map(articleName).sort((a, b) => a.localeCompare(b));
  if (!toBuy && !low.length) return '';
  const names = low.length > 2 ? low.slice(0, 2).join(', ') + ' +' + (low.length - 2) : low.join(t(' and ', ' und '));
  const parts = [
    toBuy ? (toBuy === 1 ? t('1 thing to buy', '1 Ding einkaufen') : t(toBuy + ' things to buy', toBuy + ' Dinge einkaufen')) : '',
    low.length ? names + t(' low', ' knapp') : ''
  ].filter(Boolean);
  return html`<section class="trip-reminder household-reminder" role="note">
    <span class="tile-icon household">${raw(icon('cart'))}</span>
    <div><strong>${t('Household', 'Haushalt')}</strong><p class="hint">${parts.join(' · ')}</p></div>
    <a class="button secondary small" href="#${toBuy ? 'shopping' : 'stock'}">${t('Open', 'Öffnen')}</a>
  </section>`;
}

function itemRow(data, entry) {
  const article = articleOf(data, entry);
  const checked = Boolean(entry.checkedAt);
  const amount = amountLabel(entry.quantity, entry.unit);
  const low = entry.source === 'lowStock' ? html`<span class="badge" data-status="dueSoon">${t('Running low', 'Wird knapp')}</span>` : '';
  return html`<li class="row shopping-row${raw(checked ? ' is-done' : '')}">
    <button type="button" class="check${raw(checked ? ' is-done' : '')}" data-action="shopping-check" data-id="${entry.id}" aria-pressed="${checked}" aria-label="${articleName(article)}"><span class="check-box">${raw(checked ? icon('check') : '')}</span></button>
    <div class="row-body"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span>${raw(low)}</span></div>
    <span class="shopping-amount">${amount}</span>
    <button type="button" class="icon-button" data-action="shopping-menu" data-id="${entry.id}" aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + articleName(article)}" title="${t('Amount, category, delete …', 'Menge, Kategorie, löschen …')}">${raw(icon('more'))}</button>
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

function shoppingPage(data) {
  // A just ticked entry keeps its place for a while (as in the planner), so the next tap does not hit the entry that moved up.
  const inCart = (entry) => Boolean(placed('shopping', entry).checkedAt);
  const waiting = data.shopping.filter((entry) => !inCart(entry));
  const cart = data.shopping.filter(inCart).sort((a, b) => placed('shopping', a).checkedAt.localeCompare(placed('shopping', b).checkedAt));
  const add = html`<form class="card shopping-add" data-household-form="add">
    <label class="sr-only" for="shopping-input">${t('Add to the list', 'Zur Liste hinzufügen')}</label>
    <input id="shopping-input" name="text" maxlength="100" autocomplete="off" enterkeyhint="done" placeholder="${t('e.g. 2 milk, 500 g mince', 'z. B. 2 Milch, 500 g Hack')}">
    <button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Add', 'Hinzufügen')}</span></button>
  </form>`;
  const list = html`<section class="card list-card shopping-list">
    <header class="card-head"><div class="card-title"><span class="tile-icon household">${raw(icon('cart'))}</span><h2>${t('To buy', 'Einkaufen')}</h2><span class="count">${data.counts.open}</span></div></header>
    ${raw(waiting.length ? groupedRows(data, waiting) : html`<div class="empty">${raw(icon('cart'))}<p>${cart.length ? t('Everything is in the cart.', 'Alles ist im Wagen.') : t('The shopping list is empty. Add something above, e.g. “2 milk”.', 'Die Einkaufsliste ist leer. Füge oben etwas hinzu, z. B. „2 Milch“.')}</p></div>`)}
  </section>`;
  // The finish button counts everything ticked, also entries that still keep their place above.
  const cartSection = data.counts.inCart ? html`<section class="card today-section shopping-cart" data-tone="done">
    <header class="section-title"><span class="tone-dot"></span><h2>${t('In the cart', 'Im Wagen')}</h2><span class="count">${data.counts.inCart}</span><span class="hint">${t('Ticked while shopping', 'Beim Einkaufen abgehakt')}</span></header>
    ${raw(cart.length ? '<ul class="rows">' + cart.map((entry) => itemRow(data, entry)).join('') + '</ul>' : '')}
    <div class="shopping-finish"><button type="button" class="button primary" data-action="shopping-finish">${raw(icon('check'))}<span>${t('Finish shopping', 'Einkauf abschließen')}</span></button>
      <p class="hint">${t('Clears the ticked entries from the list.', 'Entfernt die abgehakten Einträge von der Liste.')}</p></div>
  </section>` : '';
  return add + list + cartSection;
}

/**
 * Switches between the pages of the household area, like the switch of the Plan area, and
 * shows which household is open (a tap opens the list of households).
 */
function householdSwitch(active, data) {
  const titles = { shopping: t('Shopping list', 'Einkaufsliste'), stock: t('Stock', 'Vorrat') };
  return html`<div class="household-bar"><div class="segmented plan-switch" role="group" aria-label="${t('Household', 'Haushalt')}">${raw(HOUSEHOLD_PAGES.map((key) =>
    html`<button type="button" data-action="plan-page" data-page="${key}" aria-pressed="${key === active}">${titles[key]}</button>`).join(''))}</div>
    <button type="button" class="button secondary household-picker" data-action="household-menu" aria-haspopup="dialog" title="${t('Households', 'Haushalte')}">${raw(icon('home'))}<span>${householdName(data.name)}</span>${raw(icon('chevron'))}</button></div>`;
}

/* ----- The list of households: switch, add, manage ----- */

const menu = document.querySelector('#household-menu');

function renderHouseholdMenu() {
  const links = household.list.map(({ key, name, active }) => html`<button type="button" class="household-choice" data-household-key="${key}" aria-pressed="${active}">
      ${raw(icon('home'))}<span>${householdName(name)}</span>${raw(active ? icon('check') : '')}</button>`).join('');
  menu.querySelector('.dialog-body').innerHTML = html`<div class="household-choices">${raw(links)}</div>
    <form class="household-new" data-household-menu-form>
      <label class="field">${t('New household', 'Neuer Haushalt')}<input name="name" required maxlength="40" autocomplete="off" placeholder="${t('e.g. My room, Holiday flat', 'z. B. Mein Zimmer, Ferienwohnung')}"></label>
      <p class="form-error" role="alert" hidden></p>
      <button type="submit" class="button secondary">${raw(icon('plus'))}<span>${t('Add household', 'Haushalt anlegen')}</span></button>
    </form>
    <p class="hint">${t('A new household starts with the usual basic stock, all at 0. Remove what you do not need while taking stock.',
      'Ein neuer Haushalt startet mit der üblichen Grundausstattung, alles auf 0. Was du nicht brauchst, entfernst du beim Erfassen.')}</p>
    <button type="button" class="button ghost household-manage" data-household-manage data-action="open-settings" data-section="household">${raw(icon('settings'))}<span>${t('Rename, categories, storage locations …', 'Umbenennen, Kategorien, Lagerorte …')}</span></button>`;
}

menu.addEventListener('click', async (event) => {
  const choice = event.target.closest('[data-household-key]');
  if (choice) {
    menu.close();
    await switchHousehold(choice.dataset.householdKey);
    return;
  }
  // Opening the settings is an action of the app (see app.mjs); the menu only closes.
  if (event.target.closest('[data-household-manage]')) menu.close();
});

menu.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  error.hidden = true;
  try {
    await createHousehold(form.elements.name.value);
    menu.close();
    notify(t('Household added', 'Haushalt angelegt'));
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
  }
});

/** The household page `key`, or a loading state until the household is read. */
export function householdPage(key) {
  const data = household.data;
  if (!data) {
    return household.loadError ? html`<div class="card welcome"><h2>${t('The household could not be loaded', 'Der Haushalt konnte nicht geladen werden')}</h2><p class="hint">${household.loadError}</p></div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading …', 'Wird geladen …')}"><div></div><div></div></div>`;
  }
  return householdSwitch(key, data) + { shopping: shoppingPage, stock: stockPage }[key](data);
}

/* ----- The dialog of an entry: amount, category, delete ----- */

const dialog = document.querySelector('#household-item');
const dialogError = dialog.querySelector('#household-item-error');
let openEntryId;

function showError(message) {
  dialogError.textContent = message;
  dialogError.hidden = false;
}

function renderItemDialog() {
  const data = household.data;
  const entry = data?.shopping.find(({ id }) => id === openEntryId);
  if (!entry) {
    if (dialog.open) dialog.close();
    return;
  }
  const article = articleOf(data, entry);
  const unit = entry.unit ?? article.unit;
  const units = article.stockMode === 'amount' ? Object.keys(UNIT_NAMES()).filter((name) => ({ g: ['g', 'kg'], kg: ['g', 'kg'], ml: ['ml', 'l'], l: ['ml', 'l'] })[article.unit]?.includes(name) ?? name === article.unit) : Object.keys(UNIT_NAMES());
  dialog.querySelector('#household-item-title').textContent = articleName(article);
  dialog.querySelector('.dialog-body').innerHTML = html`<form class="action-section" data-household-form="amount">
      <h3>${raw(icon('gauge'))}${t('Amount', 'Menge')}</h3>
      <div class="grid-2">
        <label class="field">${t('Amount', 'Menge')} <span class="optional">${t('optional', 'optional')}</span>
          <input name="quantity" inputmode="decimal" autocomplete="off" value="${entry.quantity ? formatDecimal(entry.quantity / 1000) : ''}" placeholder="${t('e.g. 2', 'z. B. 2')}"></label>
        <label class="field">${t('Unit', 'Einheit')}
          <select name="unit">${raw(units.map((name) => html`<option value="${name}"${raw(name === unit ? ' selected' : '')}>${UNIT_NAMES()[name]}</option>`).join(''))}</select></label>
      </div>
      <button type="submit" class="button secondary">${t('Save amount', 'Menge speichern')}</button>
    </form>
    <form class="action-section" data-household-form="category">
      <h3>${raw(icon('tag'))}${t('Category', 'Kategorie')}</h3>
      <p class="hint">${t('Applies to ', 'Gilt für ') + '„' + articleName(article) + '“' + t(' from now on.', ' ab jetzt immer.')}</p>
      <select name="categoryId" aria-label="${t('Category', 'Kategorie')}">${raw(groupOptions(data.categories, article.categoryId, t('No category', 'Ohne Kategorie')))}</select>
    </form>`;
  dialog.querySelector('#household-item-footer').innerHTML = html`<div class="action-more"><button type="button" class="button secondary danger" data-item-action="remove">${raw(icon('remove'))}<span>${t('Remove from list', 'Von der Liste nehmen')}</span></button></div>
    <button type="button" class="button primary" data-item-action="article">${raw(icon('edit'))}<span>${t('Edit article', 'Artikel bearbeiten')}</span></button>`;
}

function openItemDialog(id) {
  openEntryId = id;
  dialogError.hidden = true;
  renderItemDialog();
  if (!dialog.open) dialog.showModal();
}

/** Takes an entry off the list right away and offers to put it back for a few seconds. */
async function removeWithUndo(entry) {
  const name = articleName(articleOf(household.data, entry));
  const backup = structuredClone(entry);
  if (!await changeHousehold({ action: 'removeItem', id: entry.id })) return false;
  notify(t('“' + name + '” removed', '„' + name + '“ entfernt'), 'info', 8000, {
    label: t('Undo', 'Rückgängig'),
    run: () => changeHousehold({ action: 'restore', shopping: [backup] }, true).catch((error) => notify(error.message, 'error'))
  });
  return true;
}

dialog.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.dataset.householdForm !== 'amount') return;
  event.preventDefault();
  dialogError.hidden = true;
  const text = form.elements.quantity.value.trim();
  const quantity = text ? parseDecimal(text) : '';
  if (text && !(quantity > 0)) return showError(t('Enter the amount as a number, e.g. 2 or 0.5', 'Gib die Menge als Zahl ein, z. B. 2 oder 0,5'));
  try {
    if (await changeHousehold({ action: 'updateItem', id: openEntryId, quantity, unit: form.elements.unit.value })) {
      dialog.close();
      notify(t('Amount saved', 'Menge gespeichert'));
    }
  } catch (error) {
    showError(error.message);
  }
});

dialog.addEventListener('change', async (event) => {
  if (event.target.name !== 'categoryId') return;
  const entry = household.data.shopping.find(({ id }) => id === openEntryId);
  if (!entry) return;
  try {
    await changeHousehold({ action: 'saveArticle', id: entry.articleId, fields: { categoryId: event.target.value } }, true);
    notify(t('Category saved', 'Kategorie gespeichert'));
  } catch (error) {
    showError(error.message);
  }
});

dialog.addEventListener('click', async (event) => {
  if (event.target.closest('[data-item-action="article"]')) {
    const entry = household.data.shopping.find(({ id }) => id === openEntryId);
    dialog.close();
    if (entry) openArticleEditor(entry.articleId);
    return;
  }
  if (event.target.closest('[data-item-action="remove"]')) {
    const entry = household.data.shopping.find(({ id }) => id === openEntryId);
    if (!entry) return;
    try {
      if (await removeWithUndo(entry)) dialog.close();
    } catch (error) {
      showError(error.message);
    }
  }
});

/* ----- Actions on the page ----- */

/** Click actions of the household pages (wired up in app.mjs together with the planner's). */
export const householdActions = {
  ...stockActions,
  'household-menu': () => {
    renderHouseholdMenu();
    menu.showModal();
  },
  'shopping-check': ({ id }) => {
    const entry = household.data?.shopping.find((item) => item.id === id);
    if (!entry) return;
    holdEntry('shopping', id, structuredClone(entry));
    return changeHousehold({ action: 'checkItem', id, checked: !entry.checkedAt }, true);
  },
  'shopping-menu': ({ id }) => household.data?.shopping.some((item) => item.id === id) && openItemDialog(id),
  async 'shopping-finish'() {
    const count = household.data?.counts.inCart ?? 0;
    if (!count || !await changeHousehold({ action: 'finishShopping' })) return;
    notify(t('Shopping finished: ' + count + (count === 1 ? ' entry' : ' entries') + ' cleared', 'Einkauf abgeschlossen: ' + count + (count === 1 ? ' Eintrag' : ' Einträge') + ' erledigt'), 'info', 8000, {
      label: t('Undo', 'Rückgängig'),
      run: () => changeHousehold({ action: 'undoFinishShopping' }, true).catch((error) => notify(error.message, 'error'))
    });
  }
};

/** The quick input: "2 Milch" goes on the list, the field stays ready for the next one. */
export async function submitHouseholdForm(form, event) {
  if (form.dataset.householdForm === 'stock-add') {
    event.preventDefault();
    await submitStockAdd(form);
    return true;
  }
  if (form.dataset.householdForm !== 'add') return false;
  event.preventDefault();
  const input = form.elements.text;
  const text = input.value.trim();
  if (!text) {
    input.focus();
    return true;
  }
  try {
    if (await changeHousehold({ action: 'addItem', text }, true)) {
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
  if (menu.open && !menu.contains(document.activeElement?.closest('form'))) renderHouseholdMenu();
};

/* ----- "Take stock": the fields save when they are left; Enter goes to the next one ----- */

document.addEventListener('change', (event) => {
  if (event.target.matches?.('[data-stock-field]')) saveStockField(event.target);
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !event.target.matches?.('[data-stock-field]')) return;
  event.preventDefault();
  nextStockField(event.target);
});
