/**
 * Fitness area: body weight, training plans and the starting values for the
 * routines and goals that can be created from them. Pure rendering; the clicks
 * are handled in app.mjs (they need the editors, which this module must not import).
 */
import { remember, remembered } from '../core/remember.mjs';
import { openWeightGoal } from '../../../../model/planner/goals.mjs';
import { exerciseMetric, exerciseValue } from '../../../../model/fitness/limits.mjs';
import { latestWeight, marksOf, stepsProgress, trainedDates, weekStartOf } from '../../../../model/fitness/fitness.mjs';
import { addDays, dayNumber, isoWeekday } from '../../../../model/shared/calendar.mjs';
import { EXERCISE_UNITS } from '../../../../model/fitness/limits.mjs';
import { unitName, unitSign } from './units.mjs';
import { lastDays, stepsRoutine } from '../../../../model/fitness/last-days.mjs';
import { DECIMAL_PATTERN, escapeHtml, formatDate, formatDecimal, html, orderedWeekdays, raw, signedDecimal, statChip, trendOf, weekdayName, weekdayOf, formatWeight, WEIGHT_PATTERN } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { levelSwitch } from '../ui/levels.mjs';
import { preferences } from '../core/preferences.mjs';
import { areaBar, cardHead, segmented } from '../ui/blocks.mjs';

/** The snapshot as Fitness sees it: "today" is the day of the fitness data (by default the calendar date). */
export const fitnessData = (data) => data.fitnessToday && data.fitnessToday !== data.today ? { ...data, today: data.fitnessToday } : data;

/** UI-only state of the page. */
export const fitnessView = { expanded: undefined };

/** Kilograms with the locale's decimal separator, e.g. "82,4 kg". */
const kilograms = (value) => formatDecimal(value) + ' kg';
const bodyKilograms = (value) => formatWeight(value) + ' kg';

/** "3 × 8 · 60 kg" or "3 × 30 s" */
function exerciseSummary(exercise) {
  const amount = exercise.reps + (exercise.unit === 'reps' ? '' : ' ' + unitSign(exercise.unit));
  return exercise.sets + ' × ' + amount + (exercise.weight > 0 ? ' · ' + kilograms(exercise.weight) : '');
}

/* ----- Numbers for the header, the week and Today ----- */

/** Trainings done this week and planned for it (a day with weekdays counts once per weekday). */
export function fitnessWeek(snapshot) {
  const data = fitnessData(snapshot);
  const { plans, sessions } = data.fitness;
  const from = weekStartOf(data.today, preferences().weekStart);
  const to = addDays(from, 6);
  const planned = plans.reduce((sum, plan) => sum + plan.days.reduce((days, day) => days + (day.weekdays?.length || 1), 0), 0);
  let done = 0;
  for (const date of trainedDates(data.fitness)) if (date >= from && date <= to) done += marksOf(data.fitness, date).trained;
  return { done: planned ? Math.min(done, planned) : done, total: planned, sessions: done };
}

/**
 * Today's required entries (steps, weight, as set in the settings): which are done and which are missing.
 * The header ring and the number on the Fitness link both count these, so they always agree.
 */
export function fitnessToday(snapshot) {
  if (!snapshot?.fitness) return { done: 0, total: 0, missing: [] };
  const data = fitnessData(snapshot);
  const prefs = preferences();
  const required = [prefs.fitnessNeedSteps && 'steps', prefs.fitnessNeedWeight && 'weight'].filter(Boolean);
  const missing = required.filter((kind) => (kind === 'steps' ? data.fitness.steps : data.fitness.weights)[data.today] === undefined);
  return { done: required.length - missing.length, total: required.length, missing };
}

/** Training days planned for today, with whether each is done. */
function trainingToday(data) {
  const weekday = isoWeekday(data.today);
  const done = new Set(data.fitness.sessions[data.today] ?? []);
  return data.fitness.plans.flatMap((plan) => plan.days.filter((day) => day.weekdays?.includes(weekday))
    .map((day) => ({ plan, day, done: done.has(day.id) })));
}

/* ----- Small charts ----- */

/** A line over `[date, value]` points, with an optional dashed target line. */
function lineChart(points, label, target) {
  if (points.length < 2) return '';
  const values = points.map(([, value]) => value);
  const low = Math.min(...values, target ?? Infinity);
  const high = Math.max(...values, target ?? -Infinity);
  const span = high - low || 1;
  const x = (index) => (index / (points.length - 1)) * 300;
  const y = (value) => 70 - ((value - low) / span) * 64;
  const line = points.map(([, value], index) => x(index).toFixed(1) + ',' + y(value).toFixed(1)).join(' ');
  const goal = target === undefined ? '' : html`<line x1="0" x2="300" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}" class="goal-chart-target"></line>`;
  return html`<svg class="goal-chart" viewBox="0 0 300 76" preserveAspectRatio="none" role="img" aria-label="${label}">${raw(goal)}<polyline points="${line}" class="goal-chart-line"></polyline></svg>`;
}

const sortedLog = (log) => Object.entries(log ?? {}).sort(([a], [b]) => a.localeCompare(b));

