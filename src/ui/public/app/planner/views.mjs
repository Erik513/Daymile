/** Page rendering. Every function returns an HTML string built from the current snapshot. */
import { addDays } from '../../../../model/shared/calendar.mjs';
import { followsFitness } from '../../../../model/fitness/fitness.mjs';
import { html, raw } from '../core/format.mjs';
import { placed } from '../core/hold.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { fitnessPage, fitnessToday, fitnessWeek } from '../fitness/fitness.mjs';
import { byImportance } from '../../../../model/planner/today.mjs';
import { HOUSEHOLD_PAGES, householdPage, shoppingProgress } from '../household/household.mjs';
import { notesPage } from '../notes/notes.mjs';
import { pageInfo, PLAN_PAGES, view, visiblePages } from '../shell/areas.mjs';
import { manualOrder, matchesFilters, nothingYet, toolbar, withReorder } from './entry-parts.mjs';
import { eventRow, routineRow, taskRow } from './entry-rows.mjs';
import { goalCard } from './goal-card.mjs';
import { todayDisclosure, todayEntries, todayPage } from './today-page.mjs';
import { TRIP_PAGES, tripsPage, tripsProgress } from '../trips/trips.mjs';
import { areaBar, cardHead, segmented } from '../ui/blocks.mjs';

function listCard(kind, title, link, items, tone = '') {
  return html`<section class="card list-card ${tone}">
    ${raw(cardHead({ tone: kind, iconName: kind, title, tools: link }))}
    <ul class="rows">${raw(items.join(''))}</ul>
  </section>`;
}

function tasksPage(data) {
  const filter = view.taskFilter;
  const tasks = data.tasks.filter(matchesFilters)
    .filter((task) => filter === 'all' || Boolean(placed('task', task).completedOn) === (filter === 'done'))
    .sort((a, b) => Number(Boolean(placed('task', a).completedOn)) - Number(Boolean(placed('task', b).completedOn)) || (manualOrder('task') ? 0 : byImportance(a, b) ||
      (a.date || '9999').localeCompare(b.date || '9999') || (a.dueTime || '99').localeCompare(b.dueTime || '99') || a.title.localeCompare(b.title)));
  const counts = { open: data.tasks.filter((task) => !task.completedOn).length, done: data.tasks.filter((task) => task.completedOn).length };
  counts.all = data.tasks.length;
  const labels = { open: t('Open', 'Offen'), done: t('Done', 'Erledigt'), all: t('All', 'Alle') };
  const tabs = html`<div class="segmented" role="group" aria-label="${t('Filter tasks', 'Aufgaben filtern')}">${raw(['open', 'done', 'all'].map((name) =>
    html`<button type="button" data-action="filter" data-filter="${name}" aria-pressed="${filter === name}">${labels[name]}<span class="count">${counts[name]}</span></button>`).join(''))}</div>`;
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  const empty = filtered ? t('No tasks match these filters.', 'Keine Aufgaben entsprechen diesen Filtern.') :
    filter === 'done' ? t('Completed tasks appear here.', 'Hier erscheinen erledigte Aufgaben.') : t('No open tasks. Nice work!', 'Keine offenen Aufgaben. Stark!');
  // Which tasks are listed is said above them when it is not the usual (the choice itself sits in the filters).
  return toolbar(data, 'task', tabs, filter !== 'open') + (filter === 'open' ? '' : html`<h2 class="list-heading">${filter === 'done' ? t('Completed tasks', 'Erledigte Aufgaben') : t('All tasks', 'Alle Aufgaben')}</h2>`) + html`<section class="card list-card">${raw(tasks.length ?
    '<ul class="rows">' + withReorder('task', tasks, () => tasks.map((task) => taskRow(data, task)).join('')) + '</ul>' : nothingYet(empty, filtered ? '' : 'task'))}</section>`;
}

function routinesPage(data) {
  const dueKey = (routine) => routine.schedule.dueOn ?? routine.schedule.next ?? '9999';
  const routines = data.routines.filter((routine) => !followsFitness('routine', routine) && matchesFilters(routine))
    .sort((a, b) => manualOrder('routine') ? 0 : byImportance(a, b) || dueKey(placed('routine', a)).localeCompare(dueKey(placed('routine', b))) || a.title.localeCompare(b.title));
  // What can be ticked now stands apart from what comes later, and from what rests (paused or ended).
  const active = routines.filter(({ schedule }) => schedule.current && !schedule.skipped);
  const resting = routines.filter(({ schedule }) => !active.some((entry) => entry.schedule === schedule) && (schedule.paused || schedule.ended));
  const waiting = routines.filter((entry) => !active.includes(entry) && !resting.includes(entry));
  const daily = active.filter(({ every, unit, weekdays }) => !weekdays?.length && every === 1 && unit === 'days');
  const other = active.filter((entry) => !daily.includes(entry));
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  const group = (entries, title, tone = '') => listCard('routine', title, '',
    withReorder('routine', entries, () => entries.map((entry) => routineRow(data, entry, !entry.schedule.current))), tone);
  // An empty group is not shown; with none at all, one sentence and the button to add.
  const groups = [[daily, t('Daily', 'Täglich')], [other, t('Weekly & custom', 'Wöchentlich & individuell')],
    [waiting, t('Coming up', 'Steht noch an'), 'is-waiting'], [resting, t('Paused & ended', 'Pausiert & beendet'), 'is-waiting']].filter(([entries]) => entries.length);
  return toolbar(data, 'routine') + (groups.length ? columns(groups.map(([entries, title, tone]) => group(entries, title, tone))) :
    '<div class="card">' + nothingYet(filtered ? t('No routines match these filters.', 'Keine Routinen entsprechen diesen Filtern.') :
      t('No routines yet.', 'Noch keine Routinen.'), filtered ? '' : 'routine') + '</div>');
}

