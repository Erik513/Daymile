/**
 * The household area: the shopping list and the stock (see docs/haushalt.md).
 * Rendering from the household snapshot, the quick input, ticking and "finish shopping" with undo.
 */
import { targetStock } from '../../../../model/household/articles.mjs';
import { notify, notifyUndo } from '../ui/dialogs.mjs';
import { flag, formatDecimal, html, raw } from '../core/format.mjs';
import { holdEntry, placed } from '../core/hold.mjs';
import { changeHousehold, household, householdName, shoppingEntryById } from './household-store.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { amountLabel, articleName, groupName, stockLabel } from './household-format.mjs';
import { openItemDialog, renderItemDialog } from './household-item.mjs';
import { openHouseholdMenu, renderHouseholdMenu } from './household-manage.mjs';
import { chosenPeople, hasPeople, isShown, personChips, personFilter, personFilterBar, personSummary, personTags } from './household-people.mjs';
import { stockActions, stockModeSwitch, stockPage } from './household-stock.mjs';
import { resetSuggestions, suggestionStrip } from './household-suggest.mjs';
import { areaBar, emptyState, restoreButton, segmented } from '../ui/blocks.mjs';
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

/**
 * One flat line: the circle ticks, the name ticks too (or opens the entry, as set), the amount (or "…") opens it.
 */
function itemRow(data, entry) {
  const article = articleOf(data, entry);
  const checked = Boolean(entry.checkedAt);
  const amount = amountLabel(entry.quantity, entry.unit);
  const state = shoppingState(article);
  const hint = t('Amount, note, for whom, delete …', 'Menge, Notiz, für wen, löschen …');
  return html`<li class="row shopping-row${raw(checked ? ' is-done' : '')}" data-stock="${state}">
    <button type="button" class="check${raw(checked ? ' is-done' : '')}" data-action="shopping-check" data-id="${entry.id}" aria-pressed="${checked}" aria-label="${articleName(article)}"><span class="check-box">${raw(checked ? icon('check') : '')}</span></button>
    <div class="row-body"><button type="button" class="row-main" data-action="shopping-tap" data-id="${entry.id}"${raw(preferences().shoppingTapTicks ? ' tabindex="-1"' : ' aria-haspopup="dialog"')}><span class="shopping-title"><span class="entry-title">${articleName(article)}</span>${raw(personTags(data, entry))}${raw(stateBadge(article, state))}</span>${raw(article.notes ? html`<span class="shopping-note">${article.notes}</span>` : '')}</button></div>
    <button type="button" class="shopping-amount${raw(amount ? '' : ' is-empty')}" data-action="shopping-menu" data-id="${entry.id}" aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + articleName(article) + (amount ? ', ' + amount : '')}" title="${hint}">${raw(amount ? html`<span>${amount}</span>` : icon('more'))}</button>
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

/** Whether "in the cart" is unfolded: as left last time, else as set (a changed setting starts afresh). */
const cartKey = () => 'shoppingCartOpen:' + preferences().shoppingCartClosed;
const cartOpen = () => remembered(cartKey(), !preferences().shoppingCartClosed);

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
    ${raw(suggestionStrip(data))}
  </form>`;
  const list = html`<section class="card list-card shopping-list">
    ${raw(waiting.length ? groupedRows(data, waiting) : emptyState('cart', cart.length ? t('Everything is in the cart.', 'Alles ist im Wagen.') : data.shopping.length ? t('Nothing on the list for this person.', 'Für diese Person steht nichts auf der Liste.') : t('The shopping list is empty. Add something above, e.g. “2 milk”.', 'Die Einkaufsliste ist leer. Füge oben etwas hinzu, z. B. „2 Milch“.')))}
  </section>`;
  // The finish button counts everything ticked, also entries that still keep their place above.
  const count = data.counts.inCart;
  const hidden = count > cart.length + waiting.filter((entry) => entry.checkedAt).length;
  const cartSection = !count ? '' : html`<details class="card today-section disclosure-card shopping-cart" data-tone="done" data-fold="cart"${flag('open', cartOpen())}>
    <summary class="section-title"><span class="tone-dot"></span><h2>${t('In the cart', 'Im Wagen')}</h2><span class="count">${count}</span></summary>
    ${raw(cart.length ? '<ul class="rows">' + cart.map((entry) => itemRow(data, entry)).join('') + '</ul>' : '')}
  </details>
  <div class="shopping-finish"><button type="button" class="button primary" data-action="shopping-finish">${raw(icon('check'))}<span>${t('Finish shopping', 'Einkauf abschließen')} (${count})</span></button>
    ${raw(hidden ? html`<p class="hint">${t('Also clears those of other people, which the filter hides.', 'Entfernt auch die anderer Personen, die der Filter ausblendet.')}</p>` : '')}</div>`;
  return add + list + cartSection;
}

