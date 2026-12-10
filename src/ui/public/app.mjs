/** Daymile browser app: wires routing, rendering and user input together. */
import { notify, notifyUndo, setupDialogs } from './app/dialogs.mjs';
import { openActions, renderActions } from './app/actions.mjs';
import { backupNotice, downloadBackup, snoozeBackupReminder } from './app/backup.mjs';
import { scheduleAutoBackup } from './app/autobackup.mjs';
import { celebrate } from './app/celebrate.mjs';
import { dayRoutinePrefill, exerciseGoalPrefill, exerciseRoutinePrefill, fitnessToday, fitnessView, presetPlans, stepsGoalPrefill, stepsRoutinePrefill, weightGoalPrefill } from './app/fitness.mjs';
import { showDailySummary, updateAppBadge } from './app/reminders.mjs';
import { openInstallGuide } from './app/install-guide.mjs';
import { installState, onInstallChange } from './app/install.mjs';
import { openEditor } from './app/editor.mjs';
import { removeExamples } from './app/examples.mjs';
import { openPlanEditor } from './app/plan-editor.mjs';
import { openPlansView, renderPlansView } from './app/plans-view.mjs';
import { openSearch } from './app/search.mjs';
import { onHoldRelease } from './app/hold.mjs';
import { openStepsDetails, renderStepsDetails } from './app/steps-details.mjs';
import { openWeightDetails, renderWeightDetails } from './app/weight-details.mjs';
import { setupPullToRefresh } from './app/refresh.mjs';
import { formatDate, formatPercent, html, parseDecimal, raw } from './app/format.mjs';
import { openWeightGoal } from '../../model/goals.mjs';
import { marksOf } from '../../model/fitness.mjs';
import { parseWeights } from '../../model/weight-import.mjs';
import { t, translateStatic } from './app/i18n.mjs';
import { icon } from './app/icons.mjs';
import { applyAppearance, onPreferenceChange, preferences, setPreference } from './app/preferences.mjs';
import { openSettings, renderSettings } from './app/settings.mjs';
import { change, entryOf, KIND_LIST, onChange, refresh, store } from './app/store.mjs';
import { householdActions, HOUSEHOLD_PAGES, renderHouseholdDialog, submitHouseholdForm } from './app/household.mjs';
import { onHouseholdChange, refreshHousehold } from './app/household-store.mjs';
import { fitTextareas, isQuietTripRender, offerSharedTrip, renderTripsDialogs, saveTripField, submitTripForm, TRIP_PAGES, tripsActions } from './app/trips.mjs';
import { activeTrip, onTripsChange, openTrip, refreshTrips } from './app/trips-store.mjs';
import { addLabel, areaOf, areaTarget, BOTTOM_BAR_SLOTS, eventsSoon, navigationAreas, pageInfo, pageProgress, PLAN_PAGES, renderPage, saveView, todayEntries, view, visiblePages } from './app/views.mjs';

const main = document.querySelector('main');
const moreMenu = document.querySelector('#more-menu');
const newMenu = document.querySelector('#new-menu');
const navigation = document.querySelector('#navigation');
const header = document.querySelector('#page-header');
const viewScroll = document.querySelector('#view-scroll');
const viewContent = document.querySelector('#view-content');

const currentPage = () => {
  const pages = visiblePages();
  const key = location.hash.slice(1);
  if (pages.includes(key)) return key;
  return pages.includes(preferences().startPage) ? preferences().startPage : 'today';
};

/** The dialog that asks what to add: a task, a routine or a goal (the ones that are switched on). */
function openNewMenu() {
  newMenu.querySelector('.new-links').innerHTML = PLAN_PAGES.filter((page) => visiblePages().includes(page)).map((page) => {
    const kind = Object.keys(KIND_LIST).find((name) => KIND_LIST[name] === page);
    const { icon: name, title } = pageInfo(page);
    return html`<button type="button" class="new-choice" data-action="new-kind" data-kind="${kind}">${raw(icon(name))}<span><strong>${addLabel(kind)}</strong><small>${pageInfo(page).description}</small></span></button>`;
  }).join('');
  newMenu.showModal();
}

/* ----- Rendering ----- */