/** Two cards stand side by side, a single one takes the whole width. */
const columns = (cards) => cards.length > 1 ? '<div class="columns">' + cards.join('') + '</div>' : cards.join('');

function goalsPage(data) {
  const goals = data.goals.filter((goal) => !followsFitness('goal', goal) && matchesFilters(goal))
    .sort((a, b) => manualOrder('goal') ? 0 : byImportance(a, b) || (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  return toolbar(data, 'goal') + (goals.length ?
    '<div class="goal-grid">' + withReorder('goal', goals, () => goals.map((goal) => goalCard(data, goal)).join('')) + '</div>' :
    '<div class="card">' + nothingYet(filtered ? t('No goals match these filters.', 'Keine Ziele entsprechen diesen Filtern.') :
      t('You have no goals yet.', 'Du hast noch keine Ziele.'), filtered ? '' : 'goal') + '</div>');
}

/** How many events take place in the next 7 days (today included), as in "Next 7 days" of the events page. */
export const eventsSoon = (data) => data.events.filter((event) => event.next && event.next.start <= addDays(data.today, 6)).length;

/** Events in and out of other calendars, next to "New". */
function calendarMenu() {
  const row = (action, symbol, label) => html`<button type="button" class="action-row" data-action="${action}">${raw(icon(symbol))}${label}</button>`;
  return html`<details class="wd-menu"><summary class="icon-button filter-button" aria-label="${t('Import and export', 'Importieren und exportieren')}" title="${t('Import and export', 'Importieren und exportieren')}">${raw(icon('more'))}</summary>
    <div class="wd-menu-list">${raw(row('calendar-import', 'upload', t('Import calendar file', 'Kalenderdatei importieren')) + row('calendar-export', 'download', t('Export events', 'Termine exportieren')))}</div></details>`;
}

function eventsPage(data) {
  const events = data.events.filter(matchesFilters);
  const startOf = (event) => (event.next?.start ?? '') + (event.startTime ?? '');
  const upcoming = events.filter((event) => event.next).sort((a, b) => startOf(a).localeCompare(startOf(b)) || a.title.localeCompare(b.title));
  const weekEnd = addDays(data.today, 6);
  const soon = upcoming.filter((event) => event.next.start <= weekEnd);
  const later = upcoming.filter((event) => event.next.start > weekEnd);
  const past = events.filter((event) => !event.next).sort((a, b) => (b.endDate ?? b.date).localeCompare(a.endDate ?? a.date));
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  const rows = (list) => list.map((event) => eventRow(data, event));
  const cards = [[soon, t('Next 7 days', 'Nächste 7 Tage')], [later, t('Later', 'Später')]].filter(([list]) => list.length)
    .map(([list, title]) => listCard('event', title, '', rows(list)));
  // Coming and past events are always there, also when empty, so both places are known from the start.
  if (!cards.length) cards.push('<section class="card list-card">' + cardHead({ tone: 'event', iconName: 'event', title: t('Coming up', 'Anstehend'), tools: '' }) +
    nothingYet(filtered ? t('No events match these filters.', 'Keine Termine entsprechen diesen Filtern.') : t('No events coming up.', 'Keine anstehenden Termine.'), filtered ? '' : 'event') + '</section>');
  return toolbar(data, 'event', '', false, calendarMenu()) + columns(cards) + todayDisclosure('past-events', t('Past', 'Vergangen'), rows(past), t('No past events.', 'Noch keine vergangenen Termine.'));
}

/** Switch between the lists of the Plan area (only the areas that are switched on in the settings). */
function planSwitch(active) {
  const options = visiblePages().filter((key) => PLAN_PAGES.includes(key)).map((key) => [key, pageInfo(key).title]);
  // In a bar that stays at the top while scrolling, like the switch of the household.
  return areaBar(segmented({ label: t('Plan', 'Planen'), action: 'plan-page', key: 'page', active, options, className: 'plan-switch' }));
}

const pages = { today: todayPage, tasks: tasksPage, routines: routinesPage, goals: goalsPage, events: eventsPage, fitness: (data) => fitnessPage(data, view.fitnessTab), shopping: () => householdPage('shopping'), stock: () => householdPage('stock'), notes: notesPage,
  ...Object.fromEntries(TRIP_PAGES.map((key) => [key, (data) => tripsPage(key, data.today)])) };
export const renderPage = (key, data) => (PLAN_PAGES.includes(key) ? planSwitch(key) : '') + pages[key](data);

/** `{ done, total }` for the page header progress. */
export function pageProgress(key, data) {
  if (key === 'trips' || TRIP_PAGES.includes(key)) return tripsProgress();
  if (key === 'household' || HOUSEHOLD_PAGES.includes(key)) return shoppingProgress();
  // Events are not done and notes have nothing to finish: they have no progress.
  if (key === 'events' || key === 'notes') return { done: 0, total: 0 };
  // Fitness counts today's required entries; with none required, the trainings of the week.
  if (key === 'fitness') return fitnessToday(data).total ? fitnessToday(data) : fitnessWeek(data);
  if (key === 'today') {
    const { doneCount, total } = todayEntries(data);
    return { done: doneCount, total };
  }
  const kind = { tasks: 'task', routines: 'routine', goals: 'goal' }[key];
  const entries = data[key].filter((entry) => !followsFitness(kind, entry) && (key !== 'routines' || (entry.schedule.current && !entry.schedule.skipped)));
  return { total: entries.length, done: entries.filter((entry) => entry.status === 'done').length };
}
