/**
 * The stock of the household: articles grouped by storage location, kept by amount (− / +)
 * or by level (in stock / low / empty), and the editor of an article. An article that runs
 * low goes on the shopping list by itself (see model/household/commands.mjs).
 */
import { notify, notifyUndo, showError } from '../ui/dialogs.mjs';
import { DECIMAL_PATTERN, flag, formatDecimal, html, parseDecimal, raw } from '../core/format.mjs';
import { BASICS, isUnusedBasic } from '../../../../model/household/basics.mjs';
import { stockAt, targetStock } from '../../../../model/household/articles.mjs';
import { articleName, groupName, groupOptions, stockLabel, UNIT_NAMES } from './household-format.mjs';
import { articleById, changeHousehold, household, redrawHousehold } from './household-store.mjs';
import { chosenPeople, hasPeople, isShown, personChips, personFilter, personTags } from './household-people.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { cardHead, countBadge, emptyState, searchField, segmented, selectField } from '../ui/blocks.mjs';

/** The filters of the page (kept across visits): state, storage location and category; the search is not kept. */
let filters = { state: '', location: '', category: '', ...remembered('stockFilters', {}) };
/** Which groups are open (by location id, '' for no location, 'list-only' for the shopping-list articles), on this device. */
const folds = remembered('stockFolds', {});
const isOpen = (key, fallback) => folds[key] ?? fallback;
let search = '';
let introSeen = remembered('stockIntroSeen', false);
/**
 * "Set targets": the − / + of every row change what you should have instead of what you have.
 * Have and should have are never changed in the same view, and both only in steps.
 */
let targeting = false;

/** How much one tap on − / + changes the stock, by unit. */
const STEP = { piece: 1, pack: 1, g: 100, ml: 100, kg: 0.5, l: 0.5 };

const LEVEL_LABELS = () => ({ ok: t('Full', 'Da'), low: t('Low', 'Knapp'), empty: t('Empty', 'Leer') });

const tracked = (article) => article.stockMode !== 'none';

/** For the header ring: of the articles with a target (or kept by level), how many are in stock; `articles` counts all. */
export function stockProgress(data = household.data) {
  if (!data) return { done: 0, total: 0, articles: 0 };
  const kept = data.articles.filter((article) => stockState(article) !== 'none');
  return { done: kept.filter(({ low }) => !low).length, total: kept.length, articles: data.articles.length };
}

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

/** − amount + for articles kept by amount; three choices for articles kept by level. Both take the same place. */
function stockControl(article, location) {
  if (article.stockMode === 'amount') {
    const here = stockAt(article, location);
    return stepControl(article, { action: 'stock-adjust', label: t('Stock of ', 'Bestand von '), less: t('Less ', 'Weniger '), more: t('More ', 'Mehr '),
      value: stockLabel(here, article.unit), canLess: here > 0, location });
  }
  return html`<div class="segmented stock-control stock-levels" role="group" aria-label="${t('Level of ', 'Füllstand von ') + articleName(article)}">${raw(Object.entries(LEVEL_LABELS()).map(([level, label]) =>
    html`<button type="button" data-action="stock-level" data-id="${article.id}" data-level="${level}" aria-pressed="${article.level === level}">${label}</button>`).join(''))}</div>`;
}

const editButton = (article) => html`<button type="button" class="icon-button" data-action="stock-edit" data-id="${article.id}" aria-haspopup="dialog" aria-label="${t('Edit ', 'Bearbeiten: ') + articleName(article)}" title="${t('Edit, delete …', 'Bearbeiten, löschen …')}">${raw(icon('more'))}</button>`;

/** − target + in the place of the stock control; articles kept by level have no target. */
function targetControl(article) {
  if (article.stockMode !== 'amount') return html`<span class="stock-control stock-no-target">${t('By level', 'Nach Füllstand')}</span>`;
  return stepControl(article, { action: 'target-adjust', className: ' target-control', label: t('Should have of ', 'Soll von '),
    less: t('Should have less ', 'Weniger Soll: '), more: t('Should have more ', 'Mehr Soll: '),
    value: article.minStock ? stockLabel(article.minStock, article.unit) : t('none', 'keins'), canLess: Boolean(article.minStock) });
}

