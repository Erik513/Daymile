/**
 * The stock of the household: articles grouped by storage location, kept by amount (− / +)
 * or by level (in stock / low / empty), and the editor of an article. An article that runs
 * low goes on the shopping list by itself (see model/household/commands.mjs).
 */
import { notify } from './dialogs.mjs';
import { formatDecimal, html, parseDecimal, raw } from './format.mjs';
import { BASICS, isUnusedBasic } from '../../../model/household/basics.mjs';
import { articleName, groupName, groupOptions, stockLabel, UNIT_LABELS, UNIT_NAMES } from './household-format.mjs';
import { changeHousehold, household, redrawHousehold } from './household-store.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { remember, remembered } from './remember.mjs';

/** Show only articles that are low (the filter of the page, kept across visits). */
let lowOnly = remembered('stockLowOnly', false);
/** "Take stock": every article with fields for what you have and what you should have. */
let counting = false;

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

/** "Low" or "Empty" next to the name, only for articles that should be there; nothing while there is enough. */
function stateBadge(article) {
  const empty = article.stockMode === 'amount' ? article.stock === 0 && article.minStock > 0 : article.level === 'empty';
  if (empty) return html`<span class="badge" data-status="overdue">${t('Empty', 'Leer')}</span>`;
  return article.low ? html`<span class="badge" data-status="dueSoon">${t('Low', 'Knapp')}</span>` : '';
}

/** The second line of every row: "Should have 4 pk", "No target" or "By level". */
const targetLine = (article) => html`<span class="row-meta">${article.stockMode === 'level' ? t('By level', 'Nach Füllstand') : article.minStock != null ?
  t('Should have ', 'Soll ') + stockLabel(article.minStock, article.unit) : t('No target', 'Kein Soll')}</span>`;

/** − amount + for articles kept by amount; three choices for articles kept by level. Both take the same place. */
function stockControl(article) {
  if (article.stockMode === 'amount') {
    return html`<div class="stock-control" role="group" aria-label="${t('Stock of ', 'Bestand von ') + articleName(article)}">
      <button type="button" class="icon-button stock-step" data-action="stock-adjust" data-id="${article.id}" data-direction="-1" aria-label="${t('Less ', 'Weniger ') + articleName(article)}"${raw(article.stock === 0 ? ' disabled' : '')}>${raw(icon('minus'))}</button>
      <span class="stock-value">${stockLabel(article.stock, article.unit)}</span>
      <button type="button" class="icon-button stock-step" data-action="stock-adjust" data-id="${article.id}" data-direction="1" aria-label="${t('More ', 'Mehr ') + articleName(article)}">${raw(icon('plus'))}</button>
    </div>`;
  }
  return html`<div class="segmented stock-control stock-levels" role="group" aria-label="${t('Level of ', 'Füllstand von ') + articleName(article)}">${raw(Object.entries(LEVEL_LABELS()).map(([level, label]) =>
    html`<button type="button" data-action="stock-level" data-id="${article.id}" data-level="${level}" aria-pressed="${article.level === level}">${label}</button>`).join(''))}</div>`;
}

const editButton = (article) => html`<button type="button" class="icon-button" data-action="stock-edit" data-id="${article.id}" aria-haspopup="dialog" aria-label="${t('Edit ', 'Bearbeiten: ') + articleName(article)}" title="${t('Edit, delete …', 'Bearbeiten, löschen …')}">${raw(icon('more'))}</button>`;

/** Have / should have as two fields; saved when the field is left (Enter jumps to the next one). */
function countFields(article) {
  if (article.stockMode !== 'amount') return stockControl(article);
  const field = (name, value, label) => html`<label class="count-field"><span class="sr-only">${label + ' ' + articleName(article)}</span>
    <input data-stock-field="${name}" data-id="${article.id}" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="${value == null ? '' : formatDecimal(value / 1000)}"${raw(name === 'target' ? ' placeholder="–"' : '')}></label>`;
  return html`<div class="count-fields">${raw(field('stock', article.stock, t('Have', 'Ist')))}${raw(field('target', article.minStock, t('Should have', 'Soll')))}<span class="count-unit">${UNIT_LABELS()[article.unit]}</span></div>`;
}

function stockRow(article) {
  return html`<li class="row stock-row${raw(counting ? ' is-counting' : '')}" data-low="${article.low}">
    <div class="row-body"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span>${raw(stateBadge(article))}</span>${raw(counting ? '' : targetLine(article))}</div>
    ${raw(counting ? countFields(article) : stockControl(article))}
    ${raw(editButton(article))}
  </li>`;
}

