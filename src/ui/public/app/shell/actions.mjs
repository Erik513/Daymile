/** What the buttons of the pages do (`data-action`). */
import { addDays } from '../../../../model/shared/calendar.mjs';
import { PAST_DAYS } from '../planner/past-page.mjs';
import { pastRow } from '../../../../model/planner/past-day.mjs';
import { askForWeightFile } from '../fitness/import-help.mjs';
import { exportCalendar } from '../planner/calendar-exchange.mjs';
import { marksOf } from '../../../../model/fitness/fitness.mjs';
import { openWeightGoal } from '../../../../model/planner/goals.mjs';
import { formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { setPreference } from '../core/preferences.mjs';
import { change, entryOf, KIND_LIST, refresh, store } from '../core/store.mjs';
import { openDayEditor } from '../fitness/day-editor.mjs';
import { openFitnessDetails } from '../fitness/fitness-details.mjs';
import { dayRoutinePrefill, exerciseGoalPrefill, exerciseRoutinePrefill, fitnessView, presetPlans, stepsGoalPrefill, stepsRoutinePrefill, weightGoalPrefill } from '../fitness/fitness.mjs';
import { openPlanEditor } from '../fitness/plan-editor.mjs';
import { openPlansView, renderPlansView } from '../fitness/plans-view.mjs';
import { householdActions } from '../household/household.mjs';
import { chooseNoteFolder, noteActions, unfoldNote } from '../notes/notes.mjs';
import { openActions } from '../planner/actions.mjs';
import { pageInfo, PLAN_PAGES, view, visiblePages } from './areas.mjs';
import { openEditor } from '../planner/editor/editor.mjs';
import { addLabel } from '../planner/entry-parts.mjs';
import { removeExamples } from '../planner/examples.mjs';
import { downloadBackup, snoozeBackupReminder } from '../settings/backup.mjs';
import { openSettings } from '../settings/settings.mjs';
import { moreMenu, newMenu, render } from './render.mjs';
import { openTrip } from '../trips/trips-store.mjs';
import { tripsActions } from '../trips/trips.mjs';
import { confirmAction, notify, notifyUndo } from '../ui/dialogs.mjs';

/** The dialog that asks what to add: a task, a routine or a goal (the ones that are switched on). */
function openNewMenu() {
  newMenu.querySelector('.new-links').innerHTML = PLAN_PAGES.filter((page) => visiblePages().includes(page)).map((page) => {
    const kind = Object.keys(KIND_LIST).find((name) => KIND_LIST[name] === page);
    const { icon: name, title } = pageInfo(page);
    return html`<button type="button" class="new-choice" data-action="new-kind" data-kind="${kind}">${raw(icon(name))}<span><strong>${addLabel(kind)}</strong><small>${pageInfo(page).description}</small></span></button>`;
  }).join('');
  newMenu.showModal();
}

/* ----- Input ----- */

export function adjustMeasurement(entry, kind, amount, direction) {
  const action = kind === 'task' ? 'adjustTask' : 'adjustRoutine';
  return change({ action, kind, id: entry.id, occurrence: entry.schedule?.current, amount, direction }, true);
}

/** The amount of the day shown in "Catch up", `change` more or less than recorded (in the unit of the entry). */
export function adjustPast(kind, id, difference) {
  const date = addDays(store.data.today, -view.pastBack);
  const row = pastRow(store.data, date, kind, id);
  if (!row) return false;
  const recorded = kind === 'task' ? row.task.measurement.amount : row.value;
  const value = Math.max(0, Math.round(recorded + difference * 1000) / 1000);
  return change({ action: 'setPast', kind, id, date: row.record ?? date, on: date, value }, true);
}

/** Finds a training day (and its plan) or one of its exercises from the data attributes of a fitness button. */
function trainingOf({ plan, day, exercise }) {
  const foundPlan = store.data.fitness.plans.find(({ id }) => id === plan);
  const foundDay = foundPlan?.days.find(({ id }) => id === day);
  return { plan: foundPlan, day: foundDay, exercise: foundDay?.exercises.find(({ id }) => id === exercise) };
}

const actions = {
  ...householdActions,
  ...noteActions,
  'note-folder'({ folder = '' }) {
    chooseNoteFolder(folder);
    render();
  },
  'note-expand'({ id }) {
    unfoldNote(id);
    render();
  },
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
    if (openWeightGoal(store.data.goals)) notify(t('There is already an open weight goal. Edit or finish it first.', 'Es gibt schon ein offenes Körpergewichtsziel. Bearbeite oder beende es zuerst.'), 'error');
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
    // Trainings count up to three (xxx) and then start over; alcohol and sick are on or off.
    return change({ action: 'setMark', mark, value: mark === 'trained' ? (current >= 3 ? 0 : current + 1) : !current }, true);
  },
  'fitness-weight-import': () => askForWeightFile(),
  'calendar-import': () => document.querySelector('#calendar-file').click(),
  'calendar-export': () => exportCalendar(store.data.events),
  'fitness-tab': ({ tab }) => { view.fitnessTab = tab; render(); },
  'fitness-details': () => openFitnessDetails(),
  'fitness-day-add': () => openDayEditor(),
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
  'goal-check': ({ kind, id }, entry) => entry && change({ action: 'setGoalProgress', kind, id, progress: entry.progress >= 1 ? 0 : 1 }, true),
  'more-menu': () => moreMenu.showModal(),
  move: ({ kind, id, target, place }, entry) => entry && target && change({ action: 'reorder', kind, id, targetId: target, place }, true),
  'past-day'({ back }) {
    view.pastBack = Math.min(PAST_DAYS, Math.max(1, Number(back)));
    render();
  },
  'past-adjust': ({ kind, id, direction }, entry) => entry?.measurement && adjustPast(kind, id, Number(direction) * entry.measurement.step / 1000),
  'past-tick': ({ kind, id }, entry) => {
    const date = addDays(store.data.today, -view.pastBack);
    const row = pastRow(store.data, date, kind, id);
    // Entries with an amount are filled in, not ticked.
    if (!entry || !row || entry.measurement) return;
    const save = () => change(kind === 'task' ? (row.done ? { action: 'complete', kind, id, done: false } : { action: 'setPast', kind, id, date }) :
      { action: 'setPast', kind, id, date: row.record, on: date, value: !row.done }, true);
    if (!row.done) return save();
    // A tick was set on purpose: one tap alone does not take it away.
    confirmAction({ apply: async () => Boolean(await save()), title: t('Remove the tick?', 'Haken entfernen?'),
      text: t('“' + entry.title + '” then counts as not done on ' + formatDate(date) + '.', '„' + entry.title + '“ gilt dann am ' + formatDate(date) + ' als nicht erledigt.'),
      confirmLabel: t('Remove', 'Entfernen') });
  },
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
  toggle: async ({ kind, id }, entry) => {
    // A task or routine with steps is done only once every step is.
    const steps = entry?.checklist ?? [];
    const open = steps.filter((step) => kind === 'routine' ? !entry.schedule.checklistDone?.includes(step.id) : !step.done).length;
    const isDone = kind === 'task' ? Boolean(entry?.completedOn) : Boolean(entry?.schedule.done);
    if (entry && !isDone && open) return notify(t('Finish the steps first (' + open + ' open).', 'Erst die Teilschritte erledigen (' + open + ' offen).'), 'error');
    if (!entry || !await change({ action: 'complete', kind, id, occurrence: entry.schedule?.current, done: !isDone })) return;
    // A tick taken away, perhaps by mistake, can be brought back for a few seconds.
    if (isDone) notifyUndo(t('Marked as not done', 'Wieder als offen markiert'),
      () => change({ action: 'complete', kind, id, occurrence: entryOf(kind, id)?.schedule?.current, completedOn: entry.completedOn, done: true }, true));
  }
};

/** Every button with `data-action` runs its action. */
export function setupActions() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || !Object.hasOwn(actions, button.dataset.action)) return;
    const { dataset } = button;
    Promise.resolve(actions[dataset.action](dataset, entryOf(dataset.kind, dataset.id))).catch((error) => {
      notify(error.message, 'error');
      refresh();
    });
  });
}

// The small menu of a page closes with the next tap anywhere else, also on one of its rows.
document.addEventListener('click', (event) => {
  for (const menu of document.querySelectorAll('.toolbar .wd-menu[open]')) if (!menu.querySelector('summary').contains(event.target)) menu.open = false;
});