/* ----- Body weight ----- */

/** Today's marks as toggle buttons: trained, alcohol, sick. */
export const MARK_LABELS = () => ({ trained: t('Trained', 'Trainiert'), alcohol: t('Alcohol', 'Alkohol'), sick: t('Sick', 'Krank') });
export const MARK_ICONS = { trained: 'dumbbell', alcohol: 'glass', sick: 'thermo' };
/** The marks shown, always in this order, left to right, wherever they appear. Alcohol only when switched on in the settings. */
export const markOrder = () => preferences().fitnessAlcohol ? ['alcohol', 'sick', 'trained'] : ['sick', 'trained'];

/**
 * The three marks in fixed slots of equal size (an empty slot keeps its place). `numbers` shows the count in each badge;
 * otherwise only more than one training is marked (x2, x3). `wrap` puts the slots into their own grid for use in a table cell.
 */
export function markSlots(values, numbers = false, wrap = false) {
  const slots = markOrder().map((mark) => {
    const value = values[mark];
    if (!value) return '<span class="mark-slot"></span>';
    const text = numbers ? String(value) : mark === 'trained' && value > 1 ? '×' + value : '';
    return html`<span class="mark-slot"><span class="mark-badge" data-mark="${mark}" title="${MARK_LABELS()[mark]}">${raw(icon(MARK_ICONS[mark]))}${text}<span class="sr-only">${MARK_LABELS()[mark]}</span></span></span>`;
  }).join('');
  return wrap ? '<span class="mark-slots">' + slots + '</span>' : slots;
}

function markChips(data) {
  const marks = marksOf(data.fitness, data.today);
  const labels = MARK_LABELS();
  return html`<div class="mark-chips" role="group" aria-label="${t('Today', 'Heute')}">${raw(markOrder().map((mark) => html`<button type="button" class="mark-chip" data-mark="${mark}" data-action="fitness-mark" aria-pressed="${Boolean(marks[mark])}"${raw(mark === 'trained' ? ' title="' + t('Tap again for a second or third training', 'Nochmal tippen für ein zweites oder drittes Training') + '"' : '')}>${raw(icon(MARK_ICONS[mark]))}${labels[mark]}${raw(mark === 'trained' && marks.trained > 1 ? '<span class="mark-count">×' + marks.trained + '</span>' : '')}</button>`).join(''))}</div>`;
}

/**
 * The way from the start to the target as one bar. The milestones sit on it as stations at their real position
 * (reached ones green, the current one ringed), each with its value, so they clearly belong to the goal.
 */
function goalTrack(goal, format, kind = 'goal', unit = '', number = formatDecimal) {
  // Steps are collected from nothing since the goal's start.
  const from = goal.fitnessSource?.type === 'steps' ? 0 : goal.startValue ?? (goal.direction === 'decrease' ? goal.progress : 0);
  const span = goal.target - from;
  const position = (value) => span === 0 ? 100 : Math.min(100, Math.max(0, (value - from) / span * 100));
  const milestones = goal.milestones ?? [];
  const current = goal.activeMilestone?.index;
  const bound = goal.direction === 'decrease' ? '≤ ' : '≥ ';
  // Stations that lie close together alternate between a label below and above the track, so no two numbers touch.
  const placed = milestones.map((milestone, index) => ({ milestone, index, at: position(milestone.target) })).sort((x, y) => x.at - y.at);
  // Longer numbers need more room (in percent of the track) before the next one may follow on the same line.
  const gap = Math.max(13, 4 + 3.4 * Math.max(...milestones.map((milestone) => number(milestone.target).length), number(goal.target).length));
  const lastAt = [-100, -100];
  for (const station of placed) {
    station.lane = station.at - lastAt[0] >= gap ? 0 : station.at - lastAt[1] >= gap ? 1 : 0;
    lastAt[station.lane] = station.at;
  }
  const upper = placed.some(({ lane }) => lane === 1);
  // One geometry for everything on the track: a point at `at` percent sits between the centre of the start point and the end.
  const along = (at) => `calc(var(--track-start) / 2 + (100% - var(--track-start)) * ${(at / 100).toFixed(4)})`;
  const stations = placed.map(({ milestone, index, at, lane }) => {
    const state = milestone.reachedOn ? 'reached' : index === current ? 'current' : 'ahead';
    return html`<span class="goal-station" data-state="${state}" data-lane="${lane}" style="left:${along(at)}" title="${bound + format(milestone.target)}">
        <span class="goal-dot">${raw(milestone.reachedOn ? icon('check') : '')}</span><span class="goal-station-label">${number(milestone.target)}</span></span>`;
  }).join('');
  const status = levelSwitch({ kind, id: goal.id, milestones, active: goal.activeMilestone, final: goal.target, unit: unit ? ' ' + unit : '',
    decrease: goal.direction === 'decrease', routine: kind === 'routine' });
  return html`<div class="goal-track-wrap">
    <div class="goal-track${upper ? ' has-upper' : ''}" role="img" aria-label="${t('Progress for ', 'Fortschritt für ') + goal.title + ': ' + Math.round(goal.ratio * 100) + ' %'}">
      <span class="goal-track-fill" style="width:calc(var(--track-start) + (100% - var(--track-start)) * ${(position(goal.progress) / 100).toFixed(4)})"></span>
      <span class="goal-station start" style="left:${along(0)}"><span class="goal-station-label">${number(from)}</span></span>
      ${raw(stations)}
      <span class="goal-station finish" data-state="${position(goal.progress) >= 100 ? 'reached' : current === undefined ? 'current' : 'ahead'}" style="left:${along(100)}"><span class="goal-dot">${raw(icon('flag'))}</span><span class="goal-station-label">${number(goal.target)}</span></span>
    </div>${raw(status)}</div>`;
}

