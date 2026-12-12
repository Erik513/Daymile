/** The page Today: what is due now, the week ahead and the welcome card. */
import { followsFitness } from '../../../../model/fitness/fitness.mjs';
import { flag, formatDate, html, intervalLabel, raw, weekdayOf } from '../core/format.mjs';
import { placed } from '../core/hold.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { trainingTodayCard } from '../fitness/fitness.mjs';
import { view } from '../shell/areas.mjs';
import { categoryBadge, newButton, nothingYet, statusBadge, todayOf } from './entry-parts.mjs';
import { byEventTime, byImportance, editButton, eventRow, importantFlag, routineRow, taskRow } from './entry-rows.mjs';
import { hasExamples } from './examples.mjs';
import { goalCard } from './goal-card.mjs';
import { weekReview } from './history.mjs';
import { noteBadges, noteReminders } from '../notes/notes.mjs';
import { tripReminder } from '../trips/trip-reminder.mjs';
import { areaBar, segmented } from '../ui/blocks.mjs';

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

export function todayDisclosure(tone, title, rows) {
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
      <div class="row-meta">${raw(importantFlag(routine))}<span class="row-text">${meta}</span>${raw(categoryBadge(data, routine))}${raw(noteBadges(data, 'routine', routine.id))}</div></div>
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
  return areaBar(segmented({ label: t('View', 'Ansicht'), action: 'today-mode', key: 'mode', active: view.todayMode, className: 'plan-switch today-switch',
    options: [['day', t('Day', 'Tag')], ['tomorrow', t('Tomorrow', 'Morgen')], ['week', t('Week', 'Woche')]] }));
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

export function todayPage(data) {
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
        '<div class="card">' + nothingYet(t('You have no goals yet.', 'Du hast noch keine Ziele.'), 'goal') + '</div>')}
    </section>` : '';
  // The household shows what is to buy by the number on its navigation link instead of a card here.
  const trip = prefs.pageTrips ? tripReminder(data) : '';
  // Weight and steps are entered in Fitness only; a missing one shows as the number on Fitness in the navigation.
  const training = prefs.pageFitness ? trainingTodayCard(data) : '';
  const events = data.agenda[0].events.map((id) => data.events.find((event) => event.id === id)).filter(Boolean).sort(byEventTime);
  const reminders = prefs.pageNotes ? noteReminders(data) : '';
  return todaySwitch() + welcomeCard() + trip + reminders + todayHero(entries) + training +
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