function stockRow(article, location) {
  return html`<li class="row stock-row" data-low="${article.low}" data-stock="${stockState(article)}">
    <div class="row-body"><button type="button" class="row-main" data-action="stock-edit" data-id="${article.id}" aria-haspopup="dialog"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span>${raw(personTags(household.data, article.forIds))}</span>${raw(stateLine(article))}</button></div>
    ${raw(targeting ? targetControl(article) : stockControl(article, location))}
    ${raw(editButton(article))}
  </li>`;
}

const byName = (a, b) => articleName(a).localeCompare(articleName(b), preferences().language);

/** True if the article passes the filters of the page. */
function matches(data, article) {
  if (!isShown(article.forIds, data)) return false;
  if (filters.state === 'listed' ? !data.shopping.some((entry) => entry.articleId === article.id && !entry.checkedAt) :
    filters.state && stockState(article) !== filters.state) return false;
  if (filters.location && (article.locationId || 'none') !== filters.location && article.otherLocationId !== filters.location) return false;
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
  const option = (value, label, selected) => html`<option value="${value}"${flag('selected', selected)}>${label}</option>`;
  const select = (name, label, options) => selectField({ iconName: 'filter', label, active: filters[name],
    control: html`<select data-stock-filter="${name}" title="${label}">${raw(options)}</select>` });
  const states = option('', t('All', 'Alle'), !filters.state) +
    ['empty', 'low', 'mid', 'full', 'none'].map((state) => option(state, STATE_LABELS()[state] + ' (' + (counts[state] ?? 0) + ')', filters.state === state)).join('') +
    option('listed', t('On the shopping list', 'Auf der Einkaufsliste') + ' (' + listed + ')', filters.state === 'listed');
  const groups = (list, all, none) => option('', all, false) + data[list].map((group) => option(group.id, groupName(group), filters[list === 'locations' ? 'location' : 'category'] === group.id)).join('') +
    option('none', none, filters[list === 'locations' ? 'location' : 'category'] === 'none');
  return html`<div class="toolbar stock-toolbar">
    ${raw(searchField({ id: 'stock-search', label: t('Search the stock', 'Vorrat durchsuchen'), value: search }))}
    ${raw(select('state', t('State', 'Zustand'), states))}
  </div>
  <details class="stock-more-filters"${flag('open', Boolean(filters.location || filters.category))}><summary>${raw(icon('filter'))}<span>${t('More filters', 'Mehr Filter')}</span>${raw(icon('chevron'))}</summary>
    <div class="toolbar stock-toolbar">
    ${raw(select('location', t('Storage location', 'Lagerort'), groups('locations', t('All', 'Alle'), t('No location', 'Ohne Lagerort'))))}
    ${raw(select('category', t('Category', 'Kategorie'), groups('categories', t('All', 'Alle'), t('No category', 'Ohne Kategorie'))))}
    </div>
  </details>`;
}

/** Have or should have: the same two buttons stay in the bar at the top, so there is no "Done" to scroll back to. */
export const stockModeSwitch = () => segmented({ label: t('What the − / + change', 'Was − / + ändern'), action: 'stock-mode', key: 'mode', className: 'stock-mode',
  active: targeting ? 'should' : 'have', options: [['have', t('Stock now', 'Ist-Bestand')], ['should', t('Target stock', 'Soll-Bestand')]] });

