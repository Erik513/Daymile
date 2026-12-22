/**
 * The stock of the household: articles grouped by storage location, kept by amount (− / +)
 * or by level (in stock / low / empty), and the editor of an article. An article that runs
 * low goes on the shopping list by itself (see model/household/commands.mjs).
 */
import { notify, notifyUndo, showError } from '../ui/dialogs.mjs';
import { DECIMAL_PATTERN, flag, formatDecimal, html, parseDecimal, raw } from '../core/format.mjs';
import { BASICS, isUnusedBasic } from '../../../../model/household/basics.mjs';
import { stockAt, targetStock } from '../../../../model/household/articles.mjs';
import { articleName, groupName, groupOptions, stockLabel, UNIT_NAMES, UNIT_STEPS } from './household-format.mjs';
import { articleById, changeHousehold, household, redrawHousehold } from './household-store.mjs';
import { chosenPeople, hasPeople, isShown, personChips, personFilter, personTags } from './household-people.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { holdEntry, placed } from '../core/hold.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { cardHead, countBadge, emptyState, searchField, segmented, selectField, toggle } from '../ui/blocks.mjs';

/** The filters of the page (kept across visits): what to show, storage location and category; the search is not kept. */
let filters = { state: '', location: '', category: '', ...remembered('stockFilters', {}) };
if (!['', 'missing', 'listed'].includes(filters.state)) filters.state = '';
/** Whether the selects for location and category are shown. */
let filtersOpen = Boolean(filters.location || filters.category);
/** Which groups are open (by location id, '' for no location, 'list-only' for the shopping-list articles), on this device. */
const folds = remembered('stockFolds', {});
const isOpen = (key, fallback) => folds[key] ?? fallback;
let search = '';
let introSeen = remembered('stockIntroSeen', false);

const LEVEL_LABELS = () => ({ ok: t('Full', 'Da'), low: t('Low', 'Knapp'), empty: t('Empty', 'Leer') });
/** One tap on the level goes on to the next one. */
const NEXT_LEVEL = { ok: 'low', low: 'empty', empty: 'ok' };

const tracked = (article) => article.stockMode !== 'none';

/**
 * How full an article is, for its colour and the filter: 'empty' (red), 'low' (orange, half of what it
 * should be or less: it goes on the list), 'mid' (yellow, more than half), 'full' (green), or 'none' without a target.
 */
function stockState(article) {
  if (article.stockMode === 'level') return { ok: 'full', low: 'low', empty: 'empty' }[article.level] ?? 'full';
  if (article.stockMode !== 'amount' || !article.minStock) return 'none';
  const have = targetStock(article);
  if (have === 0) return 'empty';
  if (have >= article.minStock) return 'full';
  return have * 2 <= article.minStock ? 'low' : 'mid';
}

/** Whether the article is missing or running low (it then stands at the top). */
const isMissing = (article) => ['empty', 'low'].includes(stockState(article));

const STATE_LABELS = () => ({ empty: t('Empty', 'Leer'), low: t('Low', 'Knapp'), mid: t('More than half', 'Mehr als halb'), full: t('Full', 'Voll'), none: t('No target', 'Ohne Soll') });

/** Below the name, coloured by how full it is: "1/2 pk" (have/should have); nothing without a target. */
function stateLine(article) {
  // With two locations the row shows what is here, this line what the target counts: the total or one location.
  const place = household.data.locations.find(({ id }) => id === article.targetLocationId);
  const total = place ? ' · ' + groupName(place) : article.otherLocationId ? t(' total', ' gesamt') : '';
  if (article.stockMode === 'amount' && !article.minStock && total) return html`<span class="stock-state">${stockLabel(article.stock, article.unit) + total}</span>`;
  // An empty slot keeps every row the same height.
  if (article.stockMode !== 'amount' || !article.minStock) return html`<span class="stock-state is-empty" aria-hidden="true">&nbsp;</span>`;
  const state = stockState(article);
  return html`<span class="stock-state" data-state="${state}" title="${STATE_LABELS()[state]}">${formatDecimal(targetStock(article) / 1000) + '/' + stockLabel(article.minStock, article.unit) + total}<span class="sr-only"> · ${STATE_LABELS()[state]}</span></span>`;
}