function navLink(key, active, extraClass = '') {
  const { icon: name, title } = pageInfo(key);
  const progress = (page) => pageProgress(page, store.data);
  const count = !store.data || key === 'trips' ? null : key === 'household' ? progress('household') : key === 'plan' ?
    ['tasks', 'routines'].filter((page) => visiblePages().includes(page)).map(progress).reduce((sum, item) => ({ done: sum.done + item.done, total: sum.total + item.total }), { done: 0, total: 0 }) : progress(key);
  // Fitness counts what is missing today (steps, weight), never the trainings of the week.
  const open = key === 'fitness' ? fitnessToday(store.data).missing.length : count ? Math.max(0, count.total - count.done) : 0;
  return html`<a href="#${areaTarget(key)}"${raw(extraClass ? ' class="' + extraClass + '"' : '')}${raw(key === active ? ' aria-current="page"' : '')}>${raw(icon(name))}<span>${title}</span>${raw(open ? '<span class="nav-count">' + open + '</span>' : '')}</a>`;
}

/** Sidebar on computers; on phones the first areas plus "More" when they do not all fit. */
function renderNavigation() {
  const active = areaOf(currentPage());
  const pages = navigationAreas();
  const overflow = pages.length > BOTTOM_BAR_SLOTS ? pages.slice(BOTTOM_BAR_SLOTS - 1) : [];
  const more = overflow.length ? html`<button type="button" class="nav-more"${raw(overflow.includes(active) ? ' aria-current="page"' : '')} data-action="more-menu" aria-haspopup="dialog">${raw(icon('more'))}<span>${t('More', 'Mehr')}</span></button>` : '';
  navigation.innerHTML = pages.map((key) => navLink(key, active, overflow.includes(key) ? 'nav-overflow' : '')).join('') + more;
  moreMenu.querySelector('.more-links').innerHTML = overflow.map((key) => navLink(key, active)).join('');
}

/** "Steps and weight missing", "Weight missing", or all entered: the header of Fitness. */
const fitnessMessage = (missing) => !missing.length ? t('Everything entered today', 'Heute alles eingetragen') :
  missing.length === 2 ? t('Steps and weight missing', 'Schritte und Gewicht fehlen') :
  missing[0] === 'steps' ? t('Steps missing', 'Schritte fehlen') : t('Weight missing', 'Gewicht fehlt');

