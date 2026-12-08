/** Search across tasks, routines, goals, fitness plans and household articles (opened from the sidebar, with "/" or Ctrl+K). */
import { openActions } from './actions.mjs';
import { formatDate, html, intervalLabel, raw } from './format.mjs';
import { displayEntry, t } from './i18n.mjs';
import { articleName, groupName, stockLabel } from './household-format.mjs';
import { openArticleEditor } from './household-stock.mjs';
import { articleById, household } from './household-store.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { store } from './store.mjs';
import { searchBadge } from './views.mjs';

const dialog = document.querySelector('#search-dialog');
const input = dialog.querySelector('#global-search');
const results = dialog.querySelector('#search-results');
const MAX_RESULTS = 40;

const fold = (text) => String(text ?? '').toLocaleLowerCase();

/** Entries matching every word of `query`, best matches (in the title) first. */
function findMatches(data, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const categoryName = (entry) => (entry.categoryIds ?? []).map((id) => data.categories.find((category) => category.id === id)?.name).filter(Boolean).join(' ');
  const found = [];
  const consider = (kind, entry, title, extra, target) => {
    const haystack = fold([title, extra, target].join(' '));
    if (!words.every((word) => haystack.includes(word))) return;
    const rank = words.every((word) => fold(title).includes(word)) ? (fold(title).startsWith(words[0]) ? 0 : 1) : 2;
    found.push({ kind, entry, rank, title });
  };
  for (const kind of ['task', 'routine', 'goal', 'event']) {
    for (const entry of data[kind + 's']) {
      const shown = displayEntry(entry);
      consider(kind, entry, shown.title, (shown.notes ?? '') + ' ' + (shown.location ?? '') + ' ' + categoryName(entry), '');
    }
  }
  for (const plan of data.fitness.plans) {
    consider('fitness', plan, plan.name, plan.days.map((day) => day.name + ' ' + day.exercises.map((exercise) => exercise.name).join(' ')).join(' '), '');
  }
  // Household articles, with their category, location and note (only while the household area is on).
  const home = preferences().pageHousehold ? household.data : undefined;
  const groupOf = (list, id) => list.find((group) => group.id === id);
  for (const article of home?.articles ?? []) {
    const groups = [groupOf(home.categories, article.categoryId), groupOf(home.locations, article.locationId), groupOf(home.locations, article.otherLocationId)].filter(Boolean).map(groupName);
    consider('article', article, articleName(article), (article.notes ?? '') + ' ' + groups.join(' '), '');
  }
  return found.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title)).slice(0, MAX_RESULTS);
}

/** Where an article is: in stock (amount or level), on the list, or both. */
function articleMeta(article) {
  const listed = household.data?.shopping.some((entry) => entry.articleId === article.id && !entry.checkedAt);
  const level = { ok: t('Full', 'Da'), low: t('Low', 'Knapp'), empty: t('Empty', 'Leer') }[article.level];
  const stock = article.stockMode === 'amount' ? t('In stock: ', 'Vorrat: ') + stockLabel(article.stock, article.unit) :
    article.stockMode === 'level' ? t('In stock: ', 'Vorrat: ') + level : '';
  return [t('Article', 'Artikel'), stock, listed ? t('on the list', 'auf der Liste') : ''].filter(Boolean).join(' · ');
}

function meta(data, { kind, entry }) {
  if (kind === 'article') return articleMeta(entry);
  if (kind === 'fitness') return t('Training plan', 'Trainingsplan') + ' · ' + entry.days.map((day) => day.name).join(', ');
  if (kind === 'routine') return intervalLabel(entry);
  if (kind === 'event') return entry.next ? formatDate(entry.next.start) + (entry.startTime ? ' · ' + entry.startTime : '') : t('Over', 'Vorbei');
  if (!entry.date) return kind === 'task' ? t('No due date', 'Ohne Termin') : '';
  return (kind === 'goal' ? t('By ', 'Bis ') : '') + formatDate(entry.date);
}

const kindName = (kind) => ({ task: t('Task', 'Aufgabe'), routine: t('Routine', 'Routine'), goal: t('Goal', 'Ziel'), event: t('Event', 'Termin'), fitness: 'Fitness', article: t('Article', 'Artikel') })[kind];
const kindSymbol = (kind) => ({ fitness: 'dumbbell', article: 'box' })[kind] ?? kind;

function render() {
  const data = store.data;
  if (!data) {
    results.innerHTML = '';
    return;
  }
  const query = input.value.trim();
  if (!query) {
    results.innerHTML = html`<p class="hint">${t('Type to search titles, notes and categories, also in the household.', 'Tippe, um Titel, Notizen und Kategorien zu durchsuchen, auch im Haushalt.')}</p>`;
    return;
  }
  const matches = findMatches(data, query);
  results.innerHTML = matches.length ? '<ul class="rows">' + matches.map((match) => html`<li class="row search-row">
      <button type="button" class="search-hit" data-search-kind="${match.kind}" data-search-id="${match.entry.id}">
        <span class="kind-icon ${kindSymbol(match.kind)}" title="${kindName(match.kind)}">${raw(icon(kindSymbol(match.kind)))}</span>
        <span class="search-copy"><span class="entry-title">${match.title}</span>
          <span class="row-meta">${raw(match.kind === 'fitness' || match.kind === 'article' ? '' : searchBadge(data, match.entry, match.kind))}<span class="row-text">${meta(data, match)}</span></span></span>
      </button></li>`).join('') + '</ul>' :
    html`<div class="empty">${raw(icon('empty'))}<p>${t('Nothing found for “' + query + '”.', 'Nichts gefunden für „' + query + '“.')}</p></div>`;
}

function open(kind, id) {
  const data = store.data;
  if (kind === 'fitness') {
    dialog.close();
    location.hash = '#fitness';
    return;
  }
  // An article opens in its editor, on the page where it is kept.
  if (kind === 'article') {
    const article = articleById(id);
    if (!article) return;
    dialog.close();
    location.hash = article.stockMode === 'none' ? '#shopping' : '#stock';
    openArticleEditor(id);
    return;
  }
  const entry = data?.[kind + 's']?.find((candidate) => candidate.id === id);
  if (!entry) return;
  dialog.close();
  openActions(kind, entry);
}

export function openSearch() {
  if (!dialog.open) dialog.showModal();
  input.select();
  render();
}

input.addEventListener('input', render);
input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  const first = results.querySelector('.search-hit');
  if (first) open(first.dataset.searchKind, first.dataset.searchId);
});
results.addEventListener('click', (event) => {
  const hit = event.target.closest('.search-hit');
  if (hit) open(hit.dataset.searchKind, hit.dataset.searchId);
});