/** A goal that follows a fitness value: title, values, buttons to edit it or open its menu, and its track. */
function goalPanel(goal, format, kind = 'goal', shortFormat = format, unit = 'kg', number = formatDecimal, note = '') {
  return html`<li class="goal-panel">
      <div class="goal-panel-head"><span class="goal-panel-title">${raw(icon('goal'))}${goal.title}</span><span class="goal-panel-values">${shortFormat(goal.progress)} <span class="hint">→</span> ${shortFormat(goal.currentTarget ?? goal.target)}</span>
        <span class="row-tools"><button type="button" class="icon-button" data-action="edit" data-kind="${kind}" data-id="${goal.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + goal.title}" title="${t('Edit', 'Bearbeiten')}">${raw(icon('edit'))}</button>
        <button type="button" class="icon-button" data-action="menu" data-kind="${kind}" data-id="${goal.id}" aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + goal.title}" title="${t('Postpone, delete …', 'Verschieben, löschen …')}">${raw(icon('more'))}</button></span></div>
      ${raw(goalTrack(goal, format, kind, unit, number))}${raw(note ? html`<p class="hint goal-pace">${note}</p>` : '')}</li>`;
}

/** Goals that follow the body weight, with a button for a new one; the import file input lives here too. */
function goalsCard(data) {
  const hasOpen = Boolean(openWeightGoal(data.goals));
  const rows = data.goals.filter((goal) => goal.fitnessSource?.type === 'bodyweight').map((goal) => goalPanel(goal, bodyKilograms, 'goal', bodyKilograms, 'kg', formatWeight)).join('');
  return html`<section class="card fitness-card" id="fitness-goals">
    ${raw(cardHead({ tone: 'fitness', iconName: 'goal', title: t('Weight goals', 'Körpergewichtsziele'), tools: html`
      <button type="button" class="button secondary small" data-action="fitness-goal" data-source="bodyweight"${raw(hasOpen ? ' disabled title="' + t('There is already an open weight goal', 'Es gibt schon ein offenes Körpergewichtsziel') + '"' : '')}>${raw(icon('plus'))}${t('Set a goal', 'Ziel festlegen')}</button>` }))}
    ${raw(rows ? '<ul class="weight-list goals">' + rows + '</ul>' : html`<p class="hint">${t('A goal that follows your body weight updates itself with every weight you log.', 'Ein Ziel, das deinem Körpergewicht folgt, aktualisiert sich mit jedem eingetragenen Wert.')}</p>`)}
  </section>`;
}

/**
 * How many steps a day (on average, from today to the target date) a one-time goal on the total needs; empty without a
 * target date, when it is reached, when the date has passed or for a goal on the best day.
 */
function stepsNote(goal, today) {
  const since = goal.start ? t(goal.start > today ? 'Counts from ' : 'Counted since ', goal.start > today ? 'Zählt ab ' : 'Gezählt seit ') + formatDate(goal.start) : '';
  return [since, stepsPace(goal, today)].filter(Boolean).join(' · ');
}

function stepsPace(goal, today) {
  if (goal.fitnessSource?.metric === 'best' || !goal.date || goal.date < today) return '';
  const remaining = (goal.currentTarget ?? goal.target) - goal.progress;
  if (remaining <= 0) return '';
  const days = dayNumber(goal.date) - dayNumber(goal.start > today ? goal.start : today) + 1;
  return t('To reach it by ' + formatDate(goal.date) + ': about ' + formatDecimal(Math.ceil(remaining / days)) + ' steps a day (' + days + (days === 1 ? ' day' : ' days') + ' left).',
    'Bis ' + formatDate(goal.date) + ' nötig: durchschnittlich ' + formatDecimal(Math.ceil(remaining / days)) + ' Schritte pro Tag (noch ' + days + (days === 1 ? ' Tag' : ' Tage') + ').');
}