const byName = (a, b) => articleName(a).localeCompare(articleName(b), preferences().language);

/** The quick input of the stock: "3 pasta" sets what you have; a new name becomes an article. */
const quickAdd = () => html`<form class="card shopping-add" data-household-form="stock-add">
    <label class="sr-only" for="stock-input">${t('Add to the stock', 'Zum Vorrat hinzufügen')}</label>
    <input id="stock-input" name="text" maxlength="100" autocomplete="off" enterkeyhint="done" placeholder="${t('e.g. 3 pasta, 2 l milk', 'z. B. 3 Nudeln, 2 l Milch')}">
    <button type="submit" class="button primary">${raw(icon('plus'))}<span>${t('Add', 'Hinzufügen')}</span></button>
  </form>`;

export function stockPage(data) {
  const kept = data.articles.filter(tracked);
  const low = kept.filter((article) => article.low);
  const shown = lowOnly ? low : kept;
  const filter = html`<div class="segmented" role="group" aria-label="${t('Filter stock', 'Vorrat filtern')}">
    <button type="button" data-action="stock-filter" data-filter="all" aria-pressed="${!lowOnly}">${t('All', 'Alle')}<span class="count">${kept.length}</span></button>
    <button type="button" data-action="stock-filter" data-filter="low" aria-pressed="${lowOnly}">${t('Low', 'Knapp')}<span class="count">${low.length}</span></button></div>`;
  const countButton = html`<button type="button" class="button ${counting ? 'primary' : 'secondary'}" data-action="stock-count" aria-pressed="${counting}">${raw(icon(counting ? 'check' : 'edit'))}<span>${counting ? t('Done', 'Fertig') : t('Take stock', 'Erfassen')}</span></button>`;
  const toolbar = html`<div class="stock-toolbar">${raw(filter)}${raw(countButton)}</div>`;
  const hint = counting ? html`<p class="hint stock-count-hint">${t('Have: what is there now. Should have: how much you want at home. Below it, the rest goes on the shopping list; more is fine. Empty “should have”: never on the list.',
    'Ist: was gerade da ist. Soll: wie viel du zu Hause haben willst. Darunter kommt der Rest auf die Einkaufsliste, mehr ist in Ordnung. Leeres Soll: nie auf die Liste.')}</p>` : '';
  const groups = [...data.locations, { id: '', name: t('No location', 'Ohne Lagerort') }].map((location) => ({
    location, rows: shown.filter((article) => (article.locationId || '') === location.id).sort(byName)
  })).filter(({ rows }) => rows.length);
  const empty = lowOnly && kept.length ? t('Nothing is running low.', 'Nichts ist knapp.') :
    t('Nothing in stock yet. Type above what you have, e.g. “3 pasta”.', 'Noch nichts im Vorrat. Tippe oben ein, was du hast, z. B. „3 Nudeln“.');
  const columns = counting ? html`<span class="count-head" aria-hidden="true"><span>${t('Have', 'Ist')}</span><span>${t('Should', 'Soll')}</span></span>` : '';
  const heading = (location, rows) => html`<h3 class="shopping-group">${raw(location.private ? html`<span class="group-lock" title="${t('Private', 'Privat')}">${raw(icon('lock'))}</span>` : '')}${groupName(location)}<span class="count">${rows.length}</span>${raw(columns)}</h3>`;
  const list = html`<section class="card list-card stock-list">
    <header class="card-head"><div class="card-title"><span class="tile-icon household">${raw(icon('box'))}</span><h2>${t('In stock', 'Bestand')}</h2><span class="count">${shown.length}</span></div></header>
    ${raw(groups.length ? groups.map(({ location, rows }) => heading(location, rows) + html`<ul class="rows">${raw(rows.map(stockRow).join(''))}</ul>`).join('') : html`<div class="empty">${raw(icon('box'))}<p>${empty}</p></div>`)}
  </section>`;
  // While taking stock: basic articles nobody needs can go at once, missing ones come back.
  const unused = data.articles.filter((article) => isUnusedBasic(data, article)).length;
  const missing = BASICS.some(([key, name]) => !data.articles.some((article) => article.key === key || article.name === name));
  const tidy = counting && (unused || missing) ? html`<div class="stock-tidy">
    ${raw(unused ? html`<button type="button" class="button ghost" data-action="stock-remove-unused">${raw(icon('remove'))}<span>${t('Remove unused basics', 'Ungenutzte Grundartikel entfernen')} (${unused})</span></button>` : '')}
    ${raw(missing ? html`<button type="button" class="button ghost" data-action="stock-add-basics">${raw(icon('plus'))}<span>${t('Add basic stock', 'Grundausstattung ergänzen')}</span></button>` : '')}
  </div>` : '';
  // Articles only used on the shopping list: folded away, each can be taken into the stock in its editor.
  const others = data.articles.filter((article) => !tracked(article)).sort(byName);
  const listOnly = others.length && !lowOnly ? html`<details class="card today-section disclosure-card" data-tone="later">
    <summary class="section-title"><span class="tone-dot"></span><h2>${t('Only on the shopping list', 'Nur für die Einkaufsliste')}</h2><span class="count">${others.length}</span></summary>
    <p class="hint list-only-hint">${t('Not kept in stock. Open one to keep it in stock.', 'Nicht im Vorrat geführt. Öffne einen Artikel, um ihn in den Vorrat aufzunehmen.')}</p>
    <ul class="rows">${raw(others.map((article) => html`<li class="row stock-row list-only"><div class="row-body"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span></span></div>${raw(editButton(article))}</li>`).join(''))}</ul>
  </details>` : '';
  return quickAdd() + toolbar + hint + list + tidy + listOnly;
}