/** The same − value + frame for what you have and what you should have. */
function stepControl(article, { action, className = '', label, less, more, value, canLess, location = '' }) {
  const name = articleName(article);
  const step = (direction, text, symbol, enabled) => html`<button type="button" class="icon-button stock-step" data-action="${action}" data-id="${article.id}" data-location="${location}" data-direction="${direction}" aria-label="${text + name}"${flag('disabled', !enabled)}>${raw(icon(symbol))}</button>`;
  return html`<div class="stock-control${className}" role="group" aria-label="${label + name}">
      ${raw(step(-1, less, 'minus', canLess))}
      <span class="stock-value">${value}</span>
      ${raw(step(1, more, 'plus', true))}
    </div>`;
}

/** − amount + for articles kept by amount; the level as one button for the others. Both take the same place. */
function stockControl(article, location) {
  const name = articleName(article);
  if (article.stockMode === 'amount') {
    const here = stockAt(article, location);
    const step = (direction, text, symbol, enabled) => html`<button type="button" class="icon-button stock-step" data-action="stock-adjust" data-id="${article.id}" data-location="${location}" data-direction="${direction}" aria-label="${text + name}"${flag('disabled', !enabled)}>${raw(icon(symbol))}</button>`;
    return html`<div class="stock-control" role="group" aria-label="${t('Stock of ', 'Bestand von ') + name}">
      ${raw(step(-1, t('Less ', 'Weniger '), 'minus', here > 0))}
      <span class="stock-value">${stockLabel(here, article.unit)}</span>
      ${raw(step(1, t('More ', 'Mehr '), 'plus', true))}
    </div>`;
  }
  const level = article.level ?? 'ok';
  const next = NEXT_LEVEL[level];
  return html`<button type="button" class="stock-control stock-level" data-action="stock-level" data-id="${article.id}" data-level="${next}" data-state="${level}" aria-label="${name + ': ' + LEVEL_LABELS()[level] + '. ' + t('Tap for ', 'Tippen für ') + LEVEL_LABELS()[next]}">${LEVEL_LABELS()[level]}</button>`;
}

/** One line: the name (opens the article) and one control. */
function stockRow(article, location) {
  return html`<li class="row stock-row" data-stock="${stockState(article)}">
    <div class="row-body"><button type="button" class="row-main" data-action="stock-edit" data-id="${article.id}" aria-haspopup="dialog"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span>${raw(personTags(household.data, article))}</span>${raw(stateLine(article))}</button></div>
    ${raw(stockControl(article, location))}
  </li>`;
}

const byName = (a, b) => articleName(a).localeCompare(articleName(b), preferences().language);

const listed = (data, article) => data.shopping.some((entry) => entry.articleId === article.id && !entry.checkedAt);

/** True if the article passes the filters of the page. */
function matches(data, article) {
  if (!isShown(article.forIds, data)) return false;
  if (filters.state === 'missing' && !isMissing(placed('stock', article))) return false;
  if (filters.state === 'listed' && !listed(data, article)) return false;
  if (filters.location && (article.locationId || 'none') !== filters.location && article.otherLocationId !== filters.location) return false;
  if (filters.category && (article.categoryId || 'none') !== filters.category) return false;
  if (!search) return true;
  const text = [articleName(article), article.name, article.notes].join(' ').toLocaleLowerCase();
  return text.includes(search.toLocaleLowerCase());
}

