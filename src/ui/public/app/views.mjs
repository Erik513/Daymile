/** Page rendering. Every function returns an HTML string built from the current snapshot. */
import { displayEntry, t } from './i18n.mjs';
import { escapeHtml, formatAmount, formatDate, formatDecimal, formatPercent, html, intervalLabel, raw } from './format.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';

export const PAGES = ['today', 'tasks', 'routines', 'goals'];
export const KIND_LIST = { task: 'tasks', routine: 'routines', goal: 'goals' };

export function pageInfo(key) {
  return {
    today: { icon: 'today', title: t('Today', 'Heute'),
      description: t('Everything due on this planner day.', 'Alles, was an diesem Planertag ansteht.') },
    tasks: { icon: 'task', title: t('Tasks', 'Aufgaben'),
      description: t('One-time to-dos and their deadlines.', 'Einmalige To-dos und ihre Fälligkeiten.') },
    routines: { icon: 'routine', title: t('Routines', 'Routinen'),
      description: t('Habits and chores that repeat on your schedule.', 'Gewohnheiten und Aufgaben im eigenen Rhythmus.') },
    goals: { icon: 'goal', title: t('Goals', 'Ziele'),
      description: t('Long-term targets and your progress toward them.', 'Langfristige Ziele und dein Fortschritt.') }
  }[key];
}

/** UI-only view state (not persisted). */
export const view = {
  taskFilter: 'open',
  categoryFilter: '',
  search: '',
  expanded: undefined
};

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

export function categoryBadge(data, id) {
  const category = id && data.categories.find((entry) => entry.id === id);
  if (!category) return '';
  return html`<span class="badge category" data-color="${category.color ?? 'slate'}"><span class="dot"></span>${category.name}</span>`;
}

export function sortedCategories(data) {
  const compare = new Intl.Collator(preferences().language).compare;
  return [...data.categories].sort((a, b) => compare(a.name, b.name));
}

export const addLabel = (kind) => ({
  task: t('New task', 'Neue Aufgabe'), routine: t('New routine', 'Neue Routine'), goal: t('New goal', 'Neues Ziel')
})[kind];

const addRow = (kind) => html`<button type="button" class="add-row" data-action="new" data-kind="${kind}">${raw(icon('plus'))}${addLabel(kind)}</button>`;

function emptyState(message, kind) {
  return html`<div class="empty">${raw(icon('empty'))}<p>${message}</p>${kind ? raw(addRow(kind)) : ''}</div>`;
}

/* ----- Filtering ----- */

function matchesFilters(entry) {
  const { categoryFilter, search } = view;
  if (categoryFilter === 'uncategorized' && entry.categoryId) return false;
  if (categoryFilter && categoryFilter !== 'uncategorized' && entry.categoryId !== categoryFilter) return false;
  if (!search) return true;
  const shown = displayEntry(entry);
  return (shown.title + ' ' + (shown.notes ?? '')).toLocaleLowerCase().includes(search.toLocaleLowerCase());
}

function toolbar(data, kind, extra = '') {
  const categories = data.categories.length ? html`
    <label class="select-field compact">${raw(icon('filter'))}<span class="sr-only">${t('Category', 'Kategorie')}</span>
      <select id="category-filter">
        <option value="">${t('All categories', 'Alle Kategorien')}</option>
        <option value="uncategorized"${raw(view.categoryFilter === 'uncategorized' ? ' selected' : '')}>${t('Uncategorized', 'Ohne Kategorie')}</option>
        ${raw(sortedCategories(data).map((category) => html`<option value="${category.id}"${raw(category.id === view.categoryFilter ? ' selected' : '')}>${category.name}</option>`).join(''))}
      </select></label>` : '';
  return html`<div class="toolbar">
    ${raw(extra)}
    <label class="search-field"><span class="sr-only">${t('Search', 'Suchen')}</span>
      <input id="search" type="search" placeholder="${t('Search …', 'Suchen …')}" value="${view.search}" autocomplete="off"></label>
    ${raw(categories)}
    <button type="button" class="button primary" data-action="new" data-kind="${kind}">${raw(icon('plus'))}<span>${addLabel(kind)}</span></button>
  </div>`;
}

/* ----- Entry rows ----- */