function renderHeader(key) {
  // The heading names the area, like the navigation does ("Plan", "Household"); its switch shows the page.
  const { title } = pageInfo(areaOf(key));
  const { description } = pageInfo(key);
  const date = store.data ? formatDate(store.data.today, 'full') : '';
  let progress = '';
  let status = '';
  // Today shows its own summary card instead of the header ring; events have nothing to finish, only a count.
  if (store.data && key === 'events') {
    const soon = eventsSoon(store.data);
    const message = soon ? t(soon + (soon === 1 ? ' event' : ' events') + ' in the next 7 days', soon + (soon === 1 ? ' Termin' : ' Termine') + ' in den nächsten 7 Tagen') :
      t('Nothing in the next 7 days', 'Nichts in den nächsten 7 Tagen');
    status = html`<p class="header-status" aria-hidden="true">${message}</p>`;
    progress = html`<div class="header-progress is-text"><span class="header-progress-text">${message}</span></div>`;
  }
  if (store.data && key !== 'today' && key !== 'events') {
    const { done, total, articles } = pageProgress(key, store.data);
    const ratio = total ? done / total : 0;
    const message = key === 'shopping' ? (!total ? t('List is empty', 'Liste ist leer') : t(done + ' of ' + total + ' in the cart', done + ' von ' + total + ' im Wagen')) :
      key === 'stock' ? (!total ? (articles ? t('No targets set yet', 'Noch kein Soll festgelegt') : t('Nothing in stock yet', 'Noch nichts im Vorrat')) : done === total ? t('Everything in stock', 'Alles vorrätig') : t((total - done) + ' running low', (total - done) + ' knapp')) :
      key === 'fitness' && fitnessToday(store.data).total ? fitnessMessage(fitnessToday(store.data).missing) :
      !total ? (TRIP_PAGES.includes(key) ? t('Nothing planned yet', 'Noch nichts geplant') : key === 'fitness' ? t('No plan yet', 'Noch kein Plan') : t('No entries yet', 'Noch keine Einträge')) :
      done === total ? t('All done', 'Alles erledigt') :
      key === 'fitness' ? t(done + ' of ' + total + ' trainings this week', done + ' von ' + total + ' Trainings diese Woche') :
      t(done + ' of ' + total + ' done', done + ' von ' + total + ' erledigt');
    progress = html`<div class="header-progress">
      <div class="ring" data-complete="${total > 0 && done === total}"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" pathLength="100"/>${raw(total ? html`<circle class="ring-value" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.round(ratio * 100)} 100"/>` : '')}</svg><span>${total ? formatPercent(ratio) : '–'}</span></div>
      <span class="header-progress-text">${message}</span></div>`;
    // On a phone the same words stand under the heading, the ring alone on the right.
    status = html`<p class="header-status" aria-hidden="true">${message}</p>`;
  }
  header.innerHTML = html`<div class="header-copy"><p class="eyebrow">${date}</p><h1 id="page-title">${title}</h1><p class="header-description">${description}</p>${raw(status)}</div>${raw(progress)}`;
}

/** Keeps focus, scroll position and unsaved amount input across a re-render. */
function preserveInteraction(renderContent) {
  const active = document.activeElement;
  const focus = main.contains(active) ? { ...active.dataset, elementId: active.id } : null;
  const input = main.querySelector('[data-progress-form] [name="amount"]');
  const draft = input && { id: input.form.dataset.id, value: input.value, dirty: input.value !== input.defaultValue, focused: active === input };
  const search = active?.id === 'search' || active?.id === 'stock-search' ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
  // The quick input of the shopping list keeps what is being typed while the list re-renders.
  const quick = active?.matches?.('.trip-add-form input') ? active : main.querySelector('#shopping-input');
  const typing = quick && { value: quick.value, focused: active === quick, start: quick.selectionStart, end: quick.selectionEnd };
  const scrollTop = viewScroll.scrollTop;
  renderContent();
  if (draft) {
    const replacement = main.querySelector('[data-progress-form] [name="amount"]');
    if (replacement?.form.dataset.id === draft.id) {
      if (draft.dirty) replacement.value = draft.value;
      if (draft.focused) replacement.focus({ preventScroll: true });
    }
  }
  const quickField = typing && main.querySelector('#' + quick.id);
  if (quickField) {
    quickField.value = typing.value;
    if (typing.focused) {
      quickField.focus({ preventScroll: true });
      quickField.setSelectionRange(typing.start, typing.end);
    }
  }
  if (search) {
    const field = main.querySelector('#' + search.id);
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(search.start, search.end);
  } else if (focus?.tripInput && focus.elementId) {
    // A field of a trip keeps the focus (the next one after a field was saved).
    main.querySelector('#' + CSS.escape(focus.elementId))?.focus({ preventScroll: true });
  } else if (focus?.elementId === 'category-filter') {
    main.querySelector('#category-filter')?.focus({ preventScroll: true });
  } else if (focus?.stockFilter) {
    main.querySelector(`[data-stock-filter="${focus.stockFilter}"]`)?.focus({ preventScroll: true });
  } else if (focus?.action) {
    const match = [...main.querySelectorAll('[data-action]')].find((element) =>
      ['action', 'kind', 'id', 'filter', 'direction', 'control', 'item', 'time', 'mode', 'place', 'plan', 'day', 'exercise', 'date', 'offset', 'preset'].every((key) => element.dataset[key] === focus[key]));
    match?.focus({ preventScroll: true });
  }
}

function render() {
  const key = currentPage();
  if (PLAN_PAGES.includes(key)) view.lastPlan = key;
  if (HOUSEHOLD_PAGES.includes(key)) view.lastHousehold = key;
  if (TRIP_PAGES.includes(key)) view.lastTrip = key;
  if (isQuietTripRender() && TRIP_PAGES.includes(key) && key === renderedPage) return;
  saveView();
  renderNavigation();
  document.title = (globalThis.DAYMILE_DEV ? 'DEV · ' : '') + pageInfo(key).title + ' · Daymile';
  renderHeader(key);
  if (!store.data) {
    viewContent.innerHTML = store.loadError ?
      html`<div class="card welcome"><h2>${t('Your planner could not be loaded', 'Dein Planer konnte nicht geladen werden')}</h2><p class="hint">${store.loadError}</p><div class="button-row"><button type="button" class="button primary" data-action="restore">${t('Restore backup', 'Sicherung einspielen')}</button><button type="button" class="button ghost" data-action="retry">${t('Try again', 'Erneut laden')}</button></div></div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading Daymile …', 'Daymile wird geladen …')}"><div></div><div></div><div></div></div>`;
    return;
  }
  if (renderTripLive(key)) return;
  tripRenderPending = false;
  renderedPage = key;
  const { data } = store;
  if (view.categoryFilter && view.categoryFilter !== 'uncategorized' && !data.categories.some(({ id }) => id === view.categoryFilter)) {
    view.categoryFilter = '';
  }
  preserveInteraction(() => { viewContent.innerHTML = (key === 'today' ? backupNotice(data) : '') + renderPage(key, data); });
  // Bars that stay at the top stack: the search and filters sit right below the switch.
  fitTextareas(viewContent);
  viewContent.style.setProperty('--area-bar-h', (viewContent.querySelector('.area-bar')?.offsetHeight ?? 0) + 'px');
}