/** Search with a filter button (storage location, category), and below it what to show. */
function filterBar(data, kept) {
  const option = (value, label, selected) => html`<option value="${value}"${flag('selected', selected)}>${label}</option>`;
  const select = (name, label, list, none) => selectField({ iconName: 'filter', label, active: filters[name], control: html`<select data-stock-filter="${name}" title="${label}">${raw(
    option('', label + ': ' + t('all', 'alle'), !filters[name]) + data[list].map((group) => option(group.id, groupName(group), filters[name] === group.id)).join('') +
    option('none', none, filters[name] === 'none'))}</select>` });
  const missing = kept.filter(isMissing).length;
  const active = Boolean(filters.location || filters.category);
  return html`<div class="stock-filter"><div class="toolbar stock-toolbar">
    ${raw(searchField({ id: 'stock-search', label: t('Search the stock', 'Vorrat durchsuchen'), value: search }))}
    <button type="button" class="icon-button stock-filter-button${raw(active ? ' is-active' : '')}" data-action="stock-filters" aria-expanded="${filtersOpen}" aria-label="${t('Filter by location and category', 'Nach Lagerort und Kategorie filtern')}" title="${t('Filter', 'Filtern')}">${raw(icon('filter'))}</button>
  </div>
  ${raw(filtersOpen ? html`<div class="toolbar stock-selects">${raw(select('location', t('Location', 'Lagerort'), 'locations', t('No location', 'Ohne Lagerort')))}${raw(select('category', t('Category', 'Kategorie'), 'categories', t('No category', 'Ohne Kategorie')))}</div>` : '')}
  ${raw(segmented({ label: t('Show', 'Anzeigen'), action: 'stock-show', key: 'show', className: 'stock-show', active: filters.state || 'all',
    options: [['all', t('All', 'Alle')], ['missing', t('Missing', 'Fehlt') + (missing ? ' (' + missing + ')' : '')], ['listed', t('On the list', 'Auf der Liste')]] }))}</div>`;
}

