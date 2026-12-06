/** Page rendering. Every function returns an HTML string built from the current snapshot. */
import { displayEntry, t } from './i18n.mjs';
import { DECIMAL_PATTERN, escapeHtml, flag, formatAmount, formatDate, formatDecimal, html, intervalLabel, raw, weekdayOf } from './format.mjs';
import { placed } from './hold.mjs';
import { remember, remembered } from './remember.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { amountBar, weekReview } from './history.mjs';
import { MAX_AMOUNT } from '../../../model/fields.mjs';
import { followsFitness } from '../../../model/fitness.mjs';
import { eventOccurrences } from '../../../model/events.mjs';
import { addDays } from '../../../model/calendar.mjs';
import { fitnessLinkCard, fitnessPage, fitnessToday, fitnessWeek, trainingTodayCard } from './fitness.mjs';
import { tripReminder } from './trip-reminder.mjs';
import { hasExamples } from './examples.mjs';
import { HOUSEHOLD_PAGES, householdInfo, householdPage, shoppingProgress, stockProgress } from './household.mjs';

const PAGES = ['today', 'tasks', 'routines', 'goals', 'events', 'fitness', 'shopping', 'stock', 'trips'];
/** Preference that switches an area on or off (Today is always shown). */
export const PAGE_PREFERENCE = { tasks: 'pageTasks', routines: 'pageRoutines', goals: 'pageGoals', events: 'pageEvents', fitness: 'pageFitness', shopping: 'pageHousehold', stock: 'pageHousehold', trips: 'pageTrips' };
export const visiblePages = () => PAGES.filter((key) => !PAGE_PREFERENCE[key] || preferences()[PAGE_PREFERENCE[key]]);
/** Phones show this many areas in the bottom bar; the rest goes into "More". */
export const BOTTOM_BAR_SLOTS = 5;
/** The pages that make up the Plan area, in the order of its switch. */
export const PLAN_PAGES = ['tasks', 'routines', 'goals', 'events'];
/** The areas of the navigation: Today, Plan (the lists), Fitness, Household, Trips. `plan` leads to the list used last. */
export const navigationAreas = () => {
  const pages = visiblePages();
  const lists = pages.filter((key) => PLAN_PAGES.includes(key));
  return ['today', ...(lists.length ? ['plan'] : []), ...(pages.includes('fitness') ? ['fitness'] : []),
    ...(pages.some((key) => HOUSEHOLD_PAGES.includes(key)) ? ['household'] : []), ...(pages.includes('trips') ? ['trips'] : [])];
};
/** The page a navigation area opens, and the area a page belongs to. */
export const areaTarget = (area) => area === 'plan' ? (visiblePages().includes(view.lastPlan) ? view.lastPlan : visiblePages().find((key) => PLAN_PAGES.includes(key))) :
  area === 'household' ? (HOUSEHOLD_PAGES.includes(view.lastHousehold) ? view.lastHousehold : HOUSEHOLD_PAGES[0]) : area;
export const areaOf = (page) => PLAN_PAGES.includes(page) ? 'plan' : HOUSEHOLD_PAGES.includes(page) ? 'household' : page;

export function pageInfo(key) {
  return {
    today: { icon: 'today', title: t('Today', 'Heute'),
      description: t('Everything due on this planner day.', 'Alles, was an diesem Planertag ansteht.') },
    plan: { icon: 'list', title: t('Plan', 'Planen'),
      description: t('Tasks, routines, goals and events.', 'Aufgaben, Routinen, Ziele und Termine.') },
    tasks: { icon: 'task', title: t('Tasks', 'Aufgaben'),
      description: t('One-time to-dos and their deadlines.', 'Einmalige To-dos und ihre Fälligkeiten.') },
    routines: { icon: 'routine', title: t('Routines', 'Routinen'),
      description: t('Habits and chores that repeat on your schedule.', 'Gewohnheiten und Aufgaben im eigenen Rhythmus.') },
    goals: { icon: 'goal', title: t('Goals', 'Ziele'),
      description: t('Long-term targets and your progress toward them.', 'Langfristige Ziele und dein Fortschritt.') },
    events: { icon: 'event', title: t('Events', 'Termine'),
      description: t('Appointments, birthdays and everything with a fixed date.', 'Verabredungen, Geburtstage und alles mit festem Datum.') },
    fitness: { icon: 'dumbbell', title: t('Fitness', 'Fitness'),
      description: t('Training plans, body weight and goals from your workouts.', 'Trainingspläne, Körpergewicht und Ziele aus deinem Training.') },
    household: householdInfo(),
    shopping: { icon: 'cart', title: t('Shopping list', 'Einkaufsliste'),
      description: t('What to buy next, sorted by the sections of the shop.', 'Was du als Nächstes kaufen willst, nach Ladenbereichen sortiert.') },
    stock: { icon: 'box', title: t('Stock', 'Vorrat'),
      description: t('What is at home, by storage location.', 'Was zu Hause ist, nach Lagerort.') },
    trips: { icon: 'trip', title: t('Trips', 'Reisen'),
      description: t('Plan a trip: route, to-dos, shopping and packing.', 'Plane eine Reise: Route, To-dos, Einkauf und Packliste.') }
  }[key];
}

/** UI-only view state (not persisted). */
export const view = {
  todayMode: remembered('todayMode', 'day'),
  /** The list of the Plan area opened last (the Plan entry of the navigation leads there). */
  lastPlan: remembered('lastPlan', 'tasks'),
  /** The household page opened last (shopping list or stock). */
  lastHousehold: remembered('lastHousehold', 'shopping'),
  taskFilter: remembered('taskFilter', 'open'),
  categoryFilter: remembered('categoryFilter', ''),
  importantOnly: remembered('importantOnly', false),
  search: '',
  /** Weeks back shown in the weekly review (0 = this week). */
  reviewOffset: 0,
  expanded: remembered('expanded', undefined),
  /** Folded sections on Today the user opened; they stay open when the page re-renders and after a reload. */
  openSections: new Set(remembered('openSections', [])),
  /** Progress of the trip planner, reported by its frame. */
  tripProgress: { done: 0, total: 0 }
};

/** Keeps the view state for the next visit (called after every render). */
export function saveView() {
  remember('todayMode', view.todayMode);
  remember('lastPlan', view.lastPlan);
  remember('lastHousehold', view.lastHousehold);
  remember('taskFilter', view.taskFilter);
  remember('categoryFilter', view.categoryFilter);
  remember('importantOnly', view.importantOnly);
  remember('expanded', view.expanded ?? null);
  remember('openSections', [...view.openSections]);
}

/** "Today" for an entry: the snapshot gives every task and routine its own day (see day-window.mjs). */
const todayOf = (data, entry) => entry?.today ?? data.today;

