/**
 * The stock of the household: articles grouped by storage location, kept by amount (− / +)
 * or by level (in stock / low / empty), and the editor of an article. An article that runs
 * low goes on the shopping list by itself (see model/household/commands.mjs).
 */
import { notify } from './dialogs.mjs';
import { formatDecimal, html, raw } from './format.mjs';
import { BASICS, isUnusedBasic } from '../../../model/household/basics.mjs';
import { articleName, groupName, groupOptions, stockLabel, UNIT_NAMES } from './household-format.mjs';
import { changeHousehold, household, redrawHousehold } from './household-store.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { remember, remembered } from './remember.mjs';

/** The filters of the page (kept across visits): state, storage location and category; the search is not kept. */
let filters = { state: '', location: '', category: '', ...remembered('stockFilters', {}) };
let search = '';
/**
 * "Set targets": the − / + of every row change what you should have instead of what you have.
 * Have and should have are never changed in the same view, and both only in steps.
 */
let targeting = false;

/** How much one tap on − / + changes the stock, by unit. */
const STEP = { piece: 1, pack: 1, g: 100, ml: 100, kg: 0.5, l: 0.5 };

const LEVEL_LABELS = () => ({ ok: t('Full', 'Da'), low: t('Low', 'Knapp'), empty: t('Empty', 'Leer') });

const tracked = (article) => article.stockMode !== 'none';

/** For the header ring: articles in stock of all kept in stock. */
export function stockProgress(data = household.data) {
  if (!data) return { done: 0, total: 0 };
  const kept = data.articles.filter(tracked);
  return { done: kept.filter(({ low }) => !low).length, total: kept.length };
}

/**
 * How full an article is, for its colour and the filter: 'empty' (red), 'low' (orange, less than half
 * of what it should be), 'mid' (yellow, half or more), 'full' (green), or 'none' without a target.
 */
export function stockState(article) {
  if (article.stockMode === 'level') return { ok: 'full', low: 'low', empty: 'empty' }[article.level] ?? 'full';
  if (article.stockMode !== 'amount' || !article.minStock) return 'none';
  if (article.stock === 0) return 'empty';
  if (article.stock >= article.minStock) return 'full';
  return article.stock * 2 < article.minStock ? 'low' : 'mid';
}

const STATE_LABELS = () => ({ empty: t('Empty', 'Leer'), low: t('Low', 'Knapp'), mid: t('Half full', 'Halb voll'), full: t('Full', 'Voll'), none: t('No target', 'Ohne Soll') });

/** "1/2 pk" with a target, "1 pk" without one. */
const stockText = (article) => article.minStock ? formatDecimal(article.stock / 1000) + '/' + stockLabel(article.minStock, article.unit) : stockLabel(article.stock, article.unit);

/** − amount + for articles kept by amount; three choices for articles kept by level. Both take the same place. */
function stockControl(article) {
  if (article.stockMode === 'amount') {
    return html`<div class="stock-control" role="group" aria-label="${t('Stock of ', 'Bestand von ') + articleName(article)}">
      <button type="button" class="icon-button stock-step" data-action="stock-adjust" data-id="${article.id}" data-direction="-1" aria-label="${t('Less ', 'Weniger ') + articleName(article)}"${raw(article.stock === 0 ? ' disabled' : '')}>${raw(icon('minus'))}</button>
      <span class="stock-value" data-state="${stockState(article)}" title="${STATE_LABELS()[stockState(article)]}">${stockText(article)}</span>
      <button type="button" class="icon-button stock-step" data-action="stock-adjust" data-id="${article.id}" data-direction="1" aria-label="${t('More ', 'Mehr ') + articleName(article)}">${raw(icon('plus'))}</button>
    </div>`;
  }
  return html`<div class="segmented stock-control stock-levels" role="group" aria-label="${t('Level of ', 'Füllstand von ') + articleName(article)}">${raw(Object.entries(LEVEL_LABELS()).map(([level, label]) =>
    html`<button type="button" data-action="stock-level" data-id="${article.id}" data-level="${level}" aria-pressed="${article.level === level}">${label}</button>`).join(''))}</div>`;
}

const editButton = (article) => html`<button type="button" class="icon-button" data-action="stock-edit" data-id="${article.id}" aria-haspopup="dialog" aria-label="${t('Edit ', 'Bearbeiten: ') + articleName(article)}" title="${t('Edit, delete …', 'Bearbeiten, löschen …')}">${raw(icon('more'))}</button>`;