export function stockPage(data) {
  // A deleted location or category no longer filters.
  if (filters.location && filters.location !== 'none' && !data.locations.some(({ id }) => id === filters.location)) filters.location = '';
  if (filters.category && filters.category !== 'none' && !data.categories.some(({ id }) => id === filters.category)) filters.category = '';
  // With a person chosen, counts and empty texts are about their things only.
  const kept = data.articles.filter((article) => tracked(article) && isShown(article.forIds, data));
  const shown = kept.filter((article) => matches(data, article));
  const filtered = Boolean(search || filters.state || filters.location || filters.category);
  const groups = [...data.locations, { id: '', name: t('No location', 'Ohne Lagerort') }].map((location) => ({
    location, rows: shown.filter((article) => (article.locationId || '') === location.id || (location.id && article.otherLocationId === location.id)).sort(byName)
  })).filter(({ rows }) => rows.length);
  const newButton = (label) => html`<button type="button" class="button primary small" data-action="stock-new" aria-label="${t('New article', 'Neuer Artikel')}" title="${t('New article', 'Neuer Artikel')}">${raw(icon('plus'))}<span>${label}</span></button>`;
  // Each location folds (at first only a single one is open); while searching or filtering every group with a match is open.
  const group = (location, rows) => html`<details class="stock-group" data-fold="${location.id}"${flag('open', filtered || isOpen(location.id, groups.length === 1))}>
    <summary class="shopping-group">${raw(location.private ? html`<span class="group-lock" title="${t('Private', 'Privat')}">${raw(icon('lock'))}</span>` : '')}${groupName(location)}<span class="count">${rows.length}</span>
      <button type="button" class="icon-button group-add" data-action="stock-new" data-location="${location.id}" aria-label="${t('New article in ', 'Neuer Artikel in ') + groupName(location)}" title="${t('New article here', 'Neuer Artikel hier')}">${raw(icon('plus'))}</button></summary>
    <ul class="rows">${raw(rows.map((article) => stockRow(article, location.id)).join(''))}</ul></details>`;
  // Nothing kept yet: no filters over an empty page, but the two ways to fill it.
  const blank = !data.articles.some(tracked);
  const empty = blank ? t('Nothing in stock yet. Start with the usual basics and remove what you do not need, or add your own articles.', 'Noch nichts im Vorrat. Starte mit der üblichen Grundausstattung und lösche, was du nicht brauchst, oder lege eigene Artikel an.') :
    filtered && kept.length ? t('Nothing matches these filters.', 'Nichts entspricht diesen Filtern.') : t('Nothing in stock is assigned to this person.', 'Dieser Person ist im Vorrat nichts zugeordnet.');
  const basics = blank ? html`<div class="stock-start"><button type="button" class="button primary" data-action="stock-add-basics">${raw(icon('plus'))}<span>${t('Add basic stock', 'Grundausstattung hinzufügen')}</span></button></div>` : '';
  const list = html`<section class="card list-card stock-list">
    ${raw(cardHead({ tone: 'household', iconName: 'box', title: t('In stock', 'Bestand'), note: countBadge(shown.length), tools: html`<div class="card-actions">${raw(newButton(t('New', 'Neu')))}</div>` }))}
    ${raw(groups.length ? groups.map(({ location, rows }) => group(location, rows)).join('') : emptyState('box', empty) + basics)}
  </section>`;
  // What is missing or running low stands on top. A just changed article keeps its place for a moment.
  const missing = filtered ? [] : kept.filter((article) => isMissing(placed('stock', article))).sort(byName);
  const top = missing.length ? html`<section class="card list-card stock-missing">
    <h2 class="shopping-group">${t('Missing or low', 'Fehlt oder knapp')}<span class="count">${missing.length}</span></h2>
    <ul class="rows">${raw(missing.map((article) => stockRow(article, article.targetLocationId || article.locationId || '')).join(''))}</ul>
  </section>` : '';
  // Articles only used on the shopping list: folded away, each can be taken into the stock in its editor.
  const others = data.articles.filter((article) => !tracked(article) && isShown(article.forIds, data)).sort(byName);
  const listOnly = others.length && !filtered ? html`<details class="card today-section disclosure-card" data-tone="later" data-fold="list-only"${flag('open', isOpen('list-only', false))}>
    <summary class="section-title"><span class="tone-dot"></span><h2>${t('Only on the shopping list', 'Nur für die Einkaufsliste')}</h2><span class="count">${others.length}</span></summary>
    <ul class="rows">${raw(others.map((article) => html`<li class="row stock-row list-only"><div class="row-body"><button type="button" class="row-main" data-action="stock-edit" data-id="${article.id}" aria-haspopup="dialog"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span></span></button></div></li>`).join(''))}</ul>
  </details>` : '';
  // Shown once: the two things that are not obvious.
  const intro = !introSeen && kept.length ? html`<aside class="card stock-intro" role="note">
    <p>${t('Tap the level when something runs out: “Low” and “Empty” put it on the shopping list. Tap the name to change an article.',
      'Geht etwas zur Neige, tippe auf den Füllstand: „Knapp“ und „Leer“ setzen es auf die Einkaufsliste. Tippe auf den Namen, um einen Artikel zu ändern.')}</p>
    <button type="button" class="button secondary small" data-action="stock-intro-close">${t('Got it', 'Verstanden')}</button></aside>` : '';
  return (blank ? '' : filterBar(data, kept)) + intro + top + list + listOnly;
}

/* ----- Editor of an article ----- */

const dialog = document.querySelector('#household-article');
const form = dialog.querySelector('form');
const errorText = dialog.querySelector('#household-article-error');
let editingId;