/**
 * While a field of a trip has the focus, only the calculated parts (arrival times, summaries, warnings)
 * are drawn again, so moving from field to field keeps the keyboard; the rest follows once the focus leaves.
 */
let tripRenderPending = false;
/** The page drawn last in full: only the same page can be updated in part. */
let renderedPage;
function renderTripLive(key) {
  const active = document.activeElement;
  if (!TRIP_PAGES.includes(key) || key !== renderedPage || !active?.matches('[data-trip-input]') || !viewContent.contains(active)) return false;
  const next = document.createElement('div');
  next.innerHTML = renderPage(key, store.data);
  for (const element of viewContent.querySelectorAll('[data-live]')) {
    const fresh = next.querySelector('#' + CSS.escape(element.id));
    if (!fresh) continue;
    element.innerHTML = fresh.innerHTML;
    element.hidden = fresh.hidden;
  }
  tripRenderPending = true;
  return true;
}
viewContent.addEventListener('focusout', () => setTimeout(() => {
  if (tripRenderPending && !document.activeElement?.matches('[data-trip-input]')) render();
}));

/* ----- Input ----- */


function adjustMeasurement(entry, kind, amount, direction) {
  const action = kind === 'task' ? 'adjustTask' : 'adjustRoutine';
  return change({ action, kind, id: entry.id, occurrence: entry.schedule?.current, amount, direction }, true);
}

/** Finds a training day (and its plan) or one of its exercises from the data attributes of a fitness button. */
function trainingOf({ plan, day, exercise }) {
  const foundPlan = store.data.fitness.plans.find(({ id }) => id === plan);
  const foundDay = foundPlan?.days.find(({ id }) => id === day);
  return { plan: foundPlan, day: foundDay, exercise: foundDay?.exercises.find(({ id }) => id === exercise) };
}