const isExpanded = (kind, id) => view.expanded?.kind === kind && view.expanded.id === id;
const actionAttributes = (action, kind, id) => raw(html` data-action="${action}" data-kind="${kind}" data-id="${id}"`);
const expandedAttributes = (kind, id) => raw(' aria-expanded="' + isExpanded(kind, id) + '"' +
  (isExpanded(kind, id) ? ' aria-controls="details-' + escapeHtml(id) + '"' : ''));

const statusLabels = () => ({
  overdue: t('Overdue', 'Überfällig'), dueSoon: t('Due soon', 'Bald fällig'), open: t('Open', 'Offen'), done: t('Done', 'Erledigt'),
  paused: t('Paused', 'Pausiert'), skipped: t('Skipped', 'Ausgelassen')
});

export function statusBadge(status) {
  const label = statusLabels()[status];
  return label ? html`<span class="badge" data-status="${status}">${label}</span>` : '';
}

function categoryBadge(data, entry) {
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

function emptyState(message, kind) {
  return html`<div class="empty">${raw(icon('empty'))}<p>${message}</p>${kind ? raw(addRow(kind)) : ''}</div>`;
}

/* ----- Filtering ----- */

function matchesFilters(entry) {
  const { categoryFilter, search } = view;
  const ids = entry.categoryIds ?? [];
  if (view.importantOnly && !entry.important) return false;
  if (categoryFilter === 'uncategorized' && ids.length) return false;
  if (categoryFilter && categoryFilter !== 'uncategorized' && !ids.includes(categoryFilter)) return false;
  if (!search) return true;
  const shown = displayEntry(entry);
  return (shown.title + ' ' + (shown.notes ?? '') + ' ' + (shown.location ?? '')).toLocaleLowerCase().includes(search.toLocaleLowerCase());
}

function toolbar(data, kind, extra = '') {
  const categories = data.categories.length ? html`
    <label class="select-field compact">${raw(icon('filter'))}<span class="sr-only">${t('Category', 'Kategorie')}</span>
      <select id="category-filter">
        <option value="">${t('All categories', 'Alle Kategorien')}</option>
        <option value="uncategorized"${flag('selected', view.categoryFilter === 'uncategorized')}>${t('Uncategorized', 'Ohne Kategorie')}</option>
        ${raw(sortedCategories(data).map((category) => html`<option value="${category.id}"${flag('selected', category.id === view.categoryFilter)}>${category.name}</option>`).join(''))}
      </select></label>` : '';
  return html`<div class="toolbar">
    ${raw(extra)}
    <label class="search-field"><span class="sr-only">${t('Search', 'Suchen')}</span>
      <input id="search" type="search" placeholder="${t('Search …', 'Suchen …')}" value="${view.search}" autocomplete="off"></label>
    ${raw(categories)}
    <button type="button" class="filter-chip" data-action="toggle-important" aria-pressed="${view.importantOnly}" title="${t('Show only important entries', 'Nur wichtige Einträge zeigen')}">${raw(icon('flag'))}<span>${t('Important', 'Wichtig')}</span></button>
    ${raw(sortSelect(kind))}
    ${raw(newButton('button primary', kind))}
  </div>`;
}

/* ----- Entry rows ----- */

/** The title: a tap opens the entry (its editor); with an amount or steps it folds them out instead. */
function entryTitle(entry, kind, expandable) {
  if (!expandable) return html`<button type="button" class="entry-title opens"${actionAttributes('edit', kind, entry.id)} aria-haspopup="dialog"><span>${entry.title}</span></button>`;
  return html`<button type="button" class="entry-title expandable"${actionAttributes('expand', kind, entry.id)}${expandedAttributes(kind, entry.id)}><span>${entry.title}</span>${raw(icon('chevron'))}</button>`;
}

const SORT_PREFERENCE = { task: 'sortTasks', routine: 'sortRoutines', goal: 'sortGoals' };
const manualOrder = (kind) => preferences()[SORT_PREFERENCE[kind]] === 'manual';

/** While a list page renders in manual order, the visible ids in order (for ↑/↓). */
let reorderList = null;

function moveButtons(entry, kind) {
  if (reorderList?.kind !== kind) return '';
  const index = reorderList.ids.indexOf(entry.id);
  if (index < 0) return '';
  const button = (direction, target, label, symbol) => html`<button type="button" class="icon-button move"${actionAttributes('move', kind, entry.id)} data-target="${target ?? ''}" data-place="${direction < 0 ? 'before' : 'after'}" aria-label="${label + ': ' + entry.title}" title="${label}"${raw(target ? '' : ' disabled')}>${raw(icon(symbol))}</button>`;
  return html`<span class="move-buttons">${raw(button(-1, reorderList.ids[index - 1], t('Move up', 'Nach oben'), 'up'))}${raw(button(1, reorderList.ids[index + 1], t('Move down', 'Nach unten'), 'down'))}</span>`;
}

/** Renders `render()` with ↑/↓ buttons for the given entries when the list is in manual order. */
function withReorder(kind, entries, render) {
  reorderList = manualOrder(kind) && !view.search ? { kind, ids: entries.map(({ id }) => id) } : null;
  try { return render(); } finally { reorderList = null; }
}

function sortSelect(kind) {
  const key = SORT_PREFERENCE[kind];
  if (!key) return '';
  const option = (value, label) => html`<option value="${value}"${flag('selected', preferences()[key] === value)}>${label}</option>`;
  return html`<label class="select-field compact">${raw(icon('sort'))}<span class="sr-only">${t('Order', 'Reihenfolge')}</span>
    <select class="sort-mode" data-preference-key="${key}">${raw(option('due', t('By due date', 'Nach Fälligkeit')))}${raw(option('manual', t('My own order', 'Eigene Reihenfolge')))}</select></label>`;
}

function editButton(entry, kind) {
  return moveButtons(entry, kind) + html`<button type="button" class="icon-button"${actionAttributes('menu', kind, entry.id)} aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + entry.title}" title="${t('Postpone, pause, edit …', 'Verschieben, pausieren, bearbeiten …')}">${raw(icon('more'))}</button>`;
}

const recordedAmount = (entry) => entry.schedule?.amount ?? entry.measurement.amount;
const measuredTarget = (entry) => entry.schedule?.target ?? entry.measurement.target;
/** A compact progress line: the bar on the left, the value (e.g. "1/2 L") on the right. */
function miniProgress(value, max, label, name) {
  const done = value >= max;
  return html`<div class="mini-progress${raw(done ? ' is-full' : '')}"><progress value="${Math.min(value, max)}" max="${max}" aria-label="${name}"></progress><span class="mini-value">${label}</span></div>`;
}

const amountFraction = (entry) => formatDecimal(recordedAmount(entry) / 1000) + '/' + formatAmount(measuredTarget(entry), entry.measurement.unit);

/** Progress editor in one line: quick ± step, then a free amount to add or subtract. */
function measuredProgress(entry, kind) {
  const { id, measurement: { step, unit } } = entry;
  const amount = recordedAmount(entry);
  const portion = formatAmount(step, unit);
  const quick = (direction, label, text) => html`<button type="button" class="button secondary small"${actionAttributes('adjust', kind, id)} data-direction="${direction}" aria-label="${label}"${flag('disabled', direction < 0 && amount === 0)}>${text}</button>`;
  return html`<form autocomplete="off" class="progress-editor" data-progress-form="${kind}" data-id="${id}">
    ${raw(quick(-1, t('Subtract ', 'Abziehen ') + portion, '−' + portion))}
    ${raw(quick(1, t('Add ', 'Hinzufügen ') + portion, '+' + portion))}
    <span class="divider" aria-hidden="true"></span>
    <label class="sr-only" for="progress-${id}">${t('Amount', 'Menge')}</label>
    <input id="progress-${id}" name="amount" type="number" min="0.001" max="100000000" step="0.001" inputmode="decimal" placeholder="${t('Amount', 'Menge')}" title="${unit ? t('Amount in ', 'Menge in ') + unit : t('Amount', 'Menge')}" required>
    <button type="submit" class="icon-button solid" value="1" aria-label="${t('Add amount', 'Menge hinzufügen')}" title="${t('Add', 'Hinzufügen')}">${raw(icon('plus'))}</button>
    <button type="submit" class="icon-button" value="-1" aria-label="${t('Subtract amount', 'Menge abziehen')}" title="${t('Subtract', 'Abziehen')}">${raw(icon('minus'))}</button>
  </form>`;
}

function goalProgressForm(goal) {
  return html`<form autocomplete="off" class="amount-form" data-progress-form="goal" data-id="${goal.id}">
    <label class="sr-only" for="progress-${goal.id}">${t('Current value', 'Aktueller Stand')}</label>
    <input id="progress-${goal.id}" name="amount" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${String(goal.progress).replace('.', t('.', ','))}" placeholder="${t('Current value', 'Aktueller Stand')}" required>
    <button type="submit" class="button primary small">${t('Save', 'Speichern')}</button>
  </form>`;
}

function milestoneUnit(entry) {
  const unit = entry.measurement?.unit ?? entry.unit;
  return unit ? ' ' + unit : '';
}

function milestoneDuration(days, routine) {
  return routine ? t(days + ' occurrences in a row', days + ' Wiederholungen in Folge') : t(days + ' days in a row', days + ' Tage in Folge');
}

function milestoneSummary(entry, routine = false) {
  if (!entry.milestones?.length) return '';
  const active = routine ? entry.schedule.activeMilestone : entry.activeMilestone;
  if (!active) return html`<p class="milestone-summary">${raw(icon('check'))}${t('All milestones reached', 'Alle Zwischenziele erreicht')}</p>`;
  const milestone = entry.milestones[active.index];
  const bound = entry.direction === 'decrease' ? t('At most ', 'Höchstens ') : t('At least ', 'Mindestens ');
  const streak = milestone.days > 1 ? ' · ' + active.streak + ' / ' + milestoneDuration(milestone.days, routine) : '';
  return html`<p class="milestone-summary">${raw(icon('goal'))}<strong>${t('Milestone ', 'Zwischenziel ') + (active.index + 1)}</strong><span>${bound + formatDecimal(milestone.target) + milestoneUnit(entry) + streak}</span></p>`;
}

function milestoneList(entry, routine) {
  if (!entry.milestones?.length) return '';
  const active = routine ? entry.schedule.activeMilestone : entry.activeMilestone;
  const lastReached = entry.milestones.findLastIndex(({ reachedOn }) => reachedOn);
  const kind = routine ? 'routine' : 'goal';
  const undo = html`<button type="button" class="link small undo-milestone"${actionAttributes('undo-milestone', kind, entry.id)} title="${t('Take back the last counted day', 'Den zuletzt gezählten Tag zurücknehmen')}">${t('Undo', 'Rückgängig')}</button>`;
  return html`<ol class="milestone-list">${raw(entry.milestones.map((milestone, index) => {
    const duration = milestone.days > 1 ? ' · ' + milestoneDuration(milestone.days, routine) : '';
    const state = milestone.reachedOn ? statusBadge('done') + (index === lastReached ? undo : '') :
      index === active?.index ? html`<span class="badge" data-status="open">${t('Current', 'Aktuell')}</span>` : '';
    return html`<li><span>${formatDecimal(milestone.target) + milestoneUnit(entry) + duration}</span>${raw(state)}</li>`;
  }).join(''))}</ol>`;
}

/** "1/2 steps" with a small bar: how far the preparation is. */
function checklistProgress(steps, title) {
  const done = steps.filter((step) => step.done).length;
  return miniProgress(done, steps.length, done + '/' + steps.length + ' ' + (steps.length === 1 ? t('step', 'Schritt') : t('steps', 'Schritte')),
    t('Steps for ', 'Zwischenschritte für ') + title);
}

function checklistDetails(entry, kind) {
  return html`<ul class="checklist">${raw(entry.checklist.map((item) => html`<li><button type="button" class="check small${raw(item.done ? ' is-done' : '')}"${actionAttributes('check-item', kind, entry.id)} data-item="${item.id}" aria-pressed="${item.done}"><span class="check-box">${raw(item.done ? icon('check') : '')}</span><span class="checklist-title">${item.title}</span></button></li>`).join(''))}</ul>`;
}

function entryDetails(entry, kind, today) {
  if (!isExpanded(kind, entry.id)) return '';
  const body = kind === 'goal' ? goalProgressForm(entry) : entry.checklist?.length ? checklistDetails(entry, kind) : measuredProgress(entry, kind);
  const notes = entry.notes ? html`<p class="entry-notes">${entry.notes}</p>` : '';
  const chart = kind === 'routine' && entry.measurement && today ? amountBar(entry, today) : '';
  return html`<div class="entry-details" id="details-${entry.id}">${raw(body)}${raw(chart)}${raw(milestoneList(entry, kind === 'routine'))}${raw(notes)}</div>`;
}

/** "Example" on a built-in example that has not been edited. */
const sampleBadge = (entry) => entry.sample ? html`<span class="badge" data-status="sample">${t('Example', 'Beispiel')}</span>` : '';
const importantFlag = (entry) => entry.important ?
  html`<span class="important-flag" title="${t('Important', 'Wichtig')}">${raw(icon('flag'))}<span class="sr-only">${t('Important', 'Wichtig')}</span></span>` : '';
/** Sorts important entries first. */
const byImportance = (a, b) => Number(Boolean(b.important)) - Number(Boolean(a.important));

const kindIcon = (kind) => html`<span class="kind-icon ${kind}" title="${{ task: t('Task', 'Aufgabe'), routine: t('Routine', 'Routine'), event: t('Event', 'Termin') }[kind]}">${raw(icon(kind))}</span>`;

/** A filled badge for open entries due today, so they stand out from the rest. */
/** "Due today"; for an entry already on the new date (between midnight and the planner day change) "Due from midnight". */
/** Under "Do today" the section already says it: there only a time is shown, and nothing without one. */
const dueTodayBadge = (time, newDay) => html`<span class="badge due-today${raw(time ? ' has-time' : '')}">${raw(icon('today'))}<span class="due-label">${(newDay ? t('Due from midnight', 'Fällig ab 0 Uhr') : t('Due today', 'Heute fällig')) + (time ? ' · ' : '')}</span>${time}</span>`;

/** Whether an open task or routine is due on its planner day: the same rule for the lists and the search. */
function isDueToday(data, entry, kind) {
  const shown = displayEntry(entry);
  const today = todayOf(data, shown);
  if (kind === 'task') return shown.date === today;
  if (kind === 'routine') return Boolean(shown.schedule.current) && shown.schedule.dueOn === today && !shown.schedule.done;
  return false;
}

/** The badge of an entry: "Due today" (filled) for an open entry due today, otherwise its status. */
function entryBadge(data, entry, kind, { done = false, dueToday = isDueToday(data, entry, kind), dueTime = entry.dueTime } = {}) {
  return dueToday && !done && entry.status !== 'overdue' ? dueTodayBadge(dueTime, todayOf(data, entry) > data.today) : statusBadge(entry.status);
}
export const searchBadge = (data, entry, kind) => entryBadge(data, displayEntry(entry), kind, { done: Boolean(entry.completedOn) });

function listRow(data, entry, kind, { meta, notes = '', done, checkable = true, extra = '', showKind = false, dueToday = false, dueTime = '' }) {
  // Steps fold out under the title; the task itself keeps its own tick.
  const checklist = checkable && entry.checklist?.length ? entry.checklist : null;
  const measured = checkable && Boolean(entry.measurement);
  const expandable = measured || Boolean(checklist);
  const check = checkable ? html`<button type="button" class="check${raw(done ? ' is-done' : '')}"${actionAttributes(measured ? 'expand' : 'toggle', kind, entry.id)} data-control="check" aria-label="${(measured ? t('Progress for ', 'Fortschritt für ') : '') + entry.title}"${raw(measured ? expandedAttributes(kind, entry.id) : ' aria-pressed="' + done + '"')}><span class="check-box">${raw(done ? icon('check') : measured ? icon('plus') : '')}</span></button>` :
    html`<span class="check placeholder">${raw(icon(kind === 'event' ? 'event' : 'calendar'))}</span>`;
  return html`<li class="row${raw(done ? ' is-done' : '')}${raw(dueToday && !done ? ' is-due-today' : '')}" data-status="${entry.status}">
    ${raw(check)}
    <div class="row-body">
      ${raw(entryTitle(entry, kind, expandable))}
      <div class="row-meta">${raw(sampleBadge(entry))}${raw(importantFlag(entry))}${raw(showKind ? kindIcon(kind) : '')}${raw(entryBadge(data, entry, kind, { done, dueToday, dueTime }))}${raw(meta ? html`<span class="row-text">${meta}</span>` : '')}${raw(categoryBadge(data, entry))}</div>
      ${raw(notes ? html`<p class="row-notes">${notes}</p>` : '')}
      ${raw(checklist ? checklistProgress(checklist, entry.title) :
        measured ? miniProgress(recordedAmount(entry), measuredTarget(entry), amountFraction(entry), t('Progress for ', 'Fortschritt für ') + entry.title) : '')}
      ${raw(extra)}
    </div>
    ${raw(editButton(entry, kind))}
    ${raw(expandable ? entryDetails(entry, kind, data.today) : '')}
  </li>`;
}

function taskDate(data, task) {
  if (!task.date) return t('No due date', 'Ohne Termin');
  const date = task.date === todayOf(data, task) ? t('Today', 'Heute') : formatDate(task.date);
  return date + (task.dueTime ? t(' at ', ' um ') + task.dueTime : '');
}

function taskRow(data, entry, showKind = false) {
  const task = displayEntry(entry);
  const dueToday = isDueToday(data, task, 'task');
  const when = dueToday ? '' : taskDate(data, task);
  // The note goes on its own line below; with an amount or steps it is in the details that open.
  return listRow(data, task, 'task', { meta: when, notes: task.measurement || task.checklist?.length ? '' : task.notes, done: Boolean(task.completedOn), showKind,
    dueToday, dueTime: task.dueTime });
}

/** "Today", "Tomorrow" or the date. */
function relativeDay(data, date) {
  if (date === data.today) return t('Today', 'Heute');
  if (date === addDays(data.today, 1)) return t('Tomorrow', 'Morgen');
  return formatDate(date);
}

const RECURRENCE_LABELS = () => ({ weekly: t('Weekly', 'Wöchentlich'), monthly: t('Monthly', 'Monatlich'), yearly: t('Yearly', 'Jährlich') });

/** When an event takes place: on a page of days only the time (and until when it runs), in lists also the date. */
function eventWhen(data, event, day) {
  const occurrence = day ? eventOccurrences(event, day, day)[0] : event.next;
  const time = event.startTime ? event.startTime + (event.endTime ? '–' + event.endTime : '') : t('All day', 'Ganztägig');
  if (!occurrence) return [t('Over', 'Vorbei') + ' · ' + formatDate(event.endDate ?? event.date)];
  const several = occurrence.end !== occurrence.start;
  const date = day ? (several ? t('until ', 'bis ') + formatDate(occurrence.end) : '') :
    relativeDay(data, occurrence.start) + (several ? ' – ' + formatDate(occurrence.end) : '');
  return [date, time];
}

/** An event: not tickable; the time first, then place and repetition. */
function eventRow(data, entry, day, showKind = false) {
  const event = displayEntry(entry);
  const meta = [...eventWhen(data, event, day), event.location, RECURRENCE_LABELS()[event.recurrence]].filter(Boolean).join(' · ');
  return listRow(data, event, 'event', { meta, notes: event.notes, checkable: false, showKind });
}

/** Events in the order of the day: all-day ones first, then by start time. */
const byEventTime = (a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.title.localeCompare(b.title);

/** Tickable chips for routines that repeat several times per day. */
function timeSlots(routine) {
  const ticked = routine.schedule.timesDone ?? [];
  const chips = routine.times.map((time) => {
    const done = ticked.includes(time);
    return html`<button type="button" class="time-slot${raw(done ? ' is-done' : '')}"${actionAttributes('check-time', 'routine', routine.id)} data-time="${time}" aria-pressed="${done}">${raw(done ? icon('check') : icon('clock'))}${time}</button>`;
  }).join('');
  return html`<div class="time-slots">${raw(chips)}</div>`;
}

function routineRow(data, entry, upcoming = false, showKind = false) {
  const routine = displayEntry(entry);
  const { schedule } = routine;
  const today = todayOf(data, routine);
  let date = schedule.dueOn === today ? t('Due today', 'Heute fällig') :
    schedule.current && schedule.dueOn ? t('Due ', 'Fällig am ') + formatDate(schedule.dueOn) : '';
  if (schedule.paused) date = t('Paused until ', 'Pausiert bis ') + formatDate(schedule.pausedUntil);
  else if (schedule.ended) date = t('Ended ', 'Beendet am ') + formatDate(schedule.endedOn ?? routine.end);
  else if (upcoming) date = formatDate(schedule.next);
  else if (schedule.done) {
    date = schedule.completedOn === today ? t('Done today', 'Heute erledigt') :
      schedule.dueOn === today ? t('Done on ', 'Erledigt am ') + formatDate(schedule.completedOn) :
        schedule.nextDueOn ? t('Next due ', 'Nächste Fälligkeit ') + formatDate(schedule.nextDueOn) :
        schedule.next ? t('Next ', 'Nächster Termin ') + formatDate(schedule.next) : t('Done', 'Erledigt');
  } else if (schedule.skipped) date = t('Skipped this time', 'Diesmal ausgelassen');
  else if (!date) date = t('Since ', 'Seit ') + formatDate(schedule.current);
  const moved = routine.moves?.find(({ to }) => to === (schedule.current ?? schedule.next));
  if (moved) date += t(' · moved from ', ' · verschoben vom ') + formatDate(moved.from);
  const end = routine.end && !schedule.ended ? ' · ' + t('Ends ', 'Endet am ') + formatDate(routine.end) : '';
  const dueToday = !upcoming && isDueToday(data, routine, 'routine');
  if (dueToday) date = '';
  // The steps of the current occurrence, ticked or not (they start afresh every time).
  const shown = routine.checklist?.length ?
    { ...routine, checklist: routine.checklist.map((step) => ({ ...step, done: Boolean(schedule.checklistDone?.includes(step.id)) })) } : routine;
  return listRow(data, shown, 'routine', {
    dueToday, dueTime: routine.dueTime,
    meta: [intervalLabel(routine), date].filter(Boolean).join(' · ') + end,
    done: !upcoming && schedule.done,
    checkable: !upcoming && !schedule.ended && !schedule.paused && !schedule.skipped,
    extra: !upcoming && schedule.current ? (routine.times?.length && !schedule.paused && !schedule.skipped ? timeSlots(routine) : '') + milestoneSummary(routine, true) : '',
    showKind
  });
}

/* ----- Goal cards ----- */

function goalMeter(goal) {
  const active = goal.activeMilestone;
  const milestone = active && goal.milestones[active.index];
  if (milestone?.days > 1) return { value: active.streak, max: milestone.days };
  const target = milestone?.target ?? goal.target;
  if (goal.direction !== 'decrease') return { value: Math.min(goal.progress, target), max: target };
  if (!milestone) return { value: goal.ratio, max: 1 };
  const range = goal.startValue - target;
  return { value: range > 0 ? Math.max(0, Math.min(1, (goal.startValue - goal.progress) / range)) : 0, max: 1 };
}

/** "Body weight" or "Squats" for the fitness value a goal follows. */
export function fitnessSourceLabel(data, source) {
  if (source.type === 'bodyweight') return t('Body weight', 'Körpergewicht');
  if (source.type === 'steps') return source.metric === 'best' ? t('Steps (best day)', 'Schritte (bester Tag)') : t('Steps (total)', 'Schritte (Summe)');
  const exercise = data.fitness?.plans.flatMap((plan) => plan.days.flatMap((day) => day.exercises)).find(({ id }) => id === source.id);
  return exercise?.name ?? t('Exercise', 'Übung');
}

function goalCard(data, entry) {
  const goal = displayEntry(entry);
  const unit = goal.unit ? ' ' + goal.unit : '';
  const meter = goalMeter(goal);
  const milestone = goal.activeMilestone && goal.milestones[goal.activeMilestone.index];
  const values = milestone?.days > 1 ? goal.activeMilestone.streak + '/' + milestone.days + ' ' + t('days', 'Tage') :
    goal.direction === 'decrease' ? formatDecimal(goal.progress) + ' → ' + formatDecimal(goal.target) + unit :
    formatDecimal(goal.progress) + '/' + formatDecimal(goal.target) + unit;
  const step = formatDecimal(goal.step ?? 1);
  const stepButton = (direction, label, disabled) => html`<button type="button" class="button secondary small"${actionAttributes('adjust', 'goal', goal.id)} data-direction="${direction}" aria-label="${label}"${flag('disabled', disabled)}>${(direction < 0 ? '−' : '+') + step}</button>`;
  const source = goal.linkedRoutineId && data.routines.find(({ id }) => id === goal.linkedRoutineId);
  const linked = source ? html`<span class="linked-source" title="${t('Progress comes from this routine', 'Der Fortschritt kommt aus dieser Routine')}">${raw(icon('routine'))}${displayEntry(source).title}</span>` : '';
  const fitnessSource = goal.fitnessSource ? html`<span class="linked-source" title="${t('Progress comes from Fitness', 'Der Fortschritt kommt aus Fitness')}">${raw(icon('dumbbell'))}${fitnessSourceLabel(data, goal.fitnessSource)}</span>` : '';
  const due = goal.date ? html`<span class="row-text">${t('By ', 'Bis ') + formatDate(goal.date) + (goal.dueTime ? t(' at ', ' um ') + goal.dueTime : '')}</span>` : '';
  return html`<article class="card goal-card${raw(goal.status === 'done' ? ' is-done' : '')}">
    <header class="goal-head">
      <span class="tile-icon goal">${raw(icon('goal'))}</span>
      <div class="goal-title">${raw(entryTitle(goal, 'goal', true))}<div class="row-meta">${raw(sampleBadge(goal))}${raw(importantFlag(goal))}${raw(statusBadge(goal.status))}${raw(due)}${raw(linked)}${raw(fitnessSource)}${raw(categoryBadge(data, goal))}</div></div>
      ${raw(editButton(goal, 'goal'))}
    </header>
    <div class="goal-progress">
      ${raw(miniProgress(meter.value, meter.max, values, t('Progress for ', 'Fortschritt für ') + goal.title))}
      ${raw(stepButton(-1, t('Decrease by ', 'Senken um ') + step, goal.progress === 0))}
      ${raw(stepButton(1, t('Increase by ', 'Erhöhen um ') + step, goal.progress >= MAX_AMOUNT))}
    </div>
    ${raw(milestoneSummary(goal))}
    ${raw(entryDetails(goal, 'goal', data.today))}
  </article>`;
}

/* ----- Pages ----- */

/**
 * Groups everything relevant for today by urgency:
 *  - now:   overdue, or due today (tasks dated today, routines due today)
 *  - soon:  "due soon" but not due today
 *  - later: everything else that is open, plus upcoming routines
 *  - done:  completed today
 *  - next:  between midnight and the planner day change, what already belongs to the new date (entries whose day
 *           starts at midnight, see day-window.mjs); kept apart and not counted for the planner day that still runs
 */
export function todayEntries(data) {
  const { today } = data;
  const items = [];
  // `at` is the entry as it counts for placing (the state before a held change); `entry` is shown.
  for (const task of data.tasks) {
    const at = placed('task', task);
    const own = todayOf(data, task);
    items.push({ kind: 'task', entry: task, at, done: Boolean(task.completedOn), doneToday: task.completedOn === own, placedDone: Boolean(at.completedOn),
      due: at.date || '9999-12-31', time: at.dueTime || '99:99', dueToday: at.date === own, newDay: own > today });
  }
  for (const routine of data.routines) {
    if (followsFitness('routine', routine)) continue;
    const at = placed('routine', routine);
    const { schedule } = at;
    if (!schedule.current || schedule.paused || schedule.skipped || schedule.ended) continue;
    const own = todayOf(data, routine);
    items.push({ kind: 'routine', entry: routine, at, done: routine.schedule.done, doneToday: routine.schedule.done && routine.schedule.completedOn === own,
      placedDone: schedule.done, due: schedule.dueOn ?? '9999-12-31', time: at.dueTime || '99:99', dueToday: Boolean(schedule.dueOn) && schedule.dueOn <= own, newDay: own > today });
  }
  const byDeadline = (a, b) => a.due.localeCompare(b.due) || a.time.localeCompare(b.time) || a.entry.title.localeCompare(b.entry.title);
  const isOverdue = (item) => item.at.status === 'overdue';
  // Due on the new date (and not overdue): belongs to the next day, not to the planner day that still runs.
  const isNext = (item) => item.newDay && item.dueToday && !isOverdue(item);
  const open = items.filter((item) => !item.placedDone);
  const next = open.filter(isNext).sort((a, b) => byImportance(a.entry, b.entry) || byDeadline(a, b));
  const now = open.filter((item) => !isNext(item) && (isOverdue(item) || item.dueToday))
    .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || byImportance(a.entry, b.entry) || byDeadline(a, b));
  const soon = open.filter((item) => !now.includes(item) && !next.includes(item) && item.at.status === 'dueSoon')
    .sort((a, b) => byImportance(a.entry, b.entry) || byDeadline(a, b));
  const later = open.filter((item) => !now.includes(item) && !next.includes(item) && !soon.includes(item)).sort(byDeadline);
  const upcoming = data.routines.filter((routine) => !followsFitness('routine', routine) && !routine.schedule.current && routine.schedule.next && !routine.schedule.paused)
    .sort((a, b) => a.schedule.next.localeCompare(b.schedule.next)).slice(0, 3);
  // Finished entries that are no longer held go below the open ones; the counts always use the real state.
  const done = items.filter((item) => item.doneToday && item.placedDone && !item.newDay);
  const nextDone = items.filter((item) => item.doneToday && item.placedDone && item.newDay);
  const remaining = now.filter((item) => !item.done);
  const doneCount = items.filter((item) => item.doneToday && !item.newDay).length;
  const nextDate = items.find((item) => item.newDay)?.entry.today;
  return { now, soon, later, upcoming, done, next, nextDone, nextDate, remaining: remaining.length, doneCount, overdue: remaining.filter(isOverdue).length, total: doneCount + remaining.length };
}

const todayRow = (data, { kind, entry }) => kind === 'task' ? taskRow(data, entry, true) : routineRow(data, entry, false, true);

function todayHero(entries) {
  const { remaining, doneCount } = entries;
  const state = remaining ? 'todo' : doneCount ? 'done' : 'empty';
  const headline = {
    todo: remaining === 1 ? t('1 thing left for today', 'Noch 1 Sache für heute') :
      t(remaining + ' things left for today', 'Noch ' + remaining + ' Dinge für heute'),
    done: t('Everything for today is done!', 'Alles für heute erledigt!'),
    empty: t('Nothing is due today', 'Heute steht nichts an')
  }[state];
  const fact = (tone, count, label) => count ? html`<span class="fact" data-tone="${tone}">${count + ' ' + label}</span>` : '';
  const facts = fact('overdue', entries.overdue, t('overdue', 'überfällig')) +
    fact('accent', remaining - entries.overdue, t('due today', 'heute fällig')) +
    fact('done', doneCount, t('done', 'erledigt')) +
    fact('soon', entries.soon.length, t('due soon', 'bald fällig'));
  const percent = entries.total ? Math.round(doneCount / entries.total * 100) : 0;
  const progress = entries.total ? html`<div class="hero-progress">
      <progress value="${doneCount}" max="${entries.total}" aria-label="${t('Progress today', 'Fortschritt heute')}"></progress>
      <span class="hero-fraction">${doneCount + '/' + entries.total}</span><span class="hero-percent">${percent + ' %'}</span>
    </div>` : '';
  return html`<section class="today-hero" data-state="${state}">
    <div class="hero-count" aria-hidden="true">${raw(state === 'todo' ? String(remaining) : icon(state === 'done' ? 'check' : 'today'))}</div>
    <div class="hero-copy">
      <h2>${headline}</h2>
      ${raw(facts ? '<div class="hero-facts">' + facts + '</div>' : '')}
      ${raw(progress)}
    </div>
    <div class="hero-actions">
      ${raw(newButton('button secondary small'))}
    </div>
  </section>`;
}

function todaySection(tone, title, hint, rows, count = rows.length) {
  if (!rows.length) return '';
  return html`<section class="card today-section" data-tone="${tone}">
    <header class="section-title"><span class="tone-dot"></span><h2>${title}</h2><span class="count">${count}</span><span class="hint">${hint}</span></header>
    <ul class="rows">${raw(rows.join(''))}</ul>
  </section>`;
}

function todayDisclosure(tone, title, rows) {
  if (!rows.length) return '';
  return html`<details class="card today-section disclosure-card" data-tone="${tone}" data-section="${tone}"${flag('open', view.openSections.has(tone))}>
    <summary class="section-title"><span class="tone-dot"></span><h2>${title}</h2><span class="count">${rows.length}</span></summary>
    <ul class="rows">${raw(rows.join(''))}</ul>
  </details>`;
}

/* ----- Week ----- */

function dayLabel(data, date, offset) {
  if (offset === 0) return t('Today', 'Heute');
  if (offset === 1) return t('Tomorrow', 'Morgen');
  return weekdayOf(date, 'long');
}

/** A compact line for a routine occurrence on a later day (it cannot be ticked yet). */
function upcomingRoutineRow(data, entry) {
  const routine = displayEntry(entry);
  const meta = [intervalLabel(routine), routine.dueTime].filter(Boolean).join(' · ');
  return html`<li class="row agenda-row">
    <span class="check placeholder">${raw(icon('routine'))}</span>
    <div class="row-body"><span class="entry-title">${routine.title}</span>
      <div class="row-meta">${raw(importantFlag(routine))}<span class="row-text">${meta}</span>${raw(categoryBadge(data, routine))}</div></div>
    ${raw(editButton(routine, 'routine'))}
  </li>`;
}

function goalDeadlineRow(data, entry) {
  const goal = displayEntry(entry);
  return html`<li class="row agenda-row">
    <span class="check placeholder">${raw(icon('goal'))}</span>
    <div class="row-body"><span class="entry-title">${goal.title}</span>
      <div class="row-meta">${raw(statusBadge(goal.status))}<span class="row-text">${t('Target date', 'Zieldatum') + (goal.dueTime ? ' · ' + goal.dueTime : '')}</span></div></div>
    ${raw(editButton(goal, 'goal'))}
  </li>`;
}

/** The cards of the agenda days `offsets` (0 = today): what is due, by tasks, routines and goal dates. */
function agendaDays(data, offsets) {
  const byId = (list) => new Map(data[list].map((entry) => [entry.id, entry]));
  const tasks = byId('tasks');
  const routines = byId('routines');
  const goals = byId('goals');
  const events = byId('events');
  return '<div class="week">' + offsets.map((offset) => {
    const day = data.agenda[offset];
    const rows = [
      ...day.events.map((id) => events.get(id)).filter(Boolean).sort(byEventTime).map((event) => eventRow(data, event, day.date, true)),
      ...day.tasks.map((id) => taskRow(data, tasks.get(id), true)),
      ...day.routines.filter((id) => !followsFitness('routine', routines.get(id))).map((id) => offset === 0 ? routineRow(data, routines.get(id), false, true) : upcomingRoutineRow(data, routines.get(id))),
      ...day.goals.map((id) => goalDeadlineRow(data, goals.get(id)))
    ];
    return html`<section class="card week-day${raw(offset === 0 ? ' is-today' : '')}${raw(rows.length ? '' : ' is-empty')}">
      <header class="section-title"><h2>${dayLabel(data, day.date, offset)}</h2><span class="hint">${formatDate(day.date)}</span>
        ${raw(rows.length ? '<span class="count">' + rows.length + '</span>' : '')}</header>
      ${raw(rows.length ? '<ul class="rows">' + rows.join('') + '</ul>' : html`<p class="hint">${t('Nothing planned', 'Nichts geplant')}</p>`)}
    </section>`;
  }).join('') + '</div>';
}

function todaySwitch() {
  const option = (mode, label) => html`<button type="button" data-action="today-mode" data-mode="${mode}" aria-pressed="${view.todayMode === mode}">${label}</button>`;
  return html`<div class="segmented today-switch" role="group" aria-label="${t('View', 'Ansicht')}">${raw(option('day', t('Day', 'Tag')))}${raw(option('tomorrow', t('Tomorrow', 'Morgen')))}${raw(option('week', t('Week', 'Woche')))}</div>`;
}

/** For someone new: what the entries on the page are, and how to start with an empty planner. */
function welcomeCard() {
  if (preferences().welcomeSeen || !hasExamples()) return '';
  return html`<section class="card welcome-card" aria-labelledby="welcome-title">
    <h2 id="welcome-title">${t('Welcome to Daymile', 'Willkommen bei Daymile')}</h2>
    <p class="hint">${t('The entries marked “Example” show how tasks, routines and goals look. Remove them when you want to start with your own; tap a title to open an entry, “+ New” adds one.',
      'Die Einträge mit „Beispiel“ zeigen, wie Aufgaben, Routinen und Ziele aussehen. Entferne sie, wenn du mit deinen eigenen loslegen willst. Ein Tipp auf einen Titel öffnet den Eintrag, „+ Neu“ legt einen an.')}</p>
    <div class="button-row"><button type="button" class="button primary" data-action="remove-examples">${t('Remove examples', 'Beispiele entfernen')}</button>
      <button type="button" class="button secondary" data-action="welcome-dismiss">${t('Look around first', 'Erst umschauen')}</button></div>
  </section>`;
}

function todayPage(data) {
  if (view.todayMode === 'week') return todaySwitch() + weekReview(data, view.reviewOffset) + agendaDays(data, [...data.agenda.keys()]);
  if (view.todayMode === 'tomorrow') return todaySwitch() + agendaDays(data, [1]);
  const entries = todayEntries(data);
  const prefs = preferences();
  const rows = (items) => items.map((item) => todayRow(data, item));
  const link = (hash, text) => html`<a class="link" href="#${hash}">${text}</a>`;
  const laterRows = rows(entries.later)
    .concat(prefs.showUpcoming ? entries.upcoming.map((routine) => routineRow(data, routine, true, true)) : []);
  const isDone = (goal) => placed('goal', goal).status === 'done';
  const planGoals = data.goals.filter((goal) => !followsFitness('goal', goal));
  const openGoals = planGoals.filter((goal) => !isDone(goal));
  const goals = prefs.todayGoals ? html`<section class="section">
      <header class="section-head"><h2>${t('Goals', 'Ziele')}</h2>${raw(link('goals', t('All goals', 'Alle Ziele')))}</header>
      ${raw(planGoals.length ? '<div class="goal-grid">' + openGoals.concat(planGoals.filter(isDone))
        .slice(0, prefs.todayGoals).map((goal) => goalCard(data, goal)).join('') + '</div>' :
        '<div class="card">' + emptyState(t('You have no goals yet.', 'Du hast noch keine Ziele.'), 'goal') + '</div>')}
    </section>` : '';
  // The household shows what is to buy by the number on its navigation link instead of a card here.
  const trip = prefs.pageTrips ? tripReminder(data) : '';
  const training = prefs.pageFitness ? (prefs.todayFitnessLink ? fitnessLinkCard(data) : '') + trainingTodayCard(data) : '';
  const events = data.agenda[0].events.map((id) => data.events.find((event) => event.id === id)).filter(Boolean).sort(byEventTime);
  return todaySwitch() + welcomeCard() + trip + todayHero(entries) + training +
    todaySection('event', t('Events', 'Termine'), t('What takes place today', 'Was heute stattfindet'), events.map((event) => eventRow(data, event, data.today))) +
    // Entries finished today stay in "Do today", below the open ones, so they can still be adjusted.
    todaySection('now', t('Do today', 'Heute erledigen'),
      entries.remaining ? t('Overdue and due today', 'Überfällig und heute fällig') : t('All done', 'Alles erledigt'),
      rows(entries.now).concat(prefs.showCompletedToday ? rows(entries.done) : []),
      prefs.showCompletedToday && entries.doneCount ? entries.doneCount + '/' + entries.total : entries.remaining) +
    // From midnight until the planner day changes: what already belongs to the new date.
    todaySection('next', t('New day', 'Neuer Tag'), t('From midnight', 'Ab 0 Uhr') + ' · ' + (entries.nextDate ? formatDate(entries.nextDate) : ''),
      rows(entries.next).concat(prefs.showCompletedToday ? rows(entries.nextDone) : []), entries.next.length) +
    todaySection('soon', t('Due soon', 'Bald fällig'), t('Not today, but soon', 'Nicht heute, aber bald'), rows(entries.soon)) +
    todayDisclosure('later', t('Later', 'Später'), laterRows) +
    goals;
}

function listCard(kind, title, link, items, empty, footer = '') {
  return html`<section class="card list-card">
    <header class="card-head"><div class="card-title"><span class="tile-icon ${kind}">${raw(icon(kind))}</span><h2>${title}</h2></div>${raw(link)}</header>
    ${raw(items.length ? '<ul class="rows">' + items.join('') + '</ul>' : emptyState(empty))}
    ${raw(footer)}
  </section>`;
}

function tasksPage(data) {
  const filter = view.taskFilter;
  const tasks = data.tasks.filter(matchesFilters)
    .filter((task) => filter === 'all' || Boolean(placed('task', task).completedOn) === (filter === 'done'))
    .sort((a, b) => Number(Boolean(placed('task', a).completedOn)) - Number(Boolean(placed('task', b).completedOn)) || (manualOrder('task') ? 0 : byImportance(a, b) ||
      (a.date || '9999').localeCompare(b.date || '9999') || (a.dueTime || '99').localeCompare(b.dueTime || '99')));
  const counts = { open: data.tasks.filter((task) => !task.completedOn).length, done: data.tasks.filter((task) => task.completedOn).length };
  counts.all = data.tasks.length;
  const labels = { open: t('Open', 'Offen'), done: t('Done', 'Erledigt'), all: t('All', 'Alle') };
  const tabs = html`<div class="segmented" role="group" aria-label="${t('Filter tasks', 'Aufgaben filtern')}">${raw(['open', 'done', 'all'].map((name) =>
    html`<button type="button" data-action="filter" data-filter="${name}" aria-pressed="${filter === name}">${labels[name]}<span class="count">${counts[name]}</span></button>`).join(''))}</div>`;
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  const empty = filtered ? t('No tasks match these filters.', 'Keine Aufgaben entsprechen diesen Filtern.') :
    filter === 'done' ? t('Completed tasks appear here.', 'Hier erscheinen erledigte Aufgaben.') : t('No open tasks. Nice work!', 'Keine offenen Aufgaben. Stark!');
  return toolbar(data, 'task', tabs) + html`<section class="card list-card">${raw(tasks.length ?
    '<ul class="rows">' + withReorder('task', tasks, () => tasks.map((task) => taskRow(data, task)).join('')) + '</ul>' : emptyState(empty, filtered ? '' : 'task'))}</section>`;
}

function routinesPage(data) {
  const dueKey = (routine) => routine.schedule.dueOn ?? routine.schedule.next ?? '9999';
  const routines = data.routines.filter((routine) => !followsFitness('routine', routine) && matchesFilters(routine))
    .sort((a, b) => manualOrder('routine') ? 0 : byImportance(a, b) || dueKey(placed('routine', a)).localeCompare(dueKey(placed('routine', b))));
  const daily = routines.filter(({ every, unit, weekdays }) => !weekdays?.length && every === 1 && unit === 'days');
  const other = routines.filter((entry) => !daily.includes(entry));
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  const group = (entries, title, message) => listCard('routine', title, '',
    withReorder('routine', entries, () => entries.map((entry) => routineRow(data, entry, !entry.schedule.current))),
    filtered ? t('No routines match these filters.', 'Keine Routinen entsprechen diesen Filtern.') : message);
  return toolbar(data, 'routine') + html`<div class="columns">
    ${raw(group(daily, t('Daily', 'Täglich'), t('No daily routines yet.', 'Noch keine täglichen Routinen.')))}
    ${raw(group(other, t('Weekly & custom', 'Wöchentlich & individuell'), t('No other routines yet.', 'Noch keine weiteren Routinen.')))}
  </div>`;
}

function goalsPage(data) {
  const goals = data.goals.filter((goal) => !followsFitness('goal', goal) && matchesFilters(goal))
    .sort((a, b) => manualOrder('goal') ? 0 : byImportance(a, b) || (a.date || '9999').localeCompare(b.date || '9999'));
  const filtered = view.search || view.categoryFilter || view.importantOnly;
  return toolbar(data, 'goal') + (goals.length ?
    '<div class="goal-grid">' + withReorder('goal', goals, () => goals.map((goal) => goalCard(data, goal)).join('')) + '</div>' :
    '<div class="card">' + emptyState(filtered ? t('No goals match these filters.', 'Keine Ziele entsprechen diesen Filtern.') :
      t('You have no goals yet.', 'Du hast noch keine Ziele.'), filtered ? '' : 'goal') + '</div>');
}

/** How many events take place in the next 7 days (today included), as in "Next 7 days" of the events page. */
export const eventsSoon = (data) => data.events.filter((event) => event.next && event.next.start <= addDays(data.today, 6)).length;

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
  const empty = filtered ? t('No events match these filters.', 'Keine Termine entsprechen diesen Filtern.') : t('Nothing planned in the next 7 days.', 'In den nächsten 7 Tagen steht nichts an.');
  return toolbar(data, 'event') + html`<div class="columns">
    ${raw(listCard('event', t('Next 7 days', 'Nächste 7 Tage'), '', rows(soon), empty))}
    ${raw(listCard('event', t('Later', 'Später'), '', rows(later), filtered ? t('No events match these filters.', 'Keine Termine entsprechen diesen Filtern.') : t('No later events yet.', 'Noch keine späteren Termine.')))}
  </div>` + (past.length ? todayDisclosure('past-events', t('Past', 'Vergangen'), rows(past)) : '');
}