function articleFields(article, presetLocation = '') {
  const mode = article?.stockMode ?? 'level';
  const unit = article?.unit ?? 'piece';
  const data = household.data;
  // Name, whether it is counted, and where it is; everything rarer is under "More".
  const counted = article?.stockMode === 'amount';
  const amountInput = (name, value, label, placeholder) => html`<label class="field">${label}<input name="${name}" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" autocomplete="off" value="${value}" placeholder="${placeholder}"></label>`;
  return html`<label class="field">${t('Name', 'Name')}<input name="name" required maxlength="80" autocomplete="off" placeholder="${t('e.g. coffee', 'z. B. Kaffee')}" value="${article ? articleName(article) : ''}"></label>
    <div class="article-counted">${raw(toggle({ attributes: 'name="counted"', checked: mode === 'amount', text: t('Count the amount', 'Menge mitzählen') }))}</div>
    <p class="hint" id="article-mode-hint"></p>
    <label class="field" id="article-unit">${t('Unit', 'Einheit')}<select name="unit">${raw(Object.entries(UNIT_NAMES()).map(([value, label]) => html`<option value="${value}"${flag('selected', value === unit)}>${label}</option>`).join(''))}</select></label>
    <div class="article-amounts" data-mode="amount">
      ${raw(amountInput('stock', counted ? formatDecimal(article.stock / 1000) : '0', t('In stock', 'Ist (da)'), '0'))}
      ${raw(amountInput('otherStock', counted && article.otherStock !== undefined ? formatDecimal(article.otherStock / 1000) : '0', t('At 2nd location', 'Ist am 2. Ort'), '0'))}
      ${raw(amountInput('minStock', counted && article.minStock ? formatDecimal(article.minStock / 1000) : '', t('Should have', 'Soll'), t('no target', 'kein Soll')))}
    </div>
    <div class="grid-2">
      <label class="field">${t('Location', 'Lagerort')}<select name="locationId">${raw(groupOptions(data.locations, article ? article.locationId : presetLocation, t('No location', 'Ohne Lagerort')))}</select></label>
      <label class="field">${t('Category', 'Kategorie')}<select name="categoryId">${raw(groupOptions(data.categories, article?.categoryId, t('No category', 'Ohne Kategorie')))}</select></label>
    </div>
    ${raw(hasPeople(data) ? html`<div class="field"><span class="label">${t('For', 'Für')}</span>${raw(personChips(data, article))}</div>` : '')}
    <details class="article-more"${flag('open', Boolean(article?.otherLocationId || article?.notes || mode === 'none'))}><summary>${t('More', 'Mehr')}</summary>
      <div class="stack">
      <label class="field">${t('2nd location', '2. Lagerort')}<select name="otherLocationId">${raw(groupOptions(data.locations, article?.otherLocationId, t('None', 'Keiner')))}</select></label>
      <label class="field" id="article-target-scope">${t('The target counts for', 'Soll gilt für')}<select name="targetLocationId" data-value="${article?.targetLocationId ?? ''}"></select></label>
      <label class="field">${t('Note', 'Notiz')}<textarea name="notes" maxlength="1000" rows="2" placeholder="${t('e.g. the brand you like', 'z. B. die Marke, die du magst')}">${article?.notes ?? ''}</textarea></label>
      ${raw(toggle({ attributes: 'name="unstocked"', checked: mode === 'none', text: t('Only for the shopping list', 'Nur für die Einkaufsliste') }))}
      </div></details>`;
}

/** How the article is kept, as the two switches say. */
const chosenMode = () => form.elements.unstocked.checked ? 'none' : form.elements.counted.checked ? 'amount' : 'level';