/** − target + in the place of the stock control; articles kept by level have no target. */
function targetControl(article) {
  if (article.stockMode !== 'amount') return html`<span class="stock-control stock-no-target">${t('By level', 'Nach Füllstand')}</span>`;
  return html`<div class="stock-control target-control" role="group" aria-label="${t('Should have of ', 'Soll von ') + articleName(article)}">
      <button type="button" class="icon-button stock-step" data-action="target-adjust" data-id="${article.id}" data-direction="-1" aria-label="${t('Should have less ', 'Weniger Soll: ') + articleName(article)}"${raw(article.minStock ? '' : ' disabled')}>${raw(icon('minus'))}</button>
      <span class="stock-value">${article.minStock ? stockLabel(article.minStock, article.unit) : t('none', 'keins')}</span>
      <button type="button" class="icon-button stock-step" data-action="target-adjust" data-id="${article.id}" data-direction="1" aria-label="${t('Should have more ', 'Mehr Soll: ') + articleName(article)}">${raw(icon('plus'))}</button>
    </div>`;
}

function stockRow(article) {
  return html`<li class="row stock-row" data-low="${article.low}">
    <div class="row-body"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span></span></div>
    ${raw(targeting ? targetControl(article) : stockControl(article))}
    ${raw(editButton(article))}
  </li>`;
}

const byName = (a, b) => articleName(a).localeCompare(articleName(b), preferences().language);

/** The quick input of the stock: "3 pasta" sets what you have; a new name becomes an article. */
const quickAdd = () => html`<form autocomplete="off" class="card shopping-add" data-household-form="stock-add">
    <label class="sr-only" for="stock-input">${t('Add to the stock', 'Zum Vorrat hinzufügen')}</label>
    <input id="stock-input" name="text" maxlength="100" autocomplete="off" enterkeyhint="done" placeholder="${t('e.g. 3 pasta, 2 l milk', 'z. B. 3 Nudeln, 2 l Milch')}">
    <button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Add', 'Hinzufügen')}</span></button>
  </form>`;

/** True if the article passes the filters of the page. */
function matches(data, article) {
  if (filters.state === 'listed' ? !data.shopping.some((entry) => entry.articleId === article.id && !entry.checkedAt) :
    filters.state && stockState(article) !== filters.state) return false;
  if (filters.location && (article.locationId || 'none') !== filters.location) return false;
  if (filters.category && (article.categoryId || 'none') !== filters.category) return false;
  if (!search) return true;
  const text = [articleName(article), article.name, article.notes].join(' ').toLocaleLowerCase();
  return text.includes(search.toLocaleLowerCase());
}

/** Search and filters in the same bar as on the planner pages: state, storage location, category. */
function filterBar(data, kept) {
  const counts = {};
  for (const article of kept) counts[stockState(article)] = (counts[stockState(article)] ?? 0) + 1;
  const listed = kept.filter((article) => data.shopping.some((entry) => entry.articleId === article.id && !entry.checkedAt)).length;
  const option = (value, label, selected) => html`<option value="${value}"${raw(selected ? ' selected' : '')}>${label}</option>`;
  const select = (name, label, options) => html`<label class="select-field compact${raw(filters[name] ? ' is-active' : '')}">${raw(icon('filter'))}<span class="sr-only">${label}</span>
    <select data-stock-filter="${name}">${raw(options)}</select></label>`;
  const states = option('', t('State', 'Zustand'), !filters.state) +
    ['empty', 'low', 'mid', 'full', 'none'].map((state) => option(state, STATE_LABELS()[state] + ' (' + (counts[state] ?? 0) + ')', filters.state === state)).join('') +
    option('listed', t('On the shopping list', 'Auf der Einkaufsliste') + ' (' + listed + ')', filters.state === 'listed');
  const groups = (list, all, none) => option('', all, false) + data[list].map((group) => option(group.id, groupName(group), filters[list === 'locations' ? 'location' : 'category'] === group.id)).join('') +
    option('none', none, filters[list === 'locations' ? 'location' : 'category'] === 'none');
  const countButton = html`<button type="button" class="button ${targeting ? 'primary' : 'secondary'} stock-count-button" data-action="stock-targets" aria-pressed="${targeting}">${raw(icon(targeting ? 'check' : 'goal'))}<span>${targeting ? t('Done', 'Fertig') : t('Set targets', 'Soll festlegen')}</span></button>`;
  return html`<div class="toolbar stock-toolbar">
    <label class="search-field"><span class="sr-only">${t('Search the stock', 'Vorrat durchsuchen')}</span>
      <input id="stock-search" type="search" placeholder="${t('Search …', 'Suchen …')}" value="${search}" autocomplete="off"></label>
    ${raw(select('state', t('State', 'Zustand'), states))}
    ${raw(select('location', t('Storage location', 'Lagerort'), groups('locations', t('Location', 'Lagerort'), t('No location', 'Ohne Lagerort'))))}
    ${raw(select('category', t('Category', 'Kategorie'), groups('categories', t('Category', 'Kategorie'), t('No category', 'Ohne Kategorie'))))}
    ${raw(countButton)}
  </div>`;
}