export function stockPage(data) {
  // A deleted location or category no longer filters.
  if (filters.location && filters.location !== 'none' && !data.locations.some(({ id }) => id === filters.location)) filters.location = '';
  if (filters.category && filters.category !== 'none' && !data.categories.some(({ id }) => id === filters.category)) filters.category = '';
  // With a person chosen, counts and empty texts are about their things only.
  const kept = data.articles.filter((article) => tracked(article) && isShown(article.forIds, data));
  const shown = kept.filter((article) => matches(data, article));
  const filtered = Boolean(search || filters.state || filters.location || filters.category);
  const hint = targeting ? html`<p class="hint stock-count-hint">${t('Set how much you want at home. Once half of it or less is left, what is missing goes on the shopping list; having more is fine. Without a target, an article never goes on the list by itself. Articles kept by level need none: “Low” and “Empty” put them on the list.',
    'Lege fest, wie viel du zu Hause haben willst. Ist nur noch die Hälfte oder weniger da, kommt, was bis dahin fehlt, auf die Einkaufsliste; mehr zu haben ist in Ordnung. Ohne Soll kommt ein Artikel nie von selbst auf die Liste. Artikel nach Füllstand brauchen keins: „Knapp“ und „Leer“ setzen sie auf die Liste.')}</p>` : '';
  const groups = [...data.locations, { id: '', name: t('No location', 'Ohne Lagerort') }].map((location) => ({
    location, rows: shown.filter((article) => (article.locationId || '') === location.id || (location.id && article.otherLocationId === location.id)).sort(byName)
  })).filter(({ rows }) => rows.length);
  const empty = filtered && kept.length ? t('Nothing matches these filters.', 'Nichts entspricht diesen Filtern.') :
    personFilter(data) && data.articles.some(tracked) ? t('Nothing in stock is assigned to this person.', 'Dieser Person ist im Vorrat nichts zugeordnet.') :
    t('Nothing in stock yet. Add an article with “+ New”.', 'Noch nichts im Vorrat. Lege mit „+ Neu“ einen Artikel an.');
  // Each location folds; while searching or filtering every group with a match is open.
  const group = (location, rows) => html`<details class="stock-group" data-fold="${location.id}"${flag('open', filtered || isOpen(location.id, true))}>
    <summary class="shopping-group">${raw(location.private ? html`<span class="group-lock" title="${t('Private', 'Privat')}">${raw(icon('lock'))}</span>` : '')}${groupName(location)}<span class="count">${rows.length}</span>
      <button type="button" class="icon-button group-add" data-action="stock-new" data-location="${location.id}" aria-label="${t('New article in ', 'Neuer Artikel in ') + groupName(location)}" title="${t('New article here', 'Neuer Artikel hier')}">${raw(icon('plus'))}</button></summary>
    <ul class="rows">${raw(rows.map((article) => stockRow(article, location.id)).join(''))}</ul></details>`;
  const list = html`<section class="card list-card stock-list">
    ${raw(cardHead({ tone: 'household', iconName: 'box', title: t('In stock', 'Bestand'), note: countBadge(shown.length), tools: html`
      <div class="card-actions"><button type="button" class="button primary small" data-action="stock-new" aria-label="${t('New article', 'Neuer Artikel')}" title="${t('New article', 'Neuer Artikel')}">${raw(icon('plus'))}<span>${t('New', 'Neu')}</span></button></div>` }))}
    ${raw(groups.length ? groups.map(({ location, rows }) => group(location, rows)).join('') : emptyState('box', empty))}
  </section>`;
  // While taking stock: basic articles nobody needs can go at once, missing ones come back.
  const unused = data.articles.filter((article) => isUnusedBasic(data, article)).length;
  const missing = BASICS.some(([key, name]) => !data.articles.some((article) => article.key === key || article.name === name));
  const tidy = targeting && (unused || missing) ? html`<div class="stock-tidy">
    ${raw(unused ? html`<button type="button" class="button ghost" data-action="stock-remove-unused">${raw(icon('remove'))}<span>${t('Remove unused basics', 'Ungenutzte Grundartikel entfernen')} (${unused})</span></button>` : '')}
    ${raw(missing ? html`<button type="button" class="button ghost" data-action="stock-add-basics">${raw(icon('plus'))}<span>${t('Add basic stock', 'Grundausstattung ergänzen')}</span></button>` : '')}
  </div>` : '';
  // Articles only used on the shopping list: folded away, each can be taken into the stock in its editor.
  const others = data.articles.filter((article) => !tracked(article) && isShown(article.forIds, data)).sort(byName);
  const listOnly = others.length && !filtered ? html`<details class="card today-section disclosure-card" data-tone="later" data-fold="list-only"${flag('open', isOpen('list-only', false))}>
    <summary class="section-title"><span class="tone-dot"></span><h2>${t('Only on the shopping list', 'Nur für die Einkaufsliste')}</h2><span class="count">${others.length}</span></summary>
    <p class="hint list-only-hint">${t('Not kept in stock. Open one to keep it in stock.', 'Nicht im Vorrat geführt. Öffne einen Artikel, um ihn in den Vorrat aufzunehmen.')}</p>
    <ul class="rows">${raw(others.map((article) => html`<li class="row stock-row list-only" data-stock="extra"><div class="row-body"><span class="shopping-title"><span class="entry-title">${articleName(article)}</span></span></div>${raw(editButton(article))}</li>`).join(''))}</ul>
  </details>` : '';
  // Shown once: how the stock works, for someone who sees 50 articles on "Full" for the first time.
  const intro = !introSeen && !targeting && kept.length ? html`<aside class="card stock-intro" role="note">
    <p><strong>${t('How it works', 'So funktioniert es')}</strong><br>${t('Everything starts on “Full”. Tap “Low” or “Empty” when something runs out and it lands on the shopping list. Tap an article to change it; “Target stock” lets you set how much you want at home.',
      'Alles startet auf „Da“. Tippe auf „Knapp“ oder „Leer“, wenn etwas zur Neige geht, dann steht es auf der Einkaufsliste. Tippe einen Artikel an, um ihn zu ändern; mit „Soll-Bestand“ legst du fest, wie viel du zu Hause haben willst.')}</p>
    <button type="button" class="button secondary small" data-action="stock-intro-close">${t('Got it', 'Verstanden')}</button></aside>` : '';
  return filterBar(data, kept) + intro + hint + list + tidy + listOnly;
}