/** Shows the fields that belong to the chosen way of keeping the stock. */
function updateMode() {
  const mode = chosenMode();
  for (const part of dialog.querySelectorAll('[data-mode]')) {
    part.hidden = part.dataset.mode !== mode;
    for (const input of part.querySelectorAll('input')) input.disabled = part.hidden;
  }
  dialog.querySelector('.article-counted').hidden = mode === 'none';
  dialog.querySelector('#article-unit').hidden = mode === 'level';
  // The amount at the second location is only asked for when there is one.
  const second = form.elements.otherStock;
  second.closest('label').hidden = !form.elements.otherLocationId.value;
  second.disabled = mode !== 'amount' || !form.elements.otherLocationId.value;
  // With two locations: whether the target means both together or one of them.
  const { locationId, otherLocationId, targetLocationId: scope } = form.elements;
  const places = [...new Set([locationId.value, otherLocationId.value])].filter(Boolean);
  const chosen = scope.options.length ? scope.value : scope.dataset.value;
  scope.innerHTML = [['', t('Both together', 'Beide zusammen')], ...places.map((id) => [id, t('Only ', 'Nur ') + groupName(household.data.locations.find((group) => group.id === id))])]
    .map(([value, label]) => html`<option value="${value}">${label}</option>`).join('');
  scope.value = places.includes(chosen) ? chosen : '';
  dialog.querySelector('#article-target-scope').hidden = mode !== 'amount' || !otherLocationId.value || places.length < 2;
  dialog.querySelector('#article-mode-hint').textContent = {
    amount: t('Once half of what you should have or less is left, the rest goes on the shopping list.', 'Ist nur noch die Hälfte vom Soll oder weniger da, kommt der Rest auf die Einkaufsliste.'),
    level: t('Off: you only mark it “Full”, “Low” or “Empty”.', 'Aus: du markierst nur „Da“, „Knapp“ oder „Leer“.'),
    none: t('It does not appear in the stock.', 'Er erscheint nicht im Vorrat.')
  }[mode];
}

/** Opens the editor of an article (`id`), or of a new one. */
export function openArticleEditor(id, locationId = '') {
  const article = articleById(id);
  if (id && !article) return;
  editingId = article?.id;
  dialog.querySelector('#household-article-title').textContent = article ? t('Edit article', 'Artikel bearbeiten') : t('New article', 'Neuer Artikel');
  dialog.querySelector('#delete-article').hidden = !article;
  errorText.hidden = true;
  dialog.querySelector('#household-article-fields').innerHTML = articleFields(article, locationId);
  updateMode();
  if (!dialog.open) dialog.showModal();
  if (article) document.activeElement?.blur?.();
  else form.elements.name.focus();
}

form.addEventListener('change', (event) => {
  if (event.target.name === 'counted' || event.target.name === 'unstocked' || event.target.name === 'otherLocationId' || event.target.name === 'locationId') updateMode();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorText.hidden = true;
  const elements = form.elements;
  const mode = chosenMode();
  const fields = {
    // An untouched name shown in English stays the stored one.
    name: editingId && elements.name.value === elements.name.defaultValue ? articleById(editingId)?.name ?? elements.name.value : elements.name.value,
    categoryId: elements.categoryId.value, locationId: elements.locationId.value, otherLocationId: elements.otherLocationId.value, targetLocationId: elements.targetLocationId.value,
    stockMode: mode, unit: elements.unit.value, notes: elements.notes.value
  };
  if (hasPeople(household.data)) Object.assign(fields, chosenPeople(form));
  // What you have and should have, only when typed (an unchanged value follows a change of the unit by itself).
  if (mode === 'amount') {
    for (const name of ['stock', 'otherStock', 'minStock']) {
      if (name === 'otherStock' && !elements.otherLocationId.value) continue;
      const input = elements[name];
      if (input.value.trim() === input.defaultValue && editingId && articleById(editingId)?.stockMode === 'amount') continue;
      const value = input.value.trim() === '' ? '' : parseDecimal(input.value);
      fields[name] = name === 'minStock' && value === 0 ? '' : value === '' && name !== 'minStock' ? 0 : value;
    }
  }
  try {
    if (await changeHousehold({ action: 'saveArticle', ...(editingId ? { id: editingId } : {}), fields }, true)) {
      dialog.close();
      notify(editingId ? t('Article saved', 'Artikel gespeichert') : t('Article added', 'Artikel angelegt'));
    }
  } catch (error) {
    showError(errorText, error);
  }
});

