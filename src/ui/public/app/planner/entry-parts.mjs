/** What the lists of the planner share: badges, the add buttons, filtering, sorting and the toolbar. */
import { escapeHtml, flag, html, raw } from '../core/format.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { view } from '../shell/areas.mjs';
import { emptyState, searchField, listToolbar, selectField } from '../ui/blocks.mjs';

export const isExpanded = (kind, id) => view.expanded?.kind === kind && view.expanded.id === id;
export const actionAttributes = (action, kind, id) => raw(html` data-action="${action}" data-kind="${kind}" data-id="${id}"`);
export const expandedAttributes = (kind, id) => raw(' aria-expanded="' + isExpanded(kind, id) + '"' +
  (isExpanded(kind, id) ? ' aria-controls="details-' + escapeHtml(id) + '"' : ''));

const statusLabels = () => ({
  overdue: t('Overdue', 'Überfällig'), dueSoon: t('Due soon', 'Bald fällig'), open: t('Open', 'Offen'), done: t('Done', 'Erledigt'),
  paused: t('Paused', 'Pausiert'), skipped: t('Skipped', 'Ausgelassen')
});

export function statusBadge(status) {
  const label = statusLabels()[status];
  return label ? html`<span class="badge" data-status="${status}">${label}</span>` : '';
}

export function categoryBadge(data, entry) {
  return (entry.categoryIds ?? []).map((id) => data.categories.find((category) => category.id === id)).filter(Boolean)
    .map((category) => html`<span class="badge category" data-color="${category.color ?? 'slate'}"><span class="dot"></span>${category.name}</span>`).join('');
}

export function sortedCategories(data) {
  const compare = new Intl.Collator(preferences().language).compare;
  return [...data.categories].sort((a, b) => compare(a.name, b.name));
}

export const addLabel = (kind) => ({
  task: t('New task', 'Neue Aufgabe'), routine: t('New routine', 'Neue Routine'), goal: t('New goal', 'Neues Ziel'), event: t('New event', 'Neuer Termin')
})[kind];

/** The one button that adds an entry: it asks for the kind (task, routine, goal or event) first. */
/** "+ New": on a list page it adds that kind straight away, elsewhere it asks what to add. */
export const newButton = (classes, kind) => html`<button type="button" class="${classes}" data-action="${kind ? 'new' : 'new-choose'}"${raw(kind ? html` data-kind="${kind}"` : '')}>${raw(icon('plus'))}<span>${t('New', 'Neu')}</span></button>`;

const addRow = (kind) => html`<button type="button" class="add-row" data-action="new" data-kind="${kind}">${raw(icon('plus'))}${addLabel(kind)}</button>`;

/** An empty list of the planner; with `kind` it offers to add the first entry. */
export const nothingYet = (message, kind) => emptyState('empty', message, kind ? addRow(kind) : '');

/* ----- Filtering ----- */

export function matchesFilters(entry) {
  const { categoryFilter, search } = view;
  const ids = entry.categoryIds ?? [];
  if (view.importantOnly && !entry.important) return false;
  if (categoryFilter === 'uncategorized' && ids.length) return false;
  if (categoryFilter && categoryFilter !== 'uncategorized' && !ids.includes(categoryFilter)) return false;
  if (!search) return true;
  const shown = displayEntry(entry);
  return (shown.title + ' ' + (shown.notes ?? '') + ' ' + (shown.location ?? '')).toLocaleLowerCase().includes(search.toLocaleLowerCase());
}

export function toolbar(data, kind, status = '', statusChanged = false, more = '') {
  const categories = data.categories.length ? selectField({ iconName: 'filter', label: t('Category', 'Kategorie'), active: Boolean(view.categoryFilter), control: html`<select id="category-filter">
        <option value="">${t('All categories', 'Alle Kategorien')}</option>
        <option value="uncategorized"${flag('selected', view.categoryFilter === 'uncategorized')}>${t('Uncategorized', 'Ohne Kategorie')}</option>
        ${raw(sortedCategories(data).map((category) => html`<option value="${category.id}"${flag('selected', category.id === view.categoryFilter)}>${category.name}</option>`).join(''))}
      </select>` }) : '';
  const important = html`<button type="button" class="filter-chip" data-action="toggle-important" aria-pressed="${view.importantOnly}" title="${t('Show only important entries', 'Nur wichtige Einträge zeigen')}">${raw(icon('flag'))}<span>${t('Important only', 'Nur wichtige')}</span></button>`;
  // Nothing to search or filter yet: only "+ New".
  const filled = data[LIST_OF[kind]].length > 0;
  return listToolbar({
    key: kind, add: newButton('button primary', kind) + more,
    search: filled ? searchField({ id: 'search', label: t('Search', 'Suchen'), value: view.search }) : '',
    filters: filled ? status + categories + important + sortSelect(kind) : '',
    count: Number(Boolean(view.categoryFilter)) + Number(view.importantOnly) + Number(statusChanged)
  });
}

const LIST_OF = { task: 'tasks', routine: 'routines', goal: 'goals', event: 'events' };

const SORT_PREFERENCE = { task: 'sortTasks', routine: 'sortRoutines', goal: 'sortGoals' };
export const manualOrder = (kind) => preferences()[SORT_PREFERENCE[kind]] === 'manual';

/** While a list page renders in manual order, the visible ids in order (for ↑/↓). */
let reorderList = null;

export function moveButtons(entry, kind) {
  if (reorderList?.kind !== kind) return '';
  const index = reorderList.ids.indexOf(entry.id);
  if (index < 0) return '';
  const button = (direction, target, label, symbol) => html`<button type="button" class="icon-button move"${actionAttributes('move', kind, entry.id)} data-target="${target ?? ''}" data-place="${direction < 0 ? 'before' : 'after'}" aria-label="${label + ': ' + entry.title}" title="${label}"${raw(target ? '' : ' disabled')}>${raw(icon(symbol))}</button>`;
  return html`<span class="move-buttons">${raw(button(-1, reorderList.ids[index - 1], t('Move up', 'Nach oben'), 'up'))}${raw(button(1, reorderList.ids[index + 1], t('Move down', 'Nach unten'), 'down'))}</span>`;
}

/** Renders `render()` with ↑/↓ buttons for the given entries when the list is in manual order. */
export function withReorder(kind, entries, render) {
  reorderList = manualOrder(kind) && !view.search ? { kind, ids: entries.map(({ id }) => id) } : null;
  try { return render(); } finally { reorderList = null; }
}

function sortSelect(kind) {
  const key = SORT_PREFERENCE[kind];
  if (!key) return '';
  const option = (value, label) => html`<option value="${value}"${flag('selected', preferences()[key] === value)}>${label}</option>`;
  return selectField({ iconName: 'sort', label: t('Order', 'Reihenfolge'), control:
    html`<select class="sort-mode" data-preference-key="${key}">${raw(option('due', t('By due date', 'Nach Fälligkeit')))}${raw(option('manual', t('My own order', 'Eigene Reihenfolge')))}</select>` });
}

/** A folded card; without rows it is left out, unless `empty` says what to show then. */
export function todayDisclosure(tone, title, rows, empty = '') {
  if (!rows.length && !empty) return '';
  return html`<details class="card today-section disclosure-card" data-tone="${tone}" data-section="${tone}"${flag('open', view.openSections.has(tone))}>
    <summary class="section-title"><span class="tone-dot"></span><h2>${title}</h2><span class="count">${rows.length}</span></summary>
    ${raw(rows.length ? '<ul class="rows">' + rows.join('') + '</ul>' : html`<p class="hint disclosure-empty">${empty}</p>`)}
  </details>`;
}