/* ----- Editor of an article ----- */

const dialog = document.querySelector('#household-article');
const form = dialog.querySelector('form');
const errorText = dialog.querySelector('#household-article-error');
let editingId;

function articleFields(article, presetLocation = '') {
  // By level unless counted: you mark what runs low instead of counting it.
  const mode = article?.stockMode ?? 'level';
  const unit = article?.unit ?? 'piece';
  const data = household.data;
  const choice = (name, value, label, isChecked) => html`<label><input type="radio" name="${name}" value="${value}"${flag('checked', isChecked)}><span>${label}</span></label>`;
  // Most important first: the name and how it is kept; where it is comes after. Counted articles show what you
  // have and should have right here (on the stock page they change in steps with − / +).
  const counted = article?.stockMode === 'amount';
  const amountInput = (name, value, label, placeholder) => html`<label class="field">${label}<input name="${name}" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" autocomplete="off" value="${value}" placeholder="${placeholder}"></label>`;
  return html`<label class="field">${t('Name', 'Name')}<input name="name" required maxlength="80" autocomplete="off" placeholder="${t('e.g. coffee', 'z. B. Kaffee')}" value="${article ? articleName(article) : ''}"></label>
    <fieldset class="field"><legend>${t('Keep in stock', 'Im Vorrat führen')}</legend>
      <div class="segmented choice-switch">
        ${raw(choice('stockMode', 'level', t('By level', 'Füllstand'), mode === 'level'))}
        ${raw(choice('stockMode', 'amount', t('By amount', 'Menge'), mode === 'amount'))}
        ${raw(choice('stockMode', 'none', t('Not at all', 'Gar nicht'), mode === 'none'))}
      </div></fieldset>
    <label class="field" id="article-unit">${t('Unit', 'Einheit')}<select name="unit">${raw(Object.entries(UNIT_NAMES()).map(([value, label]) => html`<option value="${value}"${flag('selected', value === unit)}>${label}</option>`).join(''))}</select></label>
    <div class="article-amounts" data-mode="amount">
      ${raw(amountInput('stock', counted ? formatDecimal(article.stock / 1000) : '0', t('In stock', 'Ist (da)'), '0'))}
      ${raw(amountInput('otherStock', counted && article.otherStock !== undefined ? formatDecimal(article.otherStock / 1000) : '0', t('At 2nd location', 'Ist am 2. Ort'), '0'))}
      ${raw(amountInput('minStock', counted && article.minStock ? formatDecimal(article.minStock / 1000) : '', t('Should have', 'Soll'), t('no target', 'kein Soll')))}
    </div>
    <fieldset class="field" data-mode="level"><legend>${t('Level', 'Füllstand')}</legend>
      <div class="segmented choice-switch">${raw(Object.entries(LEVEL_LABELS()).map(([level, label]) => choice('level', level, label, (article?.level ?? 'ok') === level)).join(''))}</div></fieldset>
    <label class="field" id="article-target-scope">${t('The target counts for', 'Soll gilt für')}<select name="targetLocationId" data-value="${article?.targetLocationId ?? ''}"></select></label>
    <p class="hint" id="article-mode-hint"></p>
    <div class="grid-2">
      <label class="field">${t('Location', 'Lagerort')}<select name="locationId">${raw(groupOptions(data.locations, article ? article.locationId : presetLocation, t('No location', 'Ohne Lagerort')))}</select></label>
      <label class="field">${t('Category', 'Kategorie')} <span class="optional">${t('for the list', 'für die Liste')}</span><select name="categoryId">${raw(groupOptions(data.categories, article?.categoryId, t('No category', 'Ohne Kategorie')))}</select></label>
    </div>
    ${raw(hasPeople(data) ? html`<div class="field"><span class="label">${t('For', 'Für')}</span>${raw(personChips(data, article?.forIds))}
      <span class="hint">${t('Who usually needs it. New entries on the shopping list are for them; “Everyone” is the default.', 'Wer es normalerweise braucht. Neue Einträge auf der Einkaufsliste sind für sie; „Alle“ ist der Standard.')}</span></div>` : '')}
    <details class="article-more"${flag('open', Boolean(article?.otherLocationId || article?.notes))}><summary>${t('More options', 'Mehr Optionen')}</summary>
      <div class="stack">
      <label class="field">${t('2nd location', '2. Lagerort')} <span class="optional">${t('optional', 'optional')}</span><select name="otherLocationId">${raw(groupOptions(data.locations, article?.otherLocationId, t('None', 'Keiner')))}</select></label>
      <label class="field">${t('Note', 'Notiz')} <span class="optional">${t('optional', 'optional')}</span><textarea name="notes" maxlength="1000" rows="2" placeholder="${t('e.g. the brand you like', 'z. B. die Marke, die du magst')}">${article?.notes ?? ''}</textarea></label>
      </div></details>`;
}