export function stockPage(data) {
  // A deleted location or category no longer filters.
  if (filters.location && filters.location !== 'none' && !data.locations.some(({ id }) => id === filters.location)) filters.location = '';
  if (filters.category && filters.category !== 'none' && !data.categories.some(({ id }) => id === filters.category)) filters.category = '';
  const kept = data.articles.filter(tracked);
  const shown = kept.filter((article) => matches(data, article));
  const filtered = Boolean(search || filters.state || filters.location || filters.category);
  const hint = targeting ? html`<p class="hint stock-count-hint">${t('Set how much you want at home. Below it, the rest goes on the shopping list; having more is fine. Without a target, an article never goes on the list by itself.',
    'Lege fest, wie viel du zu Hause haben willst. Darunter kommt der Rest auf die Einkaufsliste, mehr zu haben ist in Ordnung. Ohne Soll kommt ein Artikel nie von selbst auf die Liste.')}</p>` : '';
  const groups = [...data.locations, { id: '', name: t('No location', 'Ohne Lagerort') }].map((location) => ({
    location, rows: shown.filter((article) => (article.locationId || '') === location.id).sort(byName)
  })).filter(({ rows }) => rows.length);
  const empty = filtered && kept.length ? t('Nothing matches these filters.', 'Nichts entspricht diesen Filtern.') :
    t('Nothing in stock yet. Type above what you have, e.g. “3 pasta”.', 'Noch nichts im Vorrat. Tippe oben ein, was du hast, z. B. „3 Nudeln“.');
  const heading = (location, rows) => html`<h3 class="shopping-group">${raw(location.private ? html`<span class="group-lock" title="${t('Private', 'Privat')}">${raw(icon('lock'))}</span>` : '')}${groupName(location)}<span class="count">${rows.length}</span></h3>`;
  const list = html`<section class="card list-card stock-list">
    <header class="card-head"><div class="card-title"><span class="tile-icon household">${raw(icon('box'))}</span><h2>${t('In stock', 'Bestand')}</h2><span class="count">${shown.length}</span></div></header>
    ${raw(groups.length ? groups.map(({ location, rows }) => heading(location, rows) + html`<ul class="rows">${raw(rows.map(stockRow).join(''))}</ul>`).join('') : html`<div class="empty">${raw(icon('box'))}<p>${empty}</p></div>`)}
  </section>`;
  // While taking stock: basic articles nobody needs can go at once, missing ones come back.
  const unused = data.articles.filter((article) => isUnusedBasic(data, article)).length;
  const missing = BASICS.some(([key, name]) => !data.articles.some((article) => article.key === key || article.name === name));
  const tidy = targeting && (unused || missing) ? html`<div class="stock-tidy">
    ${raw(unused ? html`<button type="button" class="button ghost" data-action="stock-remove-unused">${raw(icon('remove'))}<span>${t('Remove unused basics', 'Ungenutzte Grundartikel entfernen')} (${unused})</span></button>` : '')}
    ${raw(missing ? html`<button type="button" class="button ghost" data-action="stock-add-basics">${raw(icon('plus'))}<span>${t('Add basic stock', 'Grundausstattung ergänzen')}</span></button>` : '')}
  </div>` : '';
  // Articles only used on the shopping list: folded away, each can be taken into the stock in its editor.
  const others = data.articles.filter((article) => !tracked(article)).sort(byName);
  const listOnly = others.length && !filtered ? html`<details class="card today-section disclosure-card" data-tone="later">
    <summary class="section-title"><span class="tone-dot"></span><h2>${t('Only on the shopping list', 'Nur für die Einkaufsliste')}</h2><span class="count">${others.length}</span></summary>
    <p class="hint list-only-hint">${t('Not kept in stock. Open one to keep it in stock.', 'Nicht im Vorrat geführt. Öffne einen Artikel, um ihn in den Vorrat aufzunehmen.')}</p>
    <ul class="rows">${raw(others.map((article) => html`<li class="row stock-row list-only"><div class="row-body"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span></span></div>${raw(editButton(article))}</li>`).join(''))}</ul>
  </details>` : '';
  return quickAdd() + filterBar(data, kept) + hint + list + tidy + listOnly;
}