/** The step goals in their own box: the daily target (a routine) and one-time goals, each in its own group. */
function stepsGoalsCard(data) {
  const routine = stepsRoutine(data);
  const steps = (value) => formatDecimal(value) + ' ' + t('steps', 'Schritte');
  const today = data.fitness.steps[data.today] ?? 0;
  const dailyTarget = routine ? Math.round(routine.measurement.target / 1000) : 0;
  // The level that applies today (the final target is the end of the track).
  const currentTarget = routine ? Math.round((routine.schedule.target ?? routine.measurement.target) / 1000) : 0;
  const daily = routine ? goalPanel({
    id: routine.id, title: routine.title, direction: 'increase', startValue: 0, target: dailyTarget, currentTarget, progress: today, ratio: Math.min(1, today / dailyTarget),
    milestones: routine.milestones ?? [], activeMilestone: routine.schedule.activeMilestone ?? undefined
  }, steps, 'routine', formatDecimal, t('steps', 'Schritte')) : '';
  const goals = data.goals.filter((goal) => goal.fitnessSource?.type === 'steps').map((goal) => goalPanel(goal, steps, 'goal', formatDecimal, t('steps', 'Schritte'), formatDecimal, stepsNote(goal, data.today))).join('');
  const group = (title, hint, rows) => html`<h3 class="goal-group">${title}</h3>${raw(rows ? '<ul class="weight-list goals">' + rows + '</ul>' : html`<p class="hint">${hint}</p>`)}`;
  return html`<section class="card fitness-card" id="fitness-steps-goals">
    ${raw(cardHead({ tone: 'fitness', iconName: 'goal', title: t('Step goals', 'Schrittziele'), tools: html`
      <div class="button-row">${raw(routine ? '' : html`<button type="button" class="button secondary small" data-action="fitness-steps-routine">${raw(icon('plus'))}${t('Daily target', 'Tagesziel')}</button>`)}
        <button type="button" class="button secondary small" data-action="fitness-steps-goal">${raw(icon('plus'))}${t('One-time goal', 'Einmaliges Ziel')}</button></div>` }))}
    ${raw(group(t('Every day (routine)', 'Jeden Tag (Routine)'), t('How many steps do you want to reach every day? A daily target is a routine that follows your steps.', 'Wie viele Schritte willst du jeden Tag erreichen? Ein Tagesziel ist eine Routine, die deinen Schritten folgt.'), daily))}
    ${raw(group(t('One-time goal', 'Einmaliges Ziel'), t('E.g. 1,000,000 steps in total. A goal adds up your steps from its start date.', 'Z. B. 1.000.000 Schritte insgesamt. Ein Ziel zählt deine Schritte ab seinem Startdatum zusammen.'), goals))}
  </section>`;
}

/** The way to the training plans, right under the day's entries. (The statistics open from the last days.) */
function plansLink(data) {
  const { plans } = data.fitness;
  const days = plans.reduce((sum, plan) => sum + plan.days.length, 0);
  return html`<button type="button" class="fitness-link" data-action="fitness-plans">${raw(icon('dumbbell'))}<span><strong>${t('Training plans', 'Trainingspläne')}</strong>
      <span class="hint">${plans.length ? plans.length + ' ' + (plans.length === 1 ? t('plan', 'Plan') : t('plans', 'Pläne')) + ' · ' + days + ' ' + (days === 1 ? t('training day', 'Trainingstag') : t('training days', 'Trainingstage')) : t('Create a plan or start from a template', 'Plan erstellen oder mit einer Vorlage starten')}</span></span>${raw(icon('chevron'))}</button>`;
}

/* ----- Training plans ----- */

function exerciseRow(plan, day, exercise) {
  const key = exercise.id;
  const open = fitnessView.expanded === key;
  const ids = html` data-plan="${plan.id}" data-day="${day.id}" data-exercise="${exercise.id}"`;
  const unitLabel = unitName(exercise.unit);
  const history = lineChart(sortedLog(exercise.log).slice(-12), t('Progress of ', 'Verlauf: ') + exercise.name);
  const form = open ? html`<form autocomplete="off" class="exercise-form" data-fitness-form="exercise"${raw(ids)}>
      <label class="field">${t('Weight in kg', 'Gewicht in kg')}<input name="weight" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${formatDecimal(exercise.weight)}" required></label>
      <label class="field">${unitLabel}<input name="reps" type="number" min="1" max="${EXERCISE_UNITS[exercise.unit]}" step="1" inputmode="numeric" value="${exercise.reps}" required></label>
      <button type="submit" class="button primary small">${t('Save', 'Speichern')}</button>
      ${raw(history)}
      <p class="hint">${exercise.weight > 0 ? t('Goals from this exercise follow its weight.', 'Ziele aus dieser Übung folgen ihrem Gewicht.') :
        t('Without a weight, goals from this exercise follow this number.', 'Ohne Gewicht folgen Ziele aus dieser Übung dieser Zahl.')}</p>
    </form>` : '';
  const button = (action, symbol, label) => html`<button type="button" class="icon-button" data-action="${action}"${raw(ids)} aria-label="${label + ': ' + exercise.name}" title="${label}">${raw(icon(symbol))}</button>`;
  return html`<li class="exercise${raw(open ? ' is-open' : '')}">
    <div class="exercise-main"><span class="exercise-name">${exercise.name}</span><span class="row-text">${exerciseSummary(exercise)}</span></div>
    <div class="exercise-actions">${raw(button('fitness-expand', 'edit', t('Adjust values', 'Werte anpassen')))}${raw(button('fitness-exercise-goal', 'goal', t('Create a goal', 'Ziel erstellen')))}${raw(button('fitness-exercise-routine', 'routine', t('Create a routine', 'Routine erstellen')))}</div>
    ${raw(form)}
  </li>`;
}