const actions = {
  ...householdActions,
  ...tripsActions,
  'trip-open'({ id }) {
    openTrip(id);
    location.hash = 'trips';
  },
  retry: () => refresh(),
  'toggle-important'() {
    view.importantOnly = !view.importantOnly;
    render();
  },
  'review-week'({ offset }) {
    view.reviewOffset = Math.min(0, Math.max(-12, Number(offset)));
    render();
  },
  'fitness-session': (dataset) => change({ action: 'logSession', planId: dataset.plan, dayId: dataset.day, done: dataset.done === 'true' }, true),
  'fitness-plans': () => openPlansView(),
  'fitness-expand'({ exercise }) {
    fitnessView.expanded = fitnessView.expanded === exercise ? undefined : exercise;
    render();
    renderPlansView();
  },
  'fitness-steps-routine': () => store.data && openEditor('routine', undefined, stepsRoutinePrefill(store.data)),
  'fitness-steps-goal': () => store.data && openEditor('goal', undefined, stepsGoalPrefill(store.data)),
  'fitness-goal': () => {
    if (!store.data) return;
    if (openWeightGoal(store.data.goals)) notify(t('There is already an open weight goal. Edit or finish it first.', 'Es gibt schon ein offenes Gewichtsziel. Bearbeite oder beende es zuerst.'), 'error');
    else openEditor('goal', undefined, weightGoalPrefill(store.data));
  },
  'fitness-exercise-goal'(dataset) {
    const { exercise } = trainingOf(dataset);
    if (exercise) openEditor('goal', undefined, exerciseGoalPrefill(exercise));
  },
  'fitness-exercise-routine'(dataset) {
    const { day, exercise } = trainingOf(dataset);
    if (exercise) openEditor('routine', undefined, exerciseRoutinePrefill(exercise, day, store.data.today));
  },
  'fitness-day-routine'(dataset) {
    const { plan, day } = trainingOf(dataset);
    if (day) openEditor('routine', undefined, dayRoutinePrefill(plan, day, store.data.today));
  },
  'fitness-plan-new': () => openPlanEditor(),
  'fitness-plan-edit'({ id }) {
    const plan = store.data.fitness.plans.find((candidate) => candidate.id === id);
    if (plan) openPlanEditor(plan);
  },
  async 'fitness-preset'({ preset }) {
    const plan = presetPlans()[Number(preset)];
    if (plan && await change({ action: 'savePlan', plan })) notify(t('Plan added. Adjust it to your needs.', 'Plan angelegt. Passe ihn an deine Bedürfnisse an.'));
  },
  'fitness-mark'({ mark }) {
    const current = marksOf(store.data.fitness, store.data.fitnessToday ?? store.data.today)[mark];
    // Trainings count up to two (xx) and then start over; alcohol and sick are on or off.
    return change({ action: 'setMark', mark, value: mark === 'trained' ? (current + 1) % 3 : !current }, true);
  },
  'fitness-weight-import': () => main.querySelector('#weight-import-file')?.click(),
  'fitness-tab': ({ tab }) => { view.fitnessTab = tab; render(); },
  'fitness-weight-details': () => openWeightDetails(),
  'fitness-steps-details': () => openStepsDetails(),
  restore: () => openSettings('data'),
  'open-settings': ({ section }) => openSettings(section),
  'remove-examples': () => removeExamples(),
  'welcome-dismiss': () => setPreference('welcomeSeen', true),
  new: ({ kind }) => store.data && openEditor(kind),
  'new-choose': () => store.data && openNewMenu(),
  'new-kind': ({ kind }) => {
    newMenu.close();
    openEditor(kind);
  },
  'plan-page': ({ page }) => { location.hash = page; },
  edit: ({ kind }, entry) => entry && openEditor(kind, entry),
  menu: ({ kind }, entry) => entry && openActions(kind, entry),
  expand({ kind, id }, entry) {
    if (!entry) return;
    view.expanded = view.expanded?.kind === kind && view.expanded.id === id ? undefined : { kind, id };
    render();
  },
  filter({ filter }) {
    view.taskFilter = filter;
    render();
  },
  adjust({ kind, id, direction }, entry) {
    if (!entry) return;
    if (kind === 'goal') return change({ action: 'adjustGoal', kind, id, direction: Number(direction) }, true);
    if (entry.measurement) return adjustMeasurement(entry, kind, entry.measurement.step / 1000, Number(direction));
  },
  'more-menu': () => moreMenu.showModal(),
  move: ({ kind, id, target, place }, entry) => entry && target && change({ action: 'reorder', kind, id, targetId: target, place }, true),
  'today-mode': ({ mode }) => {
    view.todayMode = mode;
    render();
  },
  'backup-now': () => {
    downloadBackup();
    notify(t('Backup downloaded', 'Sicherung heruntergeladen'));
    render();
  },
  'backup-later': () => {
    snoozeBackupReminder(store.data);
    render();
  },
  'check-time': ({ kind, id, time }, entry) => entry && change({
    action: 'toggleTime', kind, id, occurrence: entry.schedule.current, time, done: !entry.schedule.timesDone?.includes(time)
  }, true),
  'check-item': ({ kind, id, item }, entry) => {
    const current = entry?.checklist?.find((candidate) => candidate.id === item);
    if (!current) return;
    // A routine's steps belong to its current occurrence.
    if (kind === 'routine') {
      return change({ action: 'toggleChecklistItem', kind, id, itemId: item, occurrence: entry.schedule.current,
        done: !entry.schedule.checklistDone?.includes(item) }, true);
    }
    return change({ action: 'toggleChecklistItem', kind, id, itemId: item, done: !current.done }, true);
  },
  'shift-level': async ({ kind, id, direction, value }, entry) => {
    if (entry && await change({ action: 'shiftLevel', kind, id, direction, occurrence: entry.schedule?.current })) {
      // Taking it back on the same day also brings back the streak.
      const back = direction === 'up' ? 'down' : 'up';
      notifyUndo(t('Now aiming for ', 'Jetzt gilt: ') + value,
        () => change({ action: 'shiftLevel', kind, id, direction: back, occurrence: entry.schedule?.current }, true), t('Level restored', 'Stufe wiederhergestellt'));
    }
  },
  'undo-milestone': async ({ kind, id }, entry) => {
    if (entry && await change({ action: 'undoMilestone', kind, id })) notify(t('Level taken back', 'Stufe zurückgenommen'));
  },
  toggle: ({ kind, id }, entry) => {
    // A task or routine with steps is done only once every step is.
    const steps = entry?.checklist ?? [];
    const open = steps.filter((step) => kind === 'routine' ? !entry.schedule.checklistDone?.includes(step.id) : !step.done).length;
    const isDone = kind === 'task' ? Boolean(entry?.completedOn) : Boolean(entry?.schedule.done);
    if (entry && !isDone && open) return notify(t('Finish the steps first (' + open + ' open).', 'Erst die Teilschritte erledigen (' + open + ' offen).'), 'error');
    return entry && change({
    action: 'complete', kind, id, occurrence: entry.schedule?.current,
    done: kind === 'task' ? !entry.completedOn : !entry.schedule.done
  });
  }
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || !Object.hasOwn(actions, button.dataset.action)) return;
  const { dataset } = button;
  Promise.resolve(actions[dataset.action](dataset, entryOf(dataset.kind, dataset.id))).catch((error) => {
    notify(error.message, 'error');
    refresh();
  });
});