/** The quick input of the stock; the field stays ready for the next one. */
export async function submitStockAdd(form) {
  const input = form.elements.text;
  const text = input.value.trim();
  if (!text) return input.focus();
  try {
    if (await changeHousehold({ action: 'addStockItem', text }, true)) {
      const field = document.querySelector('#stock-input');
      if (field) {
        field.value = '';
        field.focus({ preventScroll: true });
      }
    }
  } catch (error) {
    notify(error.message, 'error');
  }
}

/* ----- Editor of an article ----- */

const dialog = document.querySelector('#household-article');
const form = dialog.querySelector('form');
const errorText = dialog.querySelector('#household-article-error');
let editingId;

function showError(message) {
  errorText.textContent = message;
  errorText.hidden = false;
}

function articleFields(article) {
  const mode = article?.stockMode ?? 'amount';
  const unit = article?.unit ?? 'piece';
  const data = household.data;
  const choice = (name, value, label, isChecked) => html`<label><input type="radio" name="${name}" value="${value}"${raw(isChecked ? ' checked' : '')}><span>${label}</span></label>`;
  // Most important first: the name and how it is kept; where it is comes after. What you have and should have
  // is never typed here: it changes in steps on the stock page (− / +, and under "Set targets").
  return html`<label class="field">${t('Name', 'Name')}<input name="name" required maxlength="80" autocomplete="off" placeholder="${t('e.g. coffee', 'z. B. Kaffee')}" value="${article ? articleName(article) : ''}"></label>
    <fieldset class="field"><legend>${t('Keep in stock', 'Im Vorrat führen')}</legend>
      <div class="segmented choice-switch">
        ${raw(choice('stockMode', 'amount', t('By amount', 'Menge'), mode === 'amount'))}
        ${raw(choice('stockMode', 'level', t('By level', 'Füllstand'), mode === 'level'))}
        ${raw(choice('stockMode', 'none', t('Not at all', 'Gar nicht'), mode === 'none'))}
      </div></fieldset>
    <label class="field" id="article-unit">${t('Unit', 'Einheit')}<select name="unit">${raw(Object.entries(UNIT_NAMES()).map(([value, label]) => html`<option value="${value}"${raw(value === unit ? ' selected' : '')}>${label}</option>`).join(''))}</select></label>
    <fieldset class="field" data-mode="level"><legend>${t('Level', 'Füllstand')}</legend>
      <div class="segmented choice-switch">${raw(Object.entries(LEVEL_LABELS()).map(([level, label]) => choice('level', level, label, (article?.level ?? 'ok') === level)).join(''))}</div></fieldset>
    <p class="hint" id="article-mode-hint"></p>
    <div class="grid-2">
      <label class="field">${t('Location', 'Lagerort')}<select name="locationId">${raw(groupOptions(data.locations, article?.locationId, t('No location', 'Ohne Lagerort')))}</select></label>
      <label class="field">${t('Category', 'Kategorie')} <span class="optional">${t('for the list', 'für die Liste')}</span><select name="categoryId">${raw(groupOptions(data.categories, article?.categoryId, t('No category', 'Ohne Kategorie')))}</select></label>
    </div>
    <label class="field">${t('Note', 'Notiz')} <span class="optional">${t('optional', 'optional')}</span><textarea name="notes" maxlength="1000" rows="2" placeholder="${t('e.g. the brand you like', 'z. B. die Marke, die du magst')}">${article?.notes ?? ''}</textarea></label>`;
}

/** Shows the fields that belong to the chosen way of keeping the stock. */
function updateMode() {
  const mode = form.elements.stockMode.value;
  for (const part of dialog.querySelectorAll('[data-mode]')) {
    part.hidden = part.dataset.mode !== mode;
    for (const input of part.querySelectorAll('input')) input.disabled = part.hidden;
  }
  dialog.querySelector('#article-unit').hidden = mode === 'level';
  dialog.querySelector('#article-mode-hint').textContent = {
    amount: t('Change what you have with − / + in the stock, and what you should have under “Set targets”.',
      'Was du hast, änderst du im Vorrat mit − / +, was du haben sollst unter „Soll festlegen“.'),
    level: t('For things you do not count, like salt. “Low” and “Empty” put it on the shopping list.', 'Für Dinge, die man nicht zählt, wie Salz. „Knapp“ und „Leer“ setzen ihn auf die Einkaufsliste.'),
    none: t('Only for the shopping list; it does not appear in the stock.', 'Nur für die Einkaufsliste; er erscheint nicht im Vorrat.')
  }[mode];
}

