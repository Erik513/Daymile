/** The page Today: what is due now, the week ahead and the welcome card. */
import { pastPage } from './past-page.mjs';
import { followsFitness } from '../../../../model/fitness/fitness.mjs';
import { byImportance, groupToday } from '../../../../model/planner/today.mjs';
import { flag, formatDate, html, intervalLabel, raw, weekdayOf } from '../core/format.mjs';
import { placed } from '../core/hold.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { household } from '../household/household-store.mjs';
import { trainingTodayCard } from '../fitness/fitness.mjs';
import { view } from '../shell/areas.mjs';
import { categoryBadge, newButton, nothingYet, statusBadge } from './entry-parts.mjs';
import { byEventTime, editButton, eventRow, importantFlag, routineRow, routineTime, taskRow } from './entry-rows.mjs';
import { hasExamples } from './examples.mjs';
import { goalCard } from './goal-card.mjs';
import { weekReview } from './history.mjs';
import { noteBadges, noteReminders } from '../notes/notes.mjs';
import { tripReminder } from '../trips/trip-reminder.mjs';
import { areaBar, segmented } from '../ui/blocks.mjs';

/* ----- Pages ----- */

/** The groups of the page (see model/planner/today.mjs); a just-changed entry keeps its place for a while (core/hold.mjs). */
export const todayEntries = (data) => groupToday(data, placed,
  { keepPlace: preferences().showCompletedToday && !preferences().sinkCompleted });

const todayRow = (data, { kind, entry }) => kind === 'task' ? taskRow(data, entry, true) : routineRow(data, entry, false, true);

/** One slim line: how much is left, how far the day is, and "+ New". */
function todayHero(entries) {
  const { remaining, doneCount } = entries;
  const state = remaining ? 'todo' : doneCount ? 'done' : 'empty';
  const headline = {
    todo: remaining === 1 ? t('1 thing left for today', 'Noch 1 Sache für heute') :
      t(remaining + ' things left for today', 'Noch ' + remaining + ' Dinge für heute'),
    done: t('Everything for today is done!', 'Alles für heute erledigt!'),
    empty: t('Nothing is due today', 'Heute steht nichts an')
  }[state];
  const facts = [entries.overdue ? html`<span class="fact" data-tone="overdue">${entries.overdue + ' ' + t('overdue', 'überfällig')}</span>` : '',
    doneCount ? html`<span class="fact" data-tone="done">${doneCount + ' ' + t('done', 'erledigt')}</span>` : ''].join('');
  const progress = entries.total ? html`<progress value="${doneCount}" max="${entries.total}" aria-label="${t('Progress today', 'Fortschritt heute')}"></progress>` : '';
  return html`<section class="today-hero" data-state="${state}">
    <div class="hero-copy">
      <div class="hero-line"><h2>${headline}</h2>${raw(facts)}</div>
      ${raw(progress)}
    </div>
    ${raw(newButton('button secondary small'))}
  </section>`;
}

/** One line that says how many things wait on the shopping list; only when switched on. */
function householdHint() {
  const open = household.data?.counts.open;
  if (!open) return '';
  return html`<a class="card today-hint" href="#shopping">${raw(icon('cart'))}<span>${open === 1 ? t('1 thing on the shopping list', '1 Sache auf der Einkaufsliste') : t(open + ' things on the shopping list', open + ' Sachen auf der Einkaufsliste')}</span>${raw(icon('chevron'))}</a>`;
}

function todaySection(tone, title, hint, rows, count = rows.length) {
  if (!rows.length) return '';
  return html`<section class="card today-section" data-tone="${tone}">
    <header class="section-title"><span class="tone-dot"></span><h2>${title}</h2><span class="count">${count}</span><span class="hint">${hint}</span></header>
    <ul class="rows">${raw(rows.join(''))}</ul>
  </section>`;
}