function entryTitle(entry, kind, expandable) {
  if (!expandable) return html`<span class="entry-title">${entry.title}</span>`;
  return html`<button type="button" class="entry-title expandable"${actionAttributes('expand', kind, entry.id)}${expandedAttributes(kind, entry.id)}><span>${entry.title}</span>${raw(icon('chevron'))}</button>`;
}

function editButton(entry, kind) {
  return html`<button type="button" class="icon-button"${actionAttributes('menu', kind, entry.id)} aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + entry.title}" title="${t('Postpone, pause, edit …', 'Verschieben, pausieren, bearbeiten …')}">${raw(icon('more'))}</button>`;
}

const recordedAmount = (entry) => entry.schedule?.amount ?? entry.measurement.amount;
const measuredTarget = (entry) => entry.schedule?.target ?? entry.measurement.target;
const measurementSummary = (entry) =>
  formatAmount(recordedAmount(entry)) + ' / ' + formatAmount(measuredTarget(entry), entry.measurement.unit);

function measuredProgress(entry, kind) {
  const { id, measurement: { step, unit } } = entry;
  const amount = recordedAmount(entry);
  const target = measuredTarget(entry);
  const portion = formatAmount(step, unit);
  const quick = (direction, label, text) => html`<button type="button" class="button secondary small"${actionAttributes('adjust', kind, id)} data-direction="${direction}" aria-label="${label}"${raw(direction < 0 && amount === 0 ? ' disabled' : '')}>${text}</button>`;
  return html`
    <div class="progress-head"><strong>${measurementSummary(entry)}</strong><span>${formatPercent(Math.min(1, amount / target))}</span></div>
    <progress value="${Math.min(amount, target)}" max="${target}" aria-label="${t('Progress', 'Fortschritt')}"></progress>
    <div class="progress-actions">
      ${raw(quick(-1, t('Subtract ', 'Abziehen ') + portion, '−' + portion))}
      ${raw(quick(1, t('Add ', 'Hinzufügen ') + portion, '+' + portion))}
      <form class="amount-form" data-progress-form="${kind}" data-id="${id}">
        <label class="sr-only" for="progress-${id}">${t('Amount', 'Menge')}</label>
        <input id="progress-${id}" name="amount" type="number" min="0.001" max="100000" step="0.001" inputmode="decimal" placeholder="${t('Amount', 'Menge') + (unit ? ' (' + unit + ')' : '')}" required>
        <button type="submit" class="button secondary small" value="1">${t('Add', 'Hinzufügen')}</button>
        <button type="submit" class="button ghost small" value="-1">${t('Subtract', 'Abziehen')}</button>
      </form>
    </div>`;
}