function trainingDay(data, plan, day) {
  const done = (data.fitness.sessions[data.today] ?? []).includes(day.id);
  const weekdays = day.weekdays?.length ? day.weekdays.length === 7 ? t('Every day', 'Jeden Tag') :
    orderedWeekdays(preferences().weekStart).filter((weekday) => day.weekdays.includes(weekday)).map((weekday) => weekdayName(weekday)).join(', ') : t('No fixed days', 'Keine festen Tage');
  const ids = html` data-plan="${plan.id}" data-day="${day.id}"`;
  return html`<section class="training-day${raw(done ? ' is-done' : '')}">
    <header class="training-head">
      <div class="training-title"><h3>${day.name}</h3><span class="row-text">${weekdays}</span></div>
      <div class="training-actions">
        <button type="button" class="button small ${done ? 'primary' : 'secondary'}" data-action="fitness-session"${raw(ids)} data-done="${!done}" aria-pressed="${done}">${raw(icon('check'))}${done ? t('Done today', 'Heute erledigt') : t('Done today?', 'Heute erledigt?')}</button>
        <button type="button" class="button ghost small" data-action="fitness-day-routine"${raw(ids)} title="${t('Create a routine for this training day', 'Routine für diesen Trainingstag erstellen')}">${raw(icon('routine'))}${t('Routine', 'Routine')}</button>
      </div>
    </header>
    ${raw(day.exercises.length ? '<ul class="exercise-list">' + day.exercises.map((exercise) => exerciseRow(plan, day, exercise)).join('') + '</ul>' :
      html`<p class="hint">${t('No exercises yet. Edit the plan to add some.', 'Noch keine Übungen. Bearbeite den Plan, um welche hinzuzufügen.')}</p>`)}
  </section>`;
}

function planCard(data, plan) {
  return html`<section class="card fitness-card plan-card">
    ${raw(cardHead({ tone: 'fitness', iconName: 'dumbbell', title: plan.name, tools: html`
      <button type="button" class="button secondary small" data-action="fitness-plan-edit" data-id="${plan.id}">${raw(icon('edit'))}${t('Edit', 'Bearbeiten')}</button>` }))}
    <div class="training-days">${raw(plan.days.map((day) => trainingDay(data, plan, day)).join(''))}</div>
  </section>`;
}

/** Ready-made plans to start from; the names follow the language in use. */
export function presetPlans() {
  const exercise = (name, sets, reps, weight = 0, unit = 'reps') => ({ name, sets, reps, weight, unit });
  return [
    { name: t('Full body, 3 days', 'Ganzkörper, 3 Tage'), days: [
      { name: t('Day A', 'Tag A'), weekdays: [1], exercises: [exercise(t('Squats', 'Kniebeugen'), 3, 10, 40), exercise(t('Bench press', 'Bankdrücken'), 3, 8, 40), exercise(t('Rowing', 'Rudern'), 3, 10, 30), exercise(t('Plank', 'Unterarmstütz'), 3, 30, 0, 'seconds')] },
      { name: t('Day B', 'Tag B'), weekdays: [3], exercises: [exercise(t('Deadlift', 'Kreuzheben'), 3, 6, 50), exercise(t('Shoulder press', 'Schulterdrücken'), 3, 8, 20), exercise(t('Lat pulldown', 'Latziehen'), 3, 10, 40), exercise(t('Lunges', 'Ausfallschritte'), 3, 10, 0)] },
      { name: t('Day C', 'Tag C'), weekdays: [5], exercises: [exercise(t('Leg press', 'Beinpresse'), 3, 12, 80), exercise(t('Incline press', 'Schrägbankdrücken'), 3, 8, 30), exercise(t('Pull-ups', 'Klimmzüge'), 3, 6, 0), exercise(t('Crunches', 'Crunches'), 3, 15, 0)] }
    ] },
    { name: t('Push / Pull / Legs', 'Push / Pull / Beine'), days: [
      { name: 'Push', weekdays: [1, 4], exercises: [exercise(t('Bench press', 'Bankdrücken'), 4, 8, 50), exercise(t('Shoulder press', 'Schulterdrücken'), 3, 10, 20), exercise(t('Triceps dips', 'Dips'), 3, 10, 0)] },
      { name: 'Pull', weekdays: [2, 5], exercises: [exercise(t('Pull-ups', 'Klimmzüge'), 4, 6, 0), exercise(t('Rowing', 'Rudern'), 3, 10, 40), exercise(t('Biceps curls', 'Bizepscurls'), 3, 12, 12)] },
      { name: t('Legs', 'Beine'), weekdays: [3, 6], exercises: [exercise(t('Squats', 'Kniebeugen'), 4, 8, 60), exercise(t('Romanian deadlift', 'Rumänisches Kreuzheben'), 3, 10, 50), exercise(t('Calf raises', 'Wadenheben'), 3, 15, 0)] }
    ] },
    { name: t('Home workout', 'Training zu Hause'), days: [
      { name: t('Upper body', 'Oberkörper'), weekdays: [1, 4], exercises: [exercise(t('Push-ups', 'Liegestütze'), 3, 15, 0), exercise(t('Pike push-ups', 'Pike-Liegestütze'), 3, 8, 0), exercise(t('Plank', 'Unterarmstütz'), 3, 40, 0, 'seconds')] },
      { name: t('Lower body & core', 'Beine & Rumpf'), weekdays: [2, 5], exercises: [exercise(t('Squats', 'Kniebeugen'), 4, 20, 0), exercise(t('Lunges', 'Ausfallschritte'), 3, 12, 0), exercise(t('Glute bridges', 'Beckenheben'), 3, 15, 0), exercise(t('Mountain climbers', 'Bergsteiger'), 3, 30, 0, 'seconds')] }
    ] }
  ];
}