// Remember whether the cart is unfolded (the toggle event does not bubble).
document.querySelector('#view-content')?.addEventListener('toggle', (event) => {
  if (event.target.dataset?.fold === 'cart') remember(cartKey(), event.target.open);
}, true);

/**
 * Switches between the pages of the household area, like the switch of the Plan area, and
 * shows which household is open (a tap opens the list of households).
 */
function householdSwitch(active, data) {
  const titles = { shopping: t('Shopping list', 'Einkaufsliste'), stock: t('Stock', 'Vorrat') };
  // On the shopping list the household is only named when there is more than one to choose from (else: settings).
  const picker = active !== 'shopping' || household.list.length > 1 ? html`<button type="button" class="button secondary household-picker" data-action="household-menu" aria-haspopup="dialog" title="${t('Manage household', 'Haushalt verwalten')}">${raw(icon('home'))}<span>${householdName(data.name)}</span>${raw(icon('chevron'))}</button>` : '';
  const line = picker + personFilterBar(data) + (active === 'stock' ? stockModeSwitch() : '');
  return areaBar(segmented({ label: t('Household', 'Haushalt'), action: 'plan-page', key: 'page', active, className: 'plan-switch',
    options: HOUSEHOLD_PAGES.map((key) => [key, titles[key]]) }) + (line ? html`<div class="household-line">${raw(line)}</div>` : ''), 'household-bar');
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

/* ----- Actions on the page ----- */

/** Click actions of the household pages (wired up in app.mjs together with the planner's). */
/** How long ticked entries keep their place on the list before they move to the cart. */
export const SHOPPING_HOLD_MS = 2500;

export const householdActions = {
  ...stockActions,
  'household-menu': () => openHouseholdMenu(),
  'shopping-check': ({ id }) => {
    const entry = shoppingEntryById(id);
    if (!entry) return;
    // Short: ticked entries go to the cart a moment after the last tick, all at once.
    holdEntry('shopping', id, structuredClone(entry), { ms: SHOPPING_HOLD_MS, together: true });
    return changeHousehold({ action: 'checkItem', id, checked: !entry.checkedAt }, true);
  },
  // The name of an entry: ticks it, or opens it when that is set.
  'shopping-tap': (dataset) => householdActions[preferences().shoppingTapTicks ? 'shopping-check' : 'shopping-menu'](dataset),
  async 'shopping-suggest'({ text }) {
    const form = document.querySelector('.shopping-add');
    if (form) await addToList(form, text);
  },
  'shopping-menu': ({ id }) => household.data?.shopping.some((item) => item.id === id) && openItemDialog(id),
  async 'shopping-finish'() {
    const count = household.data?.counts.inCart ?? 0;
    if (!count || !await changeHousehold({ action: 'finishShopping' })) return;
    notifyUndo(t('Shopping finished: ' + count + (count === 1 ? ' entry' : ' entries') + ' cleared', 'Einkauf abgeschlossen: ' + count + (count === 1 ? ' Eintrag' : ' Einträge') + ' erledigt'),
      () => changeHousehold({ action: 'undoFinishShopping' }, true));
  }
};

/** Puts `text` on the list and leaves the field ready for the next one. */
async function addToList(form, text) {
  try {
    const people = form.querySelector('[data-persons]') ? chosenPeople(form) : {};
    if (await changeHousehold({ action: 'addItem', text, ...(people.forIds?.length ? people : {}) }, true)) {
      const field = document.querySelector('#shopping-input');
      if (field) {
        field.value = '';
        field.focus({ preventScroll: true });
      }
      resetSuggestions();
    }
  } catch (error) {
    notify(error.message, 'error');
  }
}

/** The quick input: "2 Milch" goes on the list. */
export async function submitHouseholdForm(form, event) {
  if (form.dataset.householdForm !== 'add') return false;
  event.preventDefault();
  const text = form.elements.text.value.trim();
  if (text) await addToList(form, text);
  else form.elements.text.focus();
  return true;
}

/** Keeps the dialogs in step with the data (another tab, an undo). */
export const renderHouseholdDialog = () => {
  if (document.querySelector('#household-item').open) renderItemDialog();
  renderHouseholdMenu();
};