function goalProgressForm(goal) {
  return html`<form class="amount-form" data-progress-form="goal" data-id="${goal.id}">
    <label for="progress-${goal.id}">${t('Current value', 'Aktueller Stand')}</label>
    <input id="progress-${goal.id}" name="amount" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="${String(goal.progress).replace('.', t('.', ','))}" required>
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
  return html`<ol class="milestone-list">${raw(entry.milestones.map((milestone, index) => {
    const duration = milestone.days > 1 ? ' · ' + milestoneDuration(milestone.days, routine) : '';
    const state = milestone.reachedOn ? statusBadge('done') :
      index === active?.index ? html`<span class="badge" data-status="open">${t('Current', 'Aktuell')}</span>` : '';
    return html`<li><span>${formatDecimal(milestone.target) + milestoneUnit(entry) + duration}</span>${raw(state)}</li>`;
  }).join(''))}</ol>`;
}

function entryDetails(entry, kind) {
  if (!isExpanded(kind, entry.id)) return '';
  const body = kind === 'goal' ? goalProgressForm(entry) : measuredProgress(entry, kind);
  const notes = entry.notes ? html`<p class="entry-notes">${entry.notes}</p>` : '';
  return html`<div class="entry-details" id="details-${entry.id}">${raw(body)}${raw(milestoneList(entry, kind === 'routine'))}${raw(notes)}</div>`;
}

function listRow(data, entry, kind, { meta, done, checkable = true, extra = '' }) {
  const measured = checkable && Boolean(entry.measurement);
  const check = checkable ? html`<button type="button" class="check${raw(done ? ' is-done' : '')}"${actionAttributes(measured ? 'expand' : 'toggle', kind, entry.id)} data-control="check" aria-label="${(measured ? t('Progress for ', 'Fortschritt für ') : '') + entry.title}"${raw(measured ? expandedAttributes(kind, entry.id) : ' aria-pressed="' + done + '"')}><span class="check-box">${raw(done ? icon('check') : measured ? icon('plus') : '')}</span></button>` :
    html`<span class="check placeholder">${raw(icon('calendar'))}</span>`;
  return html`<li class="row${raw(done ? ' is-done' : '')}" data-status="${entry.status}">
    ${raw(check)}
    <div class="row-body">
      ${raw(entryTitle(entry, kind, measured))}
      <div class="row-meta">${raw(statusBadge(entry.status))}<span class="row-text">${meta}</span>${raw(categoryBadge(data, entry.categoryId))}</div>
      ${raw(extra)}
    </div>
    ${raw(editButton(entry, kind))}
    ${raw(measured ? entryDetails(entry, kind) : '')}
  </li>`;
}

function taskDate(data, task) {
  if (!task.date) return t('No due date', 'Ohne Termin');
  const date = task.date === data.today ? t('Today', 'Heute') : formatDate(task.date);
  return date + (task.dueTime ? t(' at ', ' um ') + task.dueTime : '');
}

function taskRow(data, entry) {
  const task = displayEntry(entry);
  const details = task.measurement ? measurementSummary(task) : task.notes;
  return listRow(data, task, 'task', { meta: taskDate(data, task) + (details ? ' · ' + details : ''), done: Boolean(task.completedOn) });
}

function routineRow(data, entry, upcoming = false) {
  const routine = displayEntry(entry);
  const { schedule } = routine;
  const { today } = data;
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
  const amount = routine.measurement && !upcoming && schedule.current ? ' · ' + measurementSummary(routine) : '';
  return listRow(data, routine, 'routine', {
    meta: intervalLabel(routine) + ' · ' + date + amount + end,
    done: !upcoming && schedule.done,
    checkable: !upcoming && !schedule.ended && !schedule.paused && !schedule.skipped,
    extra: !upcoming && schedule.current ? milestoneSummary(routine, true) : ''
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

function goalCard(data, entry) {
  const goal = displayEntry(entry);
  const unit = goal.unit ? ' ' + goal.unit : '';
  const meter = goalMeter(goal);
  const values = goal.direction === 'decrease' ?
    formatDecimal(goal.progress) + unit + t(' · target ', ' · Ziel ') + formatDecimal(goal.target) + unit :
    formatDecimal(goal.progress) + ' / ' + formatDecimal(goal.target) + unit;
  const step = formatDecimal(goal.step ?? 1);
  const stepButton = (direction, label, disabled) => html`<button type="button" class="button secondary small"${actionAttributes('adjust', 'goal', goal.id)} data-direction="${direction}" aria-label="${label}"${raw(disabled ? ' disabled' : '')}>${(direction < 0 ? '−' : '+') + step}</button>`;
  const due = goal.date ? html`<span class="row-text">${t('By ', 'Bis ') + formatDate(goal.date) + (goal.dueTime ? t(' at ', ' um ') + goal.dueTime : '')}</span>` : '';
  return html`<article class="card goal-card${raw(goal.status === 'done' ? ' is-done' : '')}">
    <header class="goal-head">
      <span class="tile-icon goal">${raw(icon('goal'))}</span>
      <div class="goal-title">${raw(entryTitle(goal, 'goal', true))}<div class="row-meta">${raw(statusBadge(goal.status))}${raw(due)}${raw(categoryBadge(data, goal.categoryId))}</div></div>
      ${raw(editButton(goal, 'goal'))}
    </header>
    <div class="goal-value"><strong>${values}</strong><span>${formatPercent(meter.value / meter.max)}</span></div>
    <progress value="${meter.value}" max="${meter.max}" aria-label="${t('Progress for ', 'Fortschritt für ') + goal.title}"></progress>
    ${raw(milestoneSummary(goal))}
    <div class="goal-actions">
      ${raw(stepButton(-1, t('Decrease by ', 'Senken um ') + step, goal.progress === 0))}
      ${raw(stepButton(1, t('Increase by ', 'Erhöhen um ') + step, goal.progress >= 100000))}
    </div>
    ${raw(entryDetails(goal, 'goal'))}
  </article>`;
}

/* ----- Pages ----- */

export function todayEntries(data) {
  const prefs = preferences();
  const tasks = data.tasks.filter(({ date }) => date === data.today);
  const routines = data.routines.filter(({ schedule }) => schedule.dueOn === data.today);
  const counted = routines.filter(({ schedule }) => !schedule.skipped);
  const done = tasks.filter((task) => task.completedOn).length + counted.filter(({ schedule }) => schedule.done).length;
  const total = tasks.length + counted.length;
  const overdue = data.tasks.filter((task) => task.status === 'overdue' && task.date !== data.today);
  const upcoming = data.routines.filter(({ schedule }) => schedule.dueOn !== data.today && schedule.next &&
    (!schedule.current || (schedule.done && schedule.completedOn < data.today)))
    .sort((a, b) => a.schedule.next.localeCompare(b.schedule.next));
  const byDone = (isDone) => (a, b) => Number(isDone(a)) - Number(isDone(b));
  const visible = (isDone) => (entry) => prefs.showCompletedToday || !isDone(entry);
  const taskDone = (task) => Boolean(task.completedOn);
  const routineDone = (routine) => routine.schedule.done;
  return {
    done, total, overdue, upcoming,
    tasks: tasks.filter(visible(taskDone)).sort(byDone(taskDone)),
    routines: routines.filter(visible(routineDone)).sort(byDone(routineDone))
  };
}

function statTile(label, value, tone, iconName) {
  return html`<div class="stat" data-tone="${tone}"><span class="stat-icon">${raw(icon(iconName))}</span><div><span class="stat-value">${value}</span><span class="stat-label">${label}</span></div></div>`;
}

function listCard(kind, title, link, items, empty, footer = '') {
  return html`<section class="card list-card">
    <header class="card-head"><div class="card-title"><span class="tile-icon ${kind}">${raw(icon(kind))}</span><h2>${title}</h2></div>${raw(link)}</header>
    ${raw(items.length ? '<ul class="rows">' + items.join('') + '</ul>' : emptyState(empty))}
    ${raw(footer)}
  </section>`;
}

function todayPage(data) {
  const entries = todayEntries(data);
  const prefs = preferences();
  const openGoals = data.goals.filter((goal) => goal.status !== 'done');
  const stats = html`<div class="stats">
    ${raw(statTile(t('Due today', 'Heute fällig'), entries.total, 'accent', 'today'))}
    ${raw(statTile(t('Completed', 'Erledigt'), entries.done, 'done', 'check'))}
    ${raw(statTile(t('Overdue tasks', 'Überfällige Aufgaben'), entries.overdue.length, entries.overdue.length ? 'overdue' : 'neutral', 'clock'))}
    ${raw(statTile(t('Active goals', 'Aktive Ziele'), openGoals.length, 'goal', 'goal'))}
  </div>`;
  const link = (hash, text) => html`<a class="link" href="#${hash}">${text}</a>`;
  const overdue = entries.overdue.length ? listCard('task', t('Overdue', 'Überfällig'), link('tasks', t('All tasks', 'Alle Aufgaben')),
    entries.overdue.map((task) => taskRow(data, task)), '') : '';
  const upcoming = prefs.showUpcoming && entries.upcoming.length ?
    html`<div class="upcoming"><span class="eyebrow">${t('Up next', 'Als Nächstes')}</span><ul class="rows">${raw(routineRow(data, entries.upcoming[0], true))}</ul></div>` : '';
  const goals = prefs.todayGoals ? html`<section class="section">
      <header class="section-head"><h2>${t('Goals', 'Ziele')}</h2>${raw(link('goals', t('All goals', 'Alle Ziele')))}</header>
      ${raw(data.goals.length ? '<div class="goal-grid">' + openGoals.concat(data.goals.filter((goal) => goal.status === 'done'))
        .slice(0, prefs.todayGoals).map((goal) => goalCard(data, goal)).join('') + '</div>' :
        '<div class="card">' + emptyState(t('You have no goals yet.', 'Du hast noch keine Ziele.'), 'goal') + '</div>')}
    </section>` : '';
  return stats + html`<div class="columns">
    ${raw(listCard('task', t('Tasks', 'Aufgaben'), link('tasks', t('All tasks', 'Alle Aufgaben')),
      entries.tasks.map((task) => taskRow(data, task)), t('No tasks due today.', 'Heute sind keine Aufgaben fällig.'), addRow('task')))}
    ${raw(listCard('routine', t('Routines', 'Routinen'), link('routines', t('All routines', 'Alle Routinen')),
      entries.routines.map((routine) => routineRow(data, routine)), t('No routines due today.', 'Heute sind keine Routinen fällig.'), upcoming + addRow('routine')))}
  </div>` + overdue + goals;
}

function tasksPage(data) {
  const filter = view.taskFilter;
  const tasks = data.tasks.filter(matchesFilters)
    .filter((task) => filter === 'all' || Boolean(task.completedOn) === (filter === 'done'))
    .sort((a, b) => Number(Boolean(a.completedOn)) - Number(Boolean(b.completedOn)) ||
      (a.date || '9999').localeCompare(b.date || '9999') || (a.dueTime || '99').localeCompare(b.dueTime || '99'));
  const counts = { open: data.tasks.filter((task) => !task.completedOn).length, done: data.tasks.filter((task) => task.completedOn).length };
  counts.all = data.tasks.length;
  const labels = { open: t('Open', 'Offen'), done: t('Done', 'Erledigt'), all: t('All', 'Alle') };
  const tabs = html`<div class="segmented" role="group" aria-label="${t('Filter tasks', 'Aufgaben filtern')}">${raw(['open', 'done', 'all'].map((name) =>
    html`<button type="button" data-action="filter" data-filter="${name}" aria-pressed="${filter === name}">${labels[name]}<span class="count">${counts[name]}</span></button>`).join(''))}</div>`;
  const filtered = view.search || view.categoryFilter;
  const empty = filtered ? t('No tasks match these filters.', 'Keine Aufgaben entsprechen diesen Filtern.') :
    filter === 'done' ? t('Completed tasks appear here.', 'Hier erscheinen erledigte Aufgaben.') : t('No open tasks. Nice work!', 'Keine offenen Aufgaben. Stark!');
  return toolbar(data, 'task', tabs) + html`<section class="card list-card">${raw(tasks.length ?
    '<ul class="rows">' + tasks.map((task) => taskRow(data, task)).join('') + '</ul>' : emptyState(empty, filtered ? '' : 'task'))}</section>`;
}

function routinesPage(data) {
  const routines = data.routines.filter(matchesFilters);
  const daily = routines.filter(({ every, unit, weekdays }) => !weekdays?.length && every === 1 && unit === 'days');
  const other = routines.filter((entry) => !daily.includes(entry));
  const filtered = view.search || view.categoryFilter;
  const group = (entries, title, message) => listCard('routine', title, '',
    entries.map((entry) => routineRow(data, entry, !entry.schedule.current)),
    filtered ? t('No routines match these filters.', 'Keine Routinen entsprechen diesen Filtern.') : message);
  return toolbar(data, 'routine') + html`<div class="columns">
    ${raw(group(daily, t('Daily', 'Täglich'), t('No daily routines yet.', 'Noch keine täglichen Routinen.')))}
    ${raw(group(other, t('Weekly & custom', 'Wöchentlich & individuell'), t('No other routines yet.', 'Noch keine weiteren Routinen.')))}
  </div>`;
}

function goalsPage(data) {
  const goals = data.goals.filter(matchesFilters);
  const filtered = view.search || view.categoryFilter;
  return toolbar(data, 'goal') + (goals.length ?
    '<div class="goal-grid">' + goals.map((goal) => goalCard(data, goal)).join('') + '</div>' :
    '<div class="card">' + emptyState(filtered ? t('No goals match these filters.', 'Keine Ziele entsprechen diesen Filtern.') :
      t('You have no goals yet.', 'Du hast noch keine Ziele.'), filtered ? '' : 'goal') + '</div>');
}

export const renderPage = (key, data) => ({ today: todayPage, tasks: tasksPage, routines: routinesPage, goals: goalsPage })[key](data);

/** `{ done, total }` for the page header progress. */
export function pageProgress(key, data) {
  if (key === 'today') return todayEntries(data);
  const entries = data[key].filter((entry) => key !== 'routines' || (entry.schedule.current && !entry.schedule.skipped));
  return { total: entries.length, done: entries.filter((entry) => entry.status === 'done').length };
}