/** Opens the editor of an article (`id`), or of a new one. */
export function openArticleEditor(id) {
  const article = id ? household.data?.articles.find((entry) => entry.id === id) : undefined;
  if (id && !article) return;
  editingId = article?.id;
  dialog.querySelector('#household-article-title').textContent = article ? t('Edit article', 'Artikel bearbeiten') : t('New article', 'Neuer Artikel');
  dialog.querySelector('#delete-article').hidden = !article;
  errorText.hidden = true;
  dialog.querySelector('#household-article-fields').innerHTML = articleFields(article);
  updateMode();
  if (!dialog.open) dialog.showModal();
  if (!article) form.elements.name.focus();
}

form.addEventListener('change', (event) => {
  if (event.target.name === 'stockMode') updateMode();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorText.hidden = true;
  const elements = form.elements;
  const mode = elements.stockMode.value;
  const fields = {
    // An untouched name shown in English stays the stored one.
    name: editingId && elements.name.value === elements.name.defaultValue ? household.data.articles.find(({ id }) => id === editingId)?.name ?? elements.name.value : elements.name.value,
    categoryId: elements.categoryId.value, locationId: elements.locationId.value,
    stockMode: mode, unit: elements.unit.value, notes: elements.notes.value
  };
  if (mode === 'level') fields.level = elements.level.value;
  try {
    if (await changeHousehold({ action: 'saveArticle', ...(editingId ? { id: editingId } : {}), fields }, true)) {
      dialog.close();
      notify(editingId ? t('Article saved', 'Artikel gespeichert') : t('Article added', 'Artikel angelegt'));
    }
  } catch (error) {
    showError(error.message);
  }
});

/** Deletes the article (and its entries on the list) right away and offers to undo it. */
dialog.querySelector('#delete-article').addEventListener('click', async () => {
  const data = household.data;
  const article = data?.articles.find(({ id }) => id === editingId);
  if (!article) return;
  const { low, ...stored } = article;
  const backup = { articles: [structuredClone(stored)], shopping: structuredClone(data.shopping.filter((entry) => entry.articleId === article.id)) };
  try {
    if (!await changeHousehold({ action: 'deleteArticle', id: article.id }, true)) return;
    dialog.close();
    notify(t('“' + articleName(article) + '” deleted', '„' + articleName(article) + '“ gelöscht'), 'info', 8000, {
      label: t('Undo', 'Rückgängig'),
      run: () => changeHousehold({ action: 'restore', ...backup }, true).catch((error) => notify(error.message, 'error'))
    });
  } catch (error) {
    showError(error.message);
  }
});

/* ----- Actions on the page ----- */

export const stockActions = {
  'stock-adjust': ({ id, direction }) => {
    const article = household.data?.articles.find((entry) => entry.id === id);
    return article && changeHousehold({ action: 'adjustStock', id, delta: STEP[article.unit] * Number(direction) }, true);
  },
  'stock-level': ({ id, level }) => changeHousehold({ action: 'setLevel', id, level }, true),
  'stock-edit': ({ id }) => openArticleEditor(id),
  'stock-new': () => household.data && openArticleEditor(),
  'stock-targets': () => {
    targeting = !targeting;
    redrawHousehold();
  },
  'target-adjust': ({ id, direction }) => {
    const article = household.data?.articles.find((entry) => entry.id === id);
    return article && changeHousehold({ action: 'adjustTarget', id, delta: STEP[article.unit] * Number(direction) }, true);
  },
  'stock-add-basics': () => changeHousehold({ action: 'addBasics' }, true).then(() => notify(t('Basic stock added', 'Grundausstattung ergänzt'))),
  'stock-remove-unused': () => {
    const count = household.data ? household.data.articles.filter((article) => isUnusedBasic(household.data, article)).length : 0;
    const before = household.data?.articles.filter((article) => isUnusedBasic(household.data, article)).map(({ low, ...stored }) => stored) ?? [];
    return changeHousehold({ action: 'removeUnusedBasics' }, true).then(() => notify(t(count + ' unused basics removed', count + ' ungenutzte Grundartikel entfernt'), 'info', 8000, {
      label: t('Undo', 'Rückgängig'),
      run: () => changeHousehold({ action: 'restore', articles: before }, true).catch((error) => notify(error.message, 'error'))
    }));
  }
};

/* ----- The filter bar ----- */

document.addEventListener('change', (event) => {
  const name = event.target.dataset?.stockFilter;
  if (!name) return;
  filters = { ...filters, [name]: event.target.value };
  remember('stockFilters', filters);
  redrawHousehold();
});
document.addEventListener('input', (event) => {
  if (event.target.id !== 'stock-search') return;
  search = event.target.value;
  redrawHousehold();
});