// The whole card folds its details in and out; buttons, links and the opened details keep their own meaning.
viewContent.addEventListener('click', (event) => {
  if (event.target.closest('button, a, input, select, textarea, label, summary, .entry-details, .level-switch')) return;
  event.target.closest('li.row, .goal-card')?.querySelector('.entry-title.expandable')?.click();
});

main.addEventListener('input', (event) => {
  if (event.target.id !== 'search') return;
  view.search = event.target.value;
  render();
});

/** Imports body weights from a text or CSV file after showing what it contains. */
async function importWeightFile(input) {
  const [file] = input.files;
  input.value = '';
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw new Error(t('This file is too large.', 'Diese Datei ist zu groß.'));
    const { weights, marks, skipped } = parseWeights(await file.text(), store.data.fitnessToday ?? store.data.today);
    const dates = [...new Set([...Object.keys(weights), ...Object.keys(marks)])].sort();
    if (!dates.length) throw new Error(t('No weights found. Use one line per day, e.g. 2026-12-01;82,4', 'Keine Gewichte gefunden. Nutze eine Zeile pro Tag, z. B. 2026-12-01;82,4'));
    const replaced = Object.keys(weights).filter((date) => Object.hasOwn(store.data.fitness.weights, date)).length;
    const weightCount = Object.keys(weights).length;
    const markCount = Object.keys(marks).length;
    const question = t(weightCount + ' weights' + (markCount ? ' and ' + markCount + ' days with marks (trained, alcohol, sick)' : '') + ' from ' + formatDate(dates[0]) + ' to ' + formatDate(dates.at(-1)) + ' will be imported' +
      (replaced ? ' (' + replaced + ' existing values of the same days are replaced)' : '') + (skipped ? '. ' + skipped + ' lines were skipped' : '') + '. Continue?',
      weightCount + ' Gewichte' + (markCount ? ' und ' + markCount + ' Tage mit Markierungen (Training, Alkohol, krank)' : '') + ' vom ' + formatDate(dates[0]) + ' bis ' + formatDate(dates.at(-1)) + ' werden importiert' +
      (replaced ? ' (' + replaced + ' vorhandene Werte derselben Tage werden ersetzt)' : '') + (skipped ? '. ' + skipped + ' Zeilen wurden übersprungen' : '') + '. Fortfahren?');
    if (!confirm(question)) return;
    if (await change({ action: 'importWeights', weights, marks })) notify(t(dates.length + ' days imported', dates.length + ' Tage importiert'));
  } catch (error) {
    notify(error.message, 'error');
  }
}

// The save button of a field in the Today card is on only while the typed value differs from the saved one.
main.addEventListener('input', (event) => {
  const input = event.target;
  if (!input.matches('.weight-form input[data-saved-value]')) return;
  const value = input.value.trim();
  input.form.querySelector('button[type="submit"]').disabled = value === input.dataset.savedValue || (input.name === 'weight' && !value);
  input.removeAttribute('aria-invalid');
  input.form.querySelector('.save-note').dataset.saved = '';
  input.form.querySelector('.save-note').textContent = '';
});

main.addEventListener('change', (event) => {
  if (saveTripField(event.target)) return;
  if (event.target.matches('.weight-form [name="weight"]')) {
    saveTodayWeight(event.target);
    return;
  }
  if (event.target.matches('.steps-form [name="steps"]')) {
    saveTodaySteps(event.target);
    return;
  }
  if (event.target.id === 'weight-import-file') {
    importWeightFile(event.target);
    return;
  }
  if (event.target.matches('.sort-mode')) {
    setPreference(event.target.dataset.preferenceKey, event.target.value);
    return;
  }
  if (event.target.id !== 'category-filter') return;
  view.categoryFilter = event.target.value;
  render();
});

/** Shows next to a Fitness field that the typed value was not saved (and why), and marks the field. */
function rejectWeight(input, message) {
  input.setAttribute('aria-invalid', 'true');
  const note = input.closest('form')?.querySelector('.save-note');
  if (note) {
    note.dataset.saved = 'error';
    note.textContent = t('Not saved: ', 'Nicht gespeichert: ') + message;
  }
  notify(message, 'error');
}