function emptyPlans() {
  const presets = presetPlans().map((plan, index) => html`<button type="button" class="preset" data-action="fitness-preset" data-preset="${index}">
      <strong>${plan.name}</strong><span class="hint">${plan.days.map((day) => day.name).join(' · ')}</span></button>`).join('');
  return html`<section class="card fitness-card">
    ${raw(cardHead({ tone: 'fitness', iconName: 'dumbbell', title: t('Training plan', 'Trainingsplan') }))}
    <p class="hint">${t('Build your own plan or start from a template and adjust it.', 'Erstelle deinen eigenen Plan oder starte mit einer Vorlage und passe sie an.')}</p>
    <div class="presets">${raw(presets)}</div>
    <button type="button" class="button primary" data-action="fitness-plan-new">${raw(icon('plus'))}${t('Create my own plan', 'Eigenen Plan erstellen')}</button>
  </section>`;
}

/* ----- Page and Today ----- */

/** Everything for today in one place: weight, trained / alcohol / sick, and the training days planned for today. */
function todayEntryCard(data, title = t('Today', 'Heute')) {
  const { weights } = data.fitness;
  const latest = latestWeight(weights);
  const todayValue = weights[data.today];
  const days = trainingToday(data);
  const plans = days.map(({ plan, day, done }) => html`<button type="button" class="button small ${done ? 'primary' : 'secondary'}" data-action="fitness-session" data-plan="${plan.id}" data-day="${day.id}" data-done="${!done}" aria-pressed="${done}">${raw(icon('check'))}${day.name}${raw(done ? '' : '<span class="hint"> · ' + escapeHtml(plan.name) + '</span>')}</button>`).join('');
  return html`<section class="card fitness-card today-entry" id="fitness-today">
    ${raw(cardHead({ tone: 'fitness', iconName: 'today', title, note: html`<span class="row-text">${formatDate(data.today)}</span>` }))}
    <div class="today-entry-grid">
      <form autocomplete="off" class="weight-form" data-fitness-form="weight">
        <label class="field">${t('Weight in kg', 'Körpergewicht in kg')}<input name="weight" data-saved-value="${todayValue === undefined ? '' : formatWeight(todayValue)}" type="text" inputmode="decimal" pattern="${WEIGHT_PATTERN}" value="${todayValue === undefined ? '' : formatWeight(todayValue)}" placeholder="${latest ? formatWeight(latest.weight) : t('e.g. 80.50', 'z. B. 80,50')}" required autocomplete="off" enterkeyhint="done"></label>
        ${raw(saveControls())}
      </form>
      ${raw(stepsForm(data))}
      <div class="today-marks"><span class="label">${t('Mark today', 'Heute markieren')}</span>${raw(markChips(data))}</div>
    </div>
    ${raw(plans ? html`<div class="today-plans"><span class="label">${t('Training planned today', 'Heute geplantes Training')}</span><div class="button-row">${raw(plans)}</div></div>` : '')}
  </section>`;
}

/** The save button of a field in the Today card (off until the value differs from the saved one) and the place for a message about a refused value. */
const saveControls = () => html`<button type="submit" class="icon-button solid" aria-label="${t('Save', 'Speichern')}" title="${t('Save', 'Speichern')}" disabled>${raw(icon('check'))}</button><span class="save-note" role="status"></span>`;

/** Today's steps; they save by themselves, like the weight. */
function stepsForm(data) {
  const today = data.fitness.steps[data.today];
  return html`<form autocomplete="off" class="weight-form steps-form" data-fitness-form="steps">
    <label class="field">${t('Steps', 'Schritte')}<input name="steps" data-saved-value="${today === undefined ? '' : today}" type="text" inputmode="numeric" pattern="[0-9]{1,6}" value="${today === undefined ? '' : today}" placeholder="${t('e.g. 8000', 'z. B. 8000')}" autocomplete="off" enterkeyhint="done"></label>
    ${raw(saveControls())}
  </form>`;
}

/** 6400 → "6,4k", 850 → "850": short enough for the narrowest phones. */
const compactSteps = (value) => value >= 1000 ? formatDecimal(Math.round(value / 100) / 10) + 'k' : String(value);