/** Saves a field of "take stock" (have or should have) when it is left. */
export async function saveStockField(input) {
  const { stockField, id } = input.dataset;
  const text = input.value.trim();
  if (text === input.defaultValue.trim()) return;
  const value = text === '' ? '' : parseDecimal(text);
  if (stockField === 'stock' && text === '') return void (input.value = input.defaultValue);
  if (value !== '' && !(value >= 0)) {
    notify(t('Enter a number, e.g. 2 or 0.5', 'Gib eine Zahl ein, z. B. 2 oder 0,5'), 'error');
    input.value = input.defaultValue;
    return;
  }
  try {
    await changeHousehold(stockField === 'stock' ? { action: 'setStock', id, stock: value } : { action: 'setTarget', id, target: value }, true);
  } catch (error) {
    notify(error.message, 'error');
    input.value = input.defaultValue;
  }
}

/** Enter in a field of "take stock" moves on to the next field. */
export function nextStockField(input) {
  const fields = [...document.querySelectorAll('[data-stock-field]')];
  const next = fields[fields.indexOf(input) + 1];
  if (next) {
    next.focus();
    next.select();
  } else input.blur();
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

const decimalValue = (amount) => amount == null ? '' : formatDecimal(amount / 1000);

function articleFields(article) {
  const mode = article?.stockMode ?? 'amount';
  const unit = article?.unit ?? 'piece';
  const data = household.data;
  const choice = (name, value, label, isChecked) => html`<label><input type="radio" name="${name}" value="${value}"${raw(isChecked ? ' checked' : '')}><span>${label}</span></label>`;
  // Most important first: the name, how it is kept and what you have and should have; where it is comes after.
  return html`<label class="field">${t('Name', 'Name')}<input name="name" required maxlength="80" autocomplete="off" placeholder="${t('e.g. coffee', 'z. B. Kaffee')}" value="${article ? articleName(article) : ''}"></label>
    <fieldset class="field"><legend>${t('Keep in stock', 'Im Vorrat führen')}</legend>
      <div class="segmented choice-switch">
        ${raw(choice('stockMode', 'amount', t('By amount', 'Menge'), mode === 'amount'))}
        ${raw(choice('stockMode', 'level', t('By level', 'Füllstand'), mode === 'level'))}
        ${raw(choice('stockMode', 'none', t('Not at all', 'Gar nicht'), mode === 'none'))}
      </div></fieldset>
    <div class="stock-pair" data-mode="amount">
      <label class="field">${t('Have', 'Ist')} <span class="optional">${t('there now', 'jetzt da')}</span><input name="stock" inputmode="decimal" autocomplete="off" value="${decimalValue(article?.stock ?? 0)}"></label>
      <label class="field">${t('Should have', 'Soll')} <span class="optional">${t('at home', 'zu Hause')}</span><input name="minStock" inputmode="decimal" autocomplete="off" placeholder="${t('none', 'keins')}" value="${decimalValue(article?.minStock)}"></label>
      <label class="field" id="article-unit">${t('Unit', 'Einheit')}<select name="unit">${raw(Object.entries(UNIT_NAMES()).map(([value, label]) => html`<option value="${value}"${raw(value === unit ? ' selected' : '')}>${label}</option>`).join(''))}</select></label>
    </div>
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
  dialog.querySelector('#article-mode-hint').textContent = {
    amount: t('Below “should have”, the missing amount goes on the shopping list by itself. Having more is fine. No “should have”: it never goes on the list by itself.',
      'Unter dem Soll kommt die fehlende Menge von selbst auf die Einkaufsliste. Mehr zu haben ist in Ordnung. Ohne Soll kommt er nie von selbst auf die Liste.'),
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

/** A typed amount: '' stays '', anything else must be a number of at least 0. */
function typedAmount(input, label) {
  const text = input.value.trim();
  if (!text) return '';
  const value = parseDecimal(text);
  if (!(value >= 0)) throw new Error(t(label[0] + ' must be a number, e.g. 2 or 0.5', label[1] + ' muss eine Zahl sein, z. B. 2 oder 0,5'));
  return value;
}

form.addEventListener('change', (event) => {
  if (event.target.name === 'stockMode') updateMode();
  // Grams and kilograms (millilitres and litres) convert: the typed amounts follow the unit.
  if (event.target.name === 'unit') {
    const factor = { 'g>kg': 1 / 1000, 'kg>g': 1000, 'ml>l': 1 / 1000, 'l>ml': 1000 }[form.dataset.unit + '>' + event.target.value];
    for (const name of ['stock', 'minStock']) {
      const input = form.elements[name];
      const value = parseDecimal(input.value);
      if (factor && input.value.trim() && value >= 0) input.value = formatDecimal(Math.round(value * factor * 1000) / 1000);
    }
  }
  form.dataset.unit = form.elements.unit.value;
});
form.addEventListener('focusin', () => { form.dataset.unit ??= form.elements.unit.value; });

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorText.hidden = true;
  const elements = form.elements;
  const mode = elements.stockMode.value;
  let fields;
  try {
    fields = {
      // An untouched name shown in English stays the stored one.
      name: editingId && elements.name.value === elements.name.defaultValue ? household.data.articles.find(({ id }) => id === editingId)?.name ?? elements.name.value : elements.name.value,
      categoryId: elements.categoryId.value, locationId: elements.locationId.value,
      stockMode: mode, unit: elements.unit.value, notes: elements.notes.value
    };
    if (mode === 'amount') {
      fields.stock = typedAmount(elements.stock, ['The stock', 'Das Ist']) || 0;
      fields.minStock = typedAmount(elements.minStock, ['The target', 'Das Soll']);
    }
    if (mode === 'level') fields.level = elements.level.value;
  } catch (error) {
    showError(error.message);
    return;
  }
  try {
    if (await changeHousehold({ action: 'saveArticle', ...(editingId ? { id: editingId } : {}), fields }, true)) {
      dialog.close();
      delete form.dataset.unit;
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

dialog.addEventListener('close', () => { delete form.dataset.unit; });

/* ----- Actions on the page ----- */

export const stockActions = {
  'stock-adjust': ({ id, direction }) => {
    const article = household.data?.articles.find((entry) => entry.id === id);
    return article && changeHousehold({ action: 'adjustStock', id, delta: STEP[article.unit] * Number(direction) }, true);
  },
  'stock-level': ({ id, level }) => changeHousehold({ action: 'setLevel', id, level }, true),
  'stock-edit': ({ id }) => openArticleEditor(id),
  'stock-new': () => household.data && openArticleEditor(),
  'stock-count': () => {
    counting = !counting;
    redrawHousehold();
  },
  'stock-add-basics': () => changeHousehold({ action: 'addBasics' }, true).then(() => notify(t('Basic stock added', 'Grundausstattung ergänzt'))),
  'stock-remove-unused': () => {
    const count = household.data ? household.data.articles.filter((article) => isUnusedBasic(household.data, article)).length : 0;
    const before = household.data?.articles.filter((article) => isUnusedBasic(household.data, article)).map(({ low, ...stored }) => stored) ?? [];
    return changeHousehold({ action: 'removeUnusedBasics' }, true).then(() => notify(t(count + ' unused basics removed', count + ' ungenutzte Grundartikel entfernt'), 'info', 8000, {
      label: t('Undo', 'Rückgängig'),
      run: () => changeHousehold({ action: 'restore', articles: before }, true).catch((error) => notify(error.message, 'error'))
    }));
  },
  'stock-filter': ({ filter }) => {
    lowOnly = filter === 'low';
    remember('stockLowOnly', lowOnly);
    redrawHousehold();
  }
};
