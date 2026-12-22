/** Search across tasks, routines, goals, fitness plans, household articles, notes and trips (opened from the sidebar, with "/" or Ctrl+K). */
import { openActions } from './actions.mjs';
import { openNote } from '../notes/notes.mjs';
import { formatDate, html, intervalLabel, raw } from '../core/format.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { articleName, groupName, stockLabel } from '../household/household-format.mjs';
import { openArticleEditor } from '../household/household-stock.mjs';
import { articleById, household } from '../household/household-store.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { store } from '../core/store.mjs';
import { searchBadge } from './entry-rows.mjs';
import { emptyState } from '../ui/blocks.mjs';
import { itemTitle, tripName } from '../trips/names.mjs';
import { openTrip, trips } from '../trips/trips-store.mjs';

const dialog = document.querySelector('#search-dialog');
const input = dialog.querySelector('#global-search');
const results = dialog.querySelector('#search-results');
/** How many hits of one area show before "Show all". */
const PER_GROUP = 5;
/** The areas that were asked for all their hits; a new search folds them again. */
const unfolded = new Set();

/** The hits by area: the area with the best hit first. */
const groups = () => [
  { key: 'plan', title: t('Plan', 'Planen'), kinds: ['task', 'routine', 'goal', 'event'] },
  { key: 'notes', title: t('Notes', 'Notizen'), kinds: ['note'] },
  { key: 'household', title: t('Household', 'Haushalt'), kinds: ['article'] },
  { key: 'trips', title: t('Trips', 'Reisen'), kinds: ['trip'] },
  { key: 'fitness', title: 'Fitness', kinds: ['fitness'] }
];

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
  // Notes (only while the area is on), with their list and folder.
  for (const note of preferences().pageNotes ? data.notes : []) {
    const folder = data.noteFolders.find(({ id }) => id === note.folderId)?.name ?? '';
    consider('note', note, note.title || note.text.split('\n')[0] || note.items[0]?.title || '', [note.text, ...note.items.map((item) => item.title), folder].join(' '), '');
  }
  // Household articles, with their category, location and note (only while the household area is on).
  const home = preferences().pageHousehold ? household.data : undefined;
  const groupOf = (list, id) => list.find((group) => group.id === id);
  for (const article of home?.articles ?? []) {
    const groups = [groupOf(home.categories, article.categoryId), groupOf(home.locations, article.locationId), groupOf(home.locations, article.otherLocationId)].filter(Boolean).map(groupName);
    consider('article', article, articleName(article), (article.notes ?? '') + ' ' + groups.join(' '), '');
  }
  // Trips with everything written in them: where, how to get there and back, booking notes, lists (only while the area is on).
  for (const trip of preferences().pageTrips ? trips.data?.trips ?? [] : []) {
    const journeys = [trip.outbound, trip.return].flatMap((journey) => [journey.meet?.place,
      ...journey.legs.flatMap((leg) => [leg.from, leg.to, leg.mode, leg.note, leg.stop?.place])]);
    const items = [...trip.todos, ...trip.shopping, ...trip.packing.flatMap((category) => category.items)].map(itemTitle);
    consider('trip', trip, tripName(trip), [trip.lodging, trip.address, trip.notes, ...journeys, ...items].filter(Boolean).join(' '), '');
  }
  return found.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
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
  if (kind === 'trip') return [t('Trip', 'Reise'), entry.outbound.date ? formatDate(entry.outbound.date) : ''].filter(Boolean).join(' · ');
  if (kind === 'note') return [t('Note', 'Notiz'), data.noteFolders.find(({ id }) => id === entry.folderId)?.name].filter(Boolean).join(' · ');
  if (kind === 'fitness') return t('Training plan', 'Trainingsplan') + ' · ' + entry.days.map((day) => day.name).join(', ');
  if (kind === 'routine') return intervalLabel(entry);
  if (kind === 'event') return entry.next ? formatDate(entry.next.start) + (entry.startTime ? ' · ' + entry.startTime : '') : t('Over', 'Vorbei');
  if (!entry.date) return kind === 'task' ? t('No due date', 'Ohne Termin') : '';
  return (kind === 'goal' ? t('By ', 'Bis ') : '') + formatDate(entry.date);
}

const kindName = (kind) => ({ task: t('Task', 'Aufgabe'), routine: t('Routine', 'Routine'), goal: t('Goal', 'Ziel'), event: t('Event', 'Termin'), fitness: 'Fitness', article: t('Article', 'Artikel'), trip: t('Trip', 'Reise'), note: t('Note', 'Notiz') })[kind];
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
  const row = (match) => html`<li class="row search-row">
      <button type="button" class="search-hit" data-search-kind="${match.kind}" data-search-id="${match.entry.id}">
        <span class="kind-icon ${kindSymbol(match.kind)}" title="${kindName(match.kind)}">${raw(icon(kindSymbol(match.kind)))}</span>
        <span class="search-copy"><span class="entry-title">${match.title}</span>
          <span class="row-meta">${raw(['fitness', 'article', 'note', 'trip'].includes(match.kind) ? '' : searchBadge(data, match.entry, match.kind))}<span class="row-text">${meta(data, match)}</span></span></span>
      </button></li>`;
  // `matches` is sorted, so the first hit of a group is its best one.
  const found = groups().map((group) => ({ ...group, hits: matches.filter(({ kind }) => group.kinds.includes(kind)) }))
    .filter(({ hits }) => hits.length).sort((a, b) => a.hits[0].rank - b.hits[0].rank);
  results.innerHTML = found.length ? found.map(({ key, title, hits }) => {
    const all = unfolded.has(key) || hits.length <= PER_GROUP;
    return html`<section class="search-group"><h3 class="shopping-group">${title}<span class="count">${hits.length}</span></h3>
      <ul class="rows">${raw((all ? hits : hits.slice(0, PER_GROUP)).map(row).join(''))}</ul>
      ${raw(all ? '' : html`<button type="button" class="link small" data-search-all="${key}">${t('Show all ' + hits.length, 'Alle ' + hits.length + ' zeigen')}</button>`)}</section>`;
  }).join('') :
    emptyState('empty', t('Nothing found for “' + query + '”.', 'Nichts gefunden für „' + query + '“.'));
}

function open(kind, id) {
  const data = store.data;
  if (kind === 'fitness') {
    dialog.close();
    location.hash = '#fitness';
    return;
  }
  if (kind === 'trip') {
    dialog.close();
    location.hash = '#trips';
    openTrip(id);
    return;
  }
  if (kind === 'note') {
    dialog.close();
    location.hash = '#notes';
    openNote(id);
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
  unfolded.clear();
  input.select();
  render();
}

input.addEventListener('input', () => {
  unfolded.clear();
  render();
});
input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  const first = results.querySelector('.search-hit');
  if (first) open(first.dataset.searchKind, first.dataset.searchId);
});
results.addEventListener('click', (event) => {
  const more = event.target.closest('[data-search-all]');
  if (more) {
    unfolded.add(more.dataset.searchAll);
    render();
    return;
  }
  const hit = event.target.closest('.search-hit');
  if (hit) open(hit.dataset.searchKind, hit.dataset.searchId);
});