/** The trip planner runs as its own page in a frame; it shares this browser's storage. */
function tripsPage() {
  return html`<iframe class="trips-frame" src="./trips/index.html" title="${t('Trip planner', 'Reiseplaner')}"></iframe>`;
}

/** Switch between the lists of the Plan area (only the areas that are switched on in the settings). */
function planSwitch(active) {
  const buttons = visiblePages().filter((key) => PLAN_PAGES.includes(key))
    .map((key) => html`<button type="button" data-action="plan-page" data-page="${key}" aria-pressed="${key === active}">${pageInfo(key).title}</button>`).join('');
  // In a bar that stays at the top while scrolling, like the switch of the household.
  return html`<div class="area-bar"><div class="segmented plan-switch" role="group" aria-label="${t('Plan', 'Planen')}">${raw(buttons)}</div></div>`;
}

const pages = { today: todayPage, tasks: tasksPage, routines: routinesPage, goals: goalsPage, events: eventsPage, fitness: fitnessPage, shopping: () => householdPage('shopping'), stock: () => householdPage('stock'), trips: tripsPage };
export const renderPage = (key, data) => (PLAN_PAGES.includes(key) ? planSwitch(key) : '') + pages[key](data);

/** `{ done, total }` for the page header progress. */
export function pageProgress(key, data) {
  if (key === 'trips') return view.tripProgress;
  if (key === 'stock') return stockProgress();
  if (key === 'household' || HOUSEHOLD_PAGES.includes(key)) return shoppingProgress();
  // Events are not done; they have no progress.
  if (key === 'events') return { done: 0, total: 0 };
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