/** A folded card; without rows it is left out, unless `empty` says what to show then. */
export function todayDisclosure(tone, title, rows, empty = '') {
  if (!rows.length && !empty) return '';
  return html`<details class="card today-section disclosure-card" data-tone="${tone}" data-section="${tone}"${flag('open', view.openSections.has(tone))}>
    <summary class="section-title"><span class="tone-dot"></span><h2>${title}</h2><span class="count">${rows.length}</span></summary>
    ${raw(rows.length ? '<ul class="rows">' + rows.join('') + '</ul>' : html`<p class="hint disclosure-empty">${empty}</p>`)}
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
  const meta = [intervalLabel(routine), routineTime(routine)].filter(Boolean).join(' · ');
  return html`<li class="row agenda-row">
    <span class="check placeholder">${raw(icon('routine'))}</span>
    <div class="row-body"><span class="entry-title">${routine.title}</span>
      <div class="row-meta">${raw(importantFlag(routine))}<span class="row-text">${meta}</span>${raw(categoryBadge(data, routine))}${raw(noteBadges(data, 'routine', routine.id))}</div></div>
    ${raw(editButton(routine, 'routine'))}
  </li>`;
}

function goalDeadlineRow(data, entry) {
  const goal = displayEntry(entry);
  return html`<li class="row agenda-row">
    <span class="check placeholder">${raw(icon('goal'))}</span>
    <div class="row-body"><span class="entry-title">${goal.title}</span>
      <div class="row-meta">${raw(statusBadge(goal.status))}<span class="row-text">${t('Target date', 'Zieldatum') + (goal.dueTime ? ' · ' + routineTime({ dueTime: goal.dueTime }) : '')}</span></div></div>
    ${raw(editButton(goal, 'goal'))}
  </li>`;
}

const timeOf = (entry) => entry.startTime || entry.dueTime || '99:99';

/** The cards of the agenda days `offsets` (0 = today): what is due, by tasks, routines and goal dates. */
function agendaDays(data, offsets) {
  const byId = (list) => new Map(data[list].map((entry) => [entry.id, entry]));
  const tasks = byId('tasks');
  const routines = byId('routines');
  const goals = byId('goals');
  const events = byId('events');
  return '<div class="week">' + offsets.map((offset) => {
    const day = data.agenda[offset];
    // Today holds exactly what the day view holds, overdue entries and order included; later days sort the same way.
    const now = offset === 0 && todayEntries(data);
    const later = () => day.tasks.map((id) => ({ kind: 'task', entry: tasks.get(id) }))
      .concat(day.routines.map((id) => ({ kind: 'routine', entry: routines.get(id) })).filter(({ entry }) => !followsFitness('routine', entry)))
      .sort((a, b) => byImportance(a.entry, b.entry) || timeOf(a.entry).localeCompare(timeOf(b.entry)) || a.entry.title.localeCompare(b.entry.title))
      .map(({ kind, entry }) => kind === 'task' ? taskRow(data, entry, true) : upcomingRoutineRow(data, entry));
    const rows = [
      ...day.events.map((id) => events.get(id)).filter(Boolean).sort(byEventTime).map((event) => eventRow(data, event, day.date, true)),
      ...(now ? now.now.concat(preferences().showCompletedToday ? now.done : []).map((item) => todayRow(data, item)) : later()),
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
  // The days that are over are not one of the views but a pencil beside them; a second tap leads back.
  const past = view.todayMode === 'past';
  const pencil = html`<button type="button" class="icon-button filter-button catch-up" data-action="today-mode" data-mode="${past ? 'day' : 'past'}" aria-pressed="${past}" aria-label="${t('Catch up', 'Nachtragen')}" title="${t('Catch up', 'Nachtragen')}">${raw(icon('edit'))}</button>`;
  return areaBar(pencil + segmented({ label: t('View', 'Ansicht'), action: 'today-mode', key: 'mode', active: view.todayMode, className: 'plan-switch today-switch',
    options: [['day', t('Today', 'Heute')], ['tomorrow', t('Tomorrow', 'Morgen')], ['week', t('Week', 'Woche')]] }), 'today-bar');
}

/** For someone new: what the entries on the page are, and how to start with an empty planner. */
function welcomeCard() {
  if (preferences().welcomeSeen || !hasExamples()) return '';
  return html`<section class="card welcome-card" aria-labelledby="welcome-title">
    <h2 id="welcome-title">${t('Welcome to Daymile', 'Willkommen bei Daymile')}</h2>
    <p class="hint">${t('Entries marked “Example” only show how it works.', 'Einträge mit „Beispiel“ zeigen nur, wie es geht.')}</p>
    <div class="button-row"><button type="button" class="button primary" data-action="remove-examples">${t('Remove examples', 'Beispiele entfernen')}</button>
      <button type="button" class="button secondary" data-action="welcome-dismiss">${t('Look around first', 'Erst umschauen')}</button></div>
  </section>`;
}

/** Wide enough for two columns: what is to do on the left, the rest beside it. */
export const wideScreen = matchMedia('(min-width: 75rem)');
const ASIDE_BLOCKS = ['trip', 'notes', 'training', 'household', 'goals'];

export function todayPage(data) {
  if (view.todayMode === 'past') return todaySwitch() + pastPage(data, view.pastBack);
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
  const goals = () => prefs.todayGoals ? html`<section class="section">
      <header class="section-head"><h2>${t('Goals', 'Ziele')}</h2>${raw(link('goals', t('All goals', 'Alle Ziele')))}</header>
      ${raw(planGoals.length ? '<div class="goal-grid">' + openGoals.concat(planGoals.filter(isDone))
        .slice(0, prefs.todayGoals).map((goal) => goalCard(data, goal)).join('') + '</div>' :
        '<div class="card">' + nothingYet(t('You have no goals yet.', 'Du hast noch keine Ziele.'), 'goal') + '</div>')}
    </section>` : '';
  const events = () => data.agenda[0].events.map((id) => data.events.find((event) => event.id === id)).filter(Boolean).sort(byEventTime);
  // Each block of the page; which show and in which order is set in the settings.
  const blocks = {
    summary: () => prefs.todaySummary ? todayHero(entries) : '',
    events: () => prefs.todayEvents ? todaySection('event', t('Events', 'Termine'), t('What takes place today', 'Was heute stattfindet'), events().map((event) => eventRow(data, event, data.today))) : '',
    // Entries finished today stay in "Do today", below the open ones, so they can still be adjusted.
    tasks: () => todaySection('now', t('Do today', 'Heute erledigen'),
      entries.remaining ? t('Overdue and due today', 'Überfällig und heute fällig') : t('All done', 'Alles erledigt'),
      rows(entries.now).concat(prefs.showCompletedToday ? rows(entries.done) : []),
      prefs.showCompletedToday && entries.doneCount ? entries.doneCount + '/' + entries.total : entries.remaining) +
      // From midnight until the planner day changes: what already belongs to the new date.
      todaySection('next', t('New day', 'Neuer Tag'), t('From midnight', 'Ab 0 Uhr') + ' · ' + (entries.nextDate ? formatDate(entries.nextDate) : ''),
        rows(entries.next).concat(prefs.showCompletedToday ? rows(entries.nextDone) : []), entries.nextOpen) +
      // Without the summary line "+ New" stays reachable here.
      (prefs.todaySummary ? '' : html`<div class="today-new">${raw(newButton('button secondary small'))}</div>`),
    soon: () => prefs.todaySoon ? todaySection('soon', t('Due soon', 'Bald fällig'), t('Not today, but soon', 'Nicht heute, aber bald'), rows(entries.soon)) +
      todayDisclosure('later', t('Later', 'Später'), laterRows) : '',
    trip: () => prefs.todayTrip && prefs.pageTrips ? tripReminder(data) : '',
    notes: () => prefs.todayNotes && prefs.pageNotes ? noteReminders(data) : '',
    // Weight and steps are entered in Fitness only; a missing one shows as the number on Fitness in the navigation.
    training: () => prefs.todayTraining && prefs.pageFitness ? trainingTodayCard(data) : '',
    household: () => prefs.todayHousehold && prefs.pageHousehold ? householdHint() : '',
    goals
  };
  const parts = prefs.todayOrder.map((key) => [ASIDE_BLOCKS.includes(key), blocks[key]()]);
  const column = (aside) => parts.filter(([side]) => side === aside).map(([, part]) => part).join('');
  const [main, aside] = [column(false), column(true)];
  // Each column keeps the chosen order of its blocks.
  return todaySwitch() + welcomeCard() + (wideScreen.matches && main && aside ?
    '<div class="today-columns"><div>' + main + '</div><div>' + aside + '</div></div>' : parts.map(([, part]) => part).join(''));
}