/** The routine for the daily step target (amounts in thousandths); it follows the steps of Fitness. */
export function stepsRoutinePrefill(data) {
  return { title: t('Walk 10,000 steps', '10.000 Schritte gehen'), start: data.today, every: 1, unit: 'days',
    measurement: { target: 10_000_000, step: 500_000, unit: t('steps', 'Schritte'), amount: 0 }, fitnessSource: { type: 'steps' } };
}

/** A goal that follows the steps: the total of the steps since its start, today unless changed. */
export function stepsGoalPrefill(data) {
  const value = stepsProgress(data.fitness.steps, 'total', data.today);
  return { title: t('Collect steps', 'Schritte sammeln'), start: data.today, direction: 'increase', progress: value, startValue: 0, target: 1_000_000,
    unit: t('steps', 'Schritte'), step: 1000, fitnessSource: { type: 'steps', metric: 'total' } };
}

/** The last seven days at a glance (read-only; corrections happen in the detail view). */
function lastDaysCard(data) {
  const { rows: days, average, change, stepsAverage, reached, trainings, alcohol, sick } = lastDays(data);
  const rows = days.map(({ date, value, delta, steps: walked, marks: set }, index) => {
    const badges = markSlots(set, false, true);
    const weekday = weekdayOf(date);
    return html`<tr${raw(index === 0 ? ' class="is-today"' : '')}><td><span class="wd-weekday">${weekday}</span> ${Number(date.slice(8)) + '.'}</td><td class="num">${raw(value === undefined ? '–' : '<strong>' + escapeHtml(formatWeight(value)) + '<span class="unit"> kg</span></strong>')}</td>
      <td class="num" data-direction="${delta === null ? 'same' : trendOf(delta)}">${delta === null ? '–' : signedDecimal(delta, 2, true)}</td><td class="num">${raw(walked === undefined ? '–' : '<span class="long">' + escapeHtml(formatDecimal(walked)) + '</span><span class="short">' + escapeHtml(compactSteps(walked)) + '</span>')}</td><td class="wd-marks">${raw(badges)}</td></tr>`;
  }).join('');
  return html`<section class="card fitness-card last-days">
    ${raw(cardHead({ tone: 'fitness', iconName: 'clock', title: t('Last 7 days', 'Letzte 7 Tage'), tools: html`
      <button type="button" class="button secondary small" data-action="fitness-details">${raw(icon('gauge'))}${t('Statistics', 'Statistiken')}</button>` }))}
    <div class="stat-chips">
      ${raw(average === null ? '' : statChip('Ø ' + t('weight', 'Körpergewicht'), bodyKilograms(average)))}
      ${raw(change === null ? '' : statChip(t('Change', 'Änderung'), signedDecimal(change, 2, true) + ' kg'))}
      ${raw(stepsAverage === null ? '' : statChip('Ø ' + t('steps', 'Schritte'), formatDecimal(Math.round(stepsAverage))))}
      ${raw(reached === null ? '' : statChip(t('Step target', 'Schrittziel'), reached + '/7'))}
      ${raw(statChip(MARK_LABELS().trained, String(trainings)))}${raw(preferences().fitnessAlcohol ? statChip(MARK_LABELS().alcohol, String(alcohol)) : '')}${raw(statChip(MARK_LABELS().sick, String(sick)))}
    </div>
    <table class="wd-table last-days-table"><thead><tr><th>${t('Day', 'Tag')}</th><th class="num">${t('Weight', 'Körper\u00adgewicht')}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num">${t('Steps', 'Schritte')}</th><th>${t('Marks', 'Markiert')}</th></tr></thead><tbody>${raw(rows)}</tbody></table>
    <button type="button" class="add-row" data-action="fitness-day-add">${raw(icon('plus'))}${t('Add or correct a day', 'Tag nachtragen oder ändern')}</button>
  </section>`;
}

/** The body of the training plans view (a dialog): every plan, or the templates to start from. */
export function plansBody(snapshot) {
  const data = fitnessData(snapshot);
  const plans = data.fitness.plans;
  const newButton = plans.length ? html`<div class="toolbar-line"><button type="button" class="button secondary small" data-action="fitness-plan-new">${raw(icon('plus'))}${t('New plan', 'Neuer Plan')}</button></div>` : '';
  return plans.length ? plans.map((plan) => planCard(data, plan)).join('') + newButton : emptyPlans();
}

export const FITNESS_TABS = ['today', 'goals'];

/** Fitness in two parts, switched by a bar that stays at the top: today with the last 7 days, and the goals. */
/**
 * How many goals of the Goals tab moved on (another level, or reached) since the tab was last open on this
 * device; with `looking` they all count as seen. A new goal counts only once it changes.
 */
function seeGoals(data, looking) {
  const routine = stepsRoutine(data);
  const shown = [...data.goals.filter((goal) => ['bodyweight', 'steps'].includes(goal.fitnessSource?.type)), ...(routine ? [routine] : [])];
  const seen = remembered('goalsSeen', {});
  const now = Object.fromEntries(shown.map((entry) => [entry.id, (entry.milestones ?? []).filter(({ reachedOn }) => reachedOn).length + (entry.status === 'done' && entry !== routine ? ':done' : '')]));
  const changed = shown.filter(({ id }) => id in seen && seen[id] !== now[id]).length;
  const next = looking ? now : { ...now, ...Object.fromEntries(Object.entries(seen).filter(([id]) => id in now)) };
  if (JSON.stringify(next) !== JSON.stringify(seen)) remember('goalsSeen', next);
  return looking ? 0 : changed;
}