/** Saves the weight typed into today's field when it changed and is valid; the marks save by themselves too. */
async function saveTodayWeight(input) {
  const text = input.value.trim();
  if (!text) return;
  const weight = parseDecimal(text);
  input.removeAttribute('aria-invalid');
  if (!input.checkValidity()) {
    rejectWeight(input, t('Enter the weight like 82.4', 'Gib das Gewicht so ein: 82,4'));
    return;
  }
  if (weight === store.data.fitness.weights[store.data.fitnessToday ?? store.data.today]) return;
  try {
    if (await change({ action: 'logWeight', weight })) notify(t('Weight saved', 'Gewicht gespeichert'));
  } catch (error) {
    rejectWeight(input, error.message);
  }
}

/** Saves the steps typed into today's field when they changed and are valid (emptying the field takes them back). */
async function saveTodaySteps(input) {
  const text = input.value.trim();
  input.removeAttribute('aria-invalid');
  if (!input.checkValidity()) {
    rejectWeight(input, t('Enter the steps as a whole number, e.g. 8000', 'Gib die Schritte als ganze Zahl ein, z. B. 8000'));
    return;
  }
  const steps = text ? Number(text) : 0;
  if (steps === (store.data.fitness.steps[store.data.fitnessToday ?? store.data.today] ?? 0)) return;
  try {
    if (await change({ action: 'logSteps', steps })) notify(steps ? t('Steps saved', 'Schritte gespeichert') : t('Steps removed', 'Schritte entfernt'));
  } catch (error) {
    rejectWeight(input, error.message);
  }
}

/** The weight and exercise forms on the Fitness page. */
async function submitFitnessForm(form, event) {
  event.preventDefault();
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    if (form.dataset.fitnessForm === 'weight') {
      await saveTodayWeight(form.elements.weight);
    } else if (form.dataset.fitnessForm === 'steps') {
      await saveTodaySteps(form.elements.steps);
    } else if (await change({ action: 'setExerciseValue', planId: form.dataset.plan, dayId: form.dataset.day, exerciseId: form.dataset.exercise,
      weight: parseDecimal(form.elements.weight.value), reps: Number(form.elements.reps.value) })) {
      notify(t('Values saved', 'Werte gespeichert'));
      fitnessView.expanded = undefined;
      render();
      renderPlansView();
    }
  } catch (error) {
    notify(error.message, 'error');
    refresh();
  } finally {
    if (button) button.disabled = false;
  }
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.dataset.householdForm) return submitHouseholdForm(form, event);
  if (form.dataset.tripForm) return submitTripForm(form, event);
  if (form.dataset.fitnessForm) return submitFitnessForm(form, event);
  const { id, progressForm: kind } = form.dataset;
  if (!kind) return;
  event.preventDefault();
  const entry = entryOf(kind, id);
  if (!entry) return;
  const input = form.elements.amount;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const saved = kind === 'goal' ?
      await change({ action: 'setGoalProgress', kind, id, progress: Number(input.value.replace(',', '.')) }) :
      await adjustMeasurement(entry, kind, input.valueAsNumber, Number(button?.value || 1));
    if (!saved) return;
    if (kind === 'goal') {
      view.expanded = undefined;
      render();
      return;
    }
    main.querySelector('[data-progress-form]')?.reset();
  } catch (error) {
    notify(error.message, 'error');
    refresh();
  } finally {
    if (button) button.disabled = false;
  }
});

// A form nobody handled must never reload the page with its values in the address.
document.addEventListener('submit', (event) => { if (!event.defaultPrevented) event.preventDefault(); });

/* Keyboard shortcuts: n = new entry, / = search, Ctrl+K = search everything, 1–9 = switch page. */
// Enter in a field of a trip saves it (by leaving it), as the device keyboard's "done" does.
main.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.matches('input[data-trip-input]')) {
    event.preventDefault();
    event.target.blur();
  }
});

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && store.data && !document.querySelector('dialog[open]')) {
    openSearch();
    event.preventDefault();
    return;
  }
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const page = currentPage();
  if (event.key === 'n' && store.data) {
    if (HOUSEHOLD_PAGES.includes(page)) main.querySelector('#shopping-input')?.focus();
    else if (page === 'fitness') openPlanEditor();
    else openEditor({ today: 'task', tasks: 'task', routines: 'routine', goals: 'goal' }[page]);
    event.preventDefault();
  } else if (event.key === '/' && store.data) {
    // Lists have their own filter field; everywhere else "/" searches everything.
    if (main.querySelector('#search')) main.querySelector('#search').focus();
    else openSearch();
    event.preventDefault();
  } else if (/^[1-9]$/.test(event.key) && navigationAreas()[Number(event.key) - 1]) {
    location.hash = areaTarget(navigationAreas()[Number(event.key) - 1]);
  }
});