/** Shows the fields that belong to the chosen way of keeping the stock. */
function updateMode() {
  const mode = form.elements.stockMode.value;
  for (const part of dialog.querySelectorAll('[data-mode]')) {
    part.hidden = part.dataset.mode !== mode;
    for (const input of part.querySelectorAll('input')) input.disabled = part.hidden;
  }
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
    amount: t('Once half of what you should have or less is left, the rest goes on the shopping list. In the stock, − / + change it step by step.',
      'Ist nur noch die Hälfte vom Soll oder weniger da, kommt der Rest auf die Einkaufsliste. Im Vorrat änderst du es auch mit − / +.'),
    level: t('For things you do not count, like salt. “Low” and “Empty” put it on the shopping list.', 'Für Dinge, die man nicht zählt, wie Salz. „Knapp“ und „Leer“ setzen ihn auf die Einkaufsliste.'),
    none: t('Only for the shopping list; it does not appear in the stock.', 'Nur für die Einkaufsliste; er erscheint nicht im Vorrat.')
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
  if (event.target.name === 'stockMode' || event.target.name === 'otherLocationId' || event.target.name === 'locationId') updateMode();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorText.hidden = true;
  const elements = form.elements;
  const mode = elements.stockMode.value;
  const fields = {
    // An untouched name shown in English stays the stored one.
    name: editingId && elements.name.value === elements.name.defaultValue ? articleById(editingId)?.name ?? elements.name.value : elements.name.value,
    categoryId: elements.categoryId.value, locationId: elements.locationId.value, otherLocationId: elements.otherLocationId.value, targetLocationId: elements.targetLocationId.value,
    stockMode: mode, unit: elements.unit.value, notes: elements.notes.value
  };
  if (mode === 'level') fields.level = elements.level.value;
  if (hasPeople(household.data)) fields.forIds = chosenPeople(form);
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

/** − / + of what you have (`adjustStock`) or should have (`adjustTarget`), one step of the article's unit. */
const adjustBy = (action) => ({ id, direction, location }) => {
  const article = articleById(id);
  return article && changeHousehold({ action, id, locationId: location, delta: STEP[article.unit] * Number(direction) }, true);
};

export const stockActions = {
  'stock-adjust': adjustBy('adjustStock'),
  'stock-level': ({ id, level }) => changeHousehold({ action: 'setLevel', id, level }, true),
  'stock-edit': ({ id }) => openArticleEditor(id),
  'stock-new': ({ location }) => household.data && openArticleEditor(undefined, location),
  'stock-mode': ({ mode }) => {
    targeting = mode === 'should';
    redrawHousehold();
  },
  'target-adjust': adjustBy('adjustTarget'),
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

// Remember which groups are open (the toggle event does not bubble). Not while filtering: then every group is open.
document.querySelector('#view-content')?.addEventListener('toggle', (event) => {
  const key = event.target.dataset?.fold;
  if (key === undefined || !event.target.closest('.stock-list, [data-fold="list-only"]')) return;
  if (search || filters.state || filters.location || filters.category) return;
  folds[key] = event.target.open;
  remember('stockFolds', folds);
}, true);