/** Deletes the article (and its entries on the list) right away and offers to undo it. */
dialog.querySelector('#delete-article').addEventListener('click', async () => {
  const article = articleById(editingId);
  if (!article) return;
  const { low, ...stored } = article;
  const backup = { articles: [structuredClone(stored)], shopping: structuredClone(household.data.shopping.filter((entry) => entry.articleId === article.id)) };
  try {
    if (!await changeHousehold({ action: 'deleteArticle', id: article.id }, true)) return;
    dialog.close();
    notifyUndo(t('“' + articleName(article) + '” deleted', '„' + articleName(article) + '“ gelöscht'),
      () => changeHousehold({ action: 'restore', ...backup }, true));
  } catch (error) {
    showError(errorText, error);
  }
});

/* ----- Actions on the page ----- */

/** A changed article stays where it is for a moment, so the next tap does not hit another one. */
function hold(article) {
  holdEntry('stock', article.id, structuredClone(article), { ms: STOCK_HOLD_MS, together: true });
}
const STOCK_HOLD_MS = 2500;

export const stockActions = {
  'stock-adjust': ({ id, direction, location }) => {
    const article = articleById(id);
    if (!article) return;
    hold(article);
    return changeHousehold({ action: 'adjustStock', id, locationId: location, delta: UNIT_STEPS[article.unit] * Number(direction) }, true);
  },
  'stock-level': ({ id, level }) => {
    const article = articleById(id);
    if (!article) return;
    hold(article);
    return changeHousehold({ action: 'setLevel', id, level }, true);
  },
  'stock-edit': ({ id }) => openArticleEditor(id),
  'stock-new': ({ location }) => household.data && openArticleEditor(undefined, location),
  'stock-show': ({ show }) => setFilter('state', show === 'all' ? '' : show),
  'stock-filters': () => {
    filtersOpen = !filtersOpen;
    // Closing the filters also takes them off, so nothing filters unseen.
    if (!filtersOpen) filters = { ...filters, location: '', category: '' };
    remember('stockFilters', filters);
    redrawHousehold();
  },
  'stock-intro-close': () => {
    introSeen = true;
    remember('stockIntroSeen', true);
    redrawHousehold();
  },
  'stock-add-basics': () => changeHousehold({ action: 'addBasics' }, true).then(() => notify(t('Basic stock added', 'Grundausstattung ergänzt'))),
  'stock-remove-unused': () => {
    const before = household.data?.articles.filter((article) => isUnusedBasic(household.data, article)).map(({ low, ...stored }) => stored) ?? [];
    return changeHousehold({ action: 'removeUnusedBasics' }, true).then(() =>
      notifyUndo(t(before.length + ' unused basics removed', before.length + ' ungenutzte Grundartikel entfernt'), () => changeHousehold({ action: 'restore', articles: before }, true)));
  }
};

/** How many basic articles could go, and whether some are missing (for the settings). */
export function basicsState(data = household.data) {
  if (!data) return { unused: 0, missing: false };
  return { unused: data.articles.filter((article) => isUnusedBasic(data, article)).length,
    missing: BASICS.some(([key, name]) => !data.articles.some((article) => article.key === key || article.name === name)) };
}

function setFilter(name, value) {
  filters = { ...filters, [name]: value };
  remember('stockFilters', filters);
  redrawHousehold();
}

/* ----- The filter bar ----- */

document.addEventListener('change', (event) => {
  const name = event.target.dataset?.stockFilter;
  if (!name) return;
  setFilter(name, event.target.value);
});
document.addEventListener('input', (event) => {
  if (event.target.id !== 'stock-search') return;
  search = event.target.value;
  redrawHousehold();
});

// Remember which groups are open (the toggle event does not bubble). Not while filtering: then every group is open.
document.querySelector('#view-content')?.addEventListener('toggle', (event) => {
  const key = event.target.dataset?.fold;
  if (key === undefined || !event.target.closest('.stock-list, [data-fold="list-only"]')) return;
  if (search || filters.state || filters.location || filters.category) return;
  folds[key] = event.target.open;
  remember('stockFolds', folds);
}, true);