document.querySelector('#settings-button').addEventListener('click', () => {
  // The settings open at the section of the current area (Fitness → Fitness settings).
  const area = areaOf(currentPage());
  openSettings({ plan: 'planner', fitness: 'fitness', household: 'household', trips: 'trips', today: 'today' }[area]);
});
document.querySelector('#search-button').addEventListener('click', () => store.data && openSearch());
const installButton = document.querySelector('#install-button');
installButton.addEventListener('click', openInstallGuide);
// The install button disappears once Daymile runs as an installed app (or from a local file).
const updateInstallButton = () => { installButton.hidden = installState() === 'installed' || !location.protocol.startsWith('http'); };
onInstallChange(updateInstallButton);
updateInstallButton();

moreMenu.addEventListener('click', (event) => { if (event.target.closest('a')) moreMenu.close(); });

window.addEventListener('hashchange', () => {
  if (location.hash === '#content') return;
  view.taskFilter = 'open';
  view.search = '';
  view.importantOnly = false;
  view.expanded = undefined;
  render();
  viewScroll.scrollTop = 0;
  main.focus({ preventScroll: true });
});

// Reload when the app returns to the foreground and once a minute, so statuses and the day stay current.
const reloadVisible = () => {
  if (document.hidden) return;
  refresh();
  refreshHousehold();
  refreshTrips();
};
window.addEventListener('focus', reloadVisible);
document.addEventListener('visibilitychange', reloadVisible);
setInterval(reloadVisible, 60_000);

/* ----- Startup ----- */

function applyLanguage() {
  translateStatic();
  document.querySelector('meta[name="description"]').content =
    t('Your personal planner for tasks, routines and goals.', 'Dein persönlicher Planer für Aufgaben, Routinen und Ziele.');
  render();
  renderSettings();
}

/** Celebrates the moment the last entry due today gets done (not when opening an already finished day). */
let remainingToday;
function celebrateFinishedDay() {
  if (!store.data) return;
  const { remaining, doneCount } = todayEntries(store.data);
  const finished = remainingToday > 0 && remaining === 0 && doneCount > 0;
  remainingToday = remaining;
  if (finished && preferences().celebrate) celebrate();
}

// An entry that was held in its place (hold.mjs) goes where it belongs once the hold has run out.
onHoldRelease(() => render());

onHouseholdChange(() => {
  if (store.data) scheduleAutoBackup(store.data);
  render();
  renderSettings();
  renderHouseholdDialog();
});

/** Celebrates the moment everything of the open trip is ticked (not when opening a finished trip). */
let tripOpen;
onTripsChange(() => {
  const trip = activeTrip();
  const open = trip ? { id: trip.id, left: trip.progress.total - trip.progress.done } : undefined;
  if (open && tripOpen?.id === open.id && tripOpen.left > 0 && open.left === 0 && trip.progress.total && preferences().celebrate) celebrate();
  tripOpen = open;
  if (store.data) scheduleAutoBackup(store.data);
  render();
  renderTripsDialogs();
});

onChange(() => {
  scheduleAutoBackup(store.data);
  renderWeightDetails();
  renderStepsDetails();
  renderPlansView();
  celebrateFinishedDay();
  updateAppBadge(store.data);
  // Today says the same in its own summary card; the notice is for when Daymile opens on another page.
  showDailySummary(store.data, currentPage() !== 'today');
  render();
  renderSettings();
  renderActions();
});
onPreferenceChange((_preferences, key) => {
  if (key === 'appBadge' || key === null) updateAppBadge(store.data);
  applyAppearance();
  if (key === null || key === 'language') applyLanguage();
  else render();
  if (key === 'fitnessAlcohol' || key === null) renderWeightDetails();
  renderSettings();
});

document.querySelector('#settings-button .icon-slot').innerHTML = icon('settings');
document.querySelector('#search-button .icon-slot').innerHTML = icon('search');
document.querySelector('#install-button .icon-slot').innerHTML = icon('download');
setupDialogs();
// Feels like an app: no web context menu (long press) except in text fields.
document.addEventListener('contextmenu', (event) => { if (!event.target.closest?.('input, textarea, [contenteditable]')) event.preventDefault(); });
setupPullToRefresh(viewScroll);
// Remember which folded sections on Today are open (the toggle event does not bubble).
viewContent.addEventListener('toggle', (event) => {
  const section = event.target.dataset?.section;
  if (!section) return;
  view.openSections[event.target.open ? 'add' : 'delete'](section);
  saveView();
}, true);
applyAppearance();
applyLanguage();
refresh();
refreshHousehold();
refreshTrips().then(offerSharedTrip);