export function fitnessPage(snapshot, tab = 'today') {
  const data = fitnessData(snapshot);
  const names = { today: t('Progress', 'Verlauf'), goals: t('Goals', 'Ziele') };
  const shown = FITNESS_TABS.includes(tab) ? tab : 'today';
  const changed = seeGoals(data, shown === 'goals');
  const badge = (key) => key === 'goals' && changed ? html`<span class="count" title="${t('Changed since you last looked', 'Geändert, seit du zuletzt nachgesehen hast')}">${changed}</span>` : '';
  const bar = areaBar(segmented({ label: 'Fitness', action: 'fitness-tab', key: 'tab', active: shown, className: 'plan-switch',
    options: FITNESS_TABS.map((key) => [key, names[key], badge(key)]) }));
  const body = shown === 'today' ? todayEntryCard(data) + lastDaysCard(data) + plansLink(data) : goalsCard(data) + stepsGoalsCard(data);
  return bar + body;
}

/** One line per training day planned for today, on Today. */
export function trainingTodayCard(snapshot) {
  const data = fitnessData(snapshot);
  const days = trainingToday(data);
  if (!days.length) return '';
  const rows = days.map(({ plan, day, done }) => html`<li class="row${raw(done ? ' is-done' : '')}">
      <button type="button" class="check${raw(done ? ' is-done' : '')}" data-action="fitness-session" data-plan="${plan.id}" data-day="${day.id}" data-done="${!done}" aria-pressed="${done}" aria-label="${t('Training done: ', 'Training erledigt: ') + day.name}">${raw(icon('check'))}</button>
      <div class="row-body"><span class="entry-title">${day.name}</span>
        <div class="row-meta"><span class="kind-icon fitness">${raw(icon('dumbbell'))}</span><span class="row-text">${t('Training', 'Training') + ' · ' + plan.name}</span></div></div>
      <a class="link" href="#fitness">${t('Open', 'Öffnen')}</a>
    </li>`).join('');
  return html`<section class="card today-section" data-tone="fitness" aria-label="${t('Training today', 'Training heute')}"><ul class="rows">${raw(rows)}</ul></section>`;
}

/* ----- Starting values for the editors ----- */

const roundToStep = (value, step) => Math.round(value / step) * step;
const exerciseNotes = (day) => day.exercises.map((exercise) => exercise.name + ': ' + exerciseSummary(exercise)).join('\n').slice(0, 1000);

/** A goal that follows the body weight: down by 5 kg from now (or up if no weight is known). */
export function weightGoalPrefill(data) {
  const latest = latestWeight(data.fitness.weights)?.weight;
  const start = latest ?? 80;
  return { title: t('Reach my target weight', 'Wunschgewicht erreichen'), direction: 'decrease', progress: start, startValue: start,
    target: Math.max(10, Math.round((start - 5) * 10) / 10), unit: 'kg', step: 0.5, fitnessSource: { type: 'bodyweight' } };
}

/** A goal that follows one exercise: more weight, or more repetitions/seconds for body-weight exercises. */
export function exerciseGoalPrefill(exercise) {
  const metric = exerciseMetric(exercise);
  const value = exerciseValue(exercise);
  // How much more a new goal asks for, and in which steps it is ticked.
  const [more, stepBy] = { reps: [5, 1], seconds: [15, 5], minutes: [5, 1], meters: [500, 100] }[exercise.unit];
  const target = metric === 'weight' ? roundToStep(value + Math.max(5, value * 0.15), 2.5) : value + more;
  const unit = metric === 'weight' ? 'kg' : unitSign(exercise.unit);
  return { title: exercise.name + ': ' + formatDecimal(target) + ' ' + unit, direction: 'increase', progress: value, target,
    unit, step: metric === 'weight' ? 2.5 : stepBy, fitnessSource: { type: 'exercise', id: exercise.id, metric } };
}

const weeklyOn = (day) => day.weekdays?.length ? { weekdays: day.weekdays, every: 1, unit: 'days' } : { every: 1, unit: 'days' };

/** A routine for a training day on its weekdays; the exercises go into the notes. */
export function dayRoutinePrefill(plan, day, today) {
  return { title: t('Training: ', 'Training: ') + day.name, start: today, ...weeklyOn(day), notes: exerciseNotes(day) };
}

/** A routine that tracks the sets × repetitions of an exercise each day (amounts in thousandths). */
export function exerciseRoutinePrefill(exercise, day, today) {
  const total = exercise.sets * exercise.reps;
  const unit = unitSign(exercise.unit);
  return { title: exercise.name, start: today, ...weeklyOn(day),
    measurement: { target: total * 1000, step: exercise.reps * 1000, unit, amount: 0 }, notes: exerciseSummary(exercise) };
}
