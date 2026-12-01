/**
 * Fitness area: body weight, training plans and the starting values for the
 * routines and goals that can be created from them. Pure rendering; the clicks
 * are handled in app.mjs (they need the editors, which this module must not import).
 */
import { exerciseMetric, exerciseValue, latestWeight, weekStartOf } from '../../../model/fitness.mjs';
import { addDaysTo, formatDate, formatDecimal, html, orderedWeekdays, raw, weekdayName } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';

/** UI-only state of the page. */
export const fitnessView = { expanded: undefined, /** Days of body weight shown in the chart (0 = everything). */ range: 90 };
const WEIGHT_RANGES = [90, 365, 0];

const isoWeekday = (date) => ((Math.floor(Date.parse(date + 'T00:00:00Z') / 86_400_000) + 3) % 7 + 7) % 7 + 1;
const dayKey = (planId, dayId) => planId + '/' + dayId;

/** Kilograms with the locale's decimal separator, e.g. "82,4 kg". */
export const kilograms = (value) => formatDecimal(value) + ' kg';

/** "3 × 8 · 60 kg" or "3 × 30 s" */
export function exerciseSummary(exercise) {
  const amount = exercise.reps + (exercise.unit === 'seconds' ? ' ' + t('s', 's') : '');
  return exercise.sets + ' × ' + amount + (exercise.weight > 0 ? ' · ' + kilograms(exercise.weight) : '');
}

/* ----- Numbers for the header, the week and Today ----- */

/** Trainings done this week and planned for it (a day with weekdays counts once per weekday). */
export function fitnessWeek(data) {
  const { plans, sessions } = data.fitness;
  const from = weekStartOf(data.today, preferences().weekStart);
  const to = addDaysTo(from, 6);
  const planned = plans.reduce((sum, plan) => sum + plan.days.reduce((days, day) => days + (day.weekdays?.length || 1), 0), 0);
  let done = 0;
  for (const [date, ids] of Object.entries(sessions)) if (date >= from && date <= to) done += ids.length;
  return { done: Math.min(done, planned), total: planned, sessions: done };
}

/** Training days planned for today, with whether each is done. */
export function trainingToday(data) {
  const weekday = isoWeekday(data.today);
  const done = new Set(data.fitness.sessions[data.today] ?? []);
  return data.fitness.plans.flatMap((plan) => plan.days.filter((day) => day.weekdays?.includes(weekday))
    .map((day) => ({ plan, day, done: done.has(day.id) })));
}

function lastSession(data) {
  const date = Object.keys(data.fitness.sessions).sort().at(-1);
  if (!date) return null;
  const [dayId] = data.fitness.sessions[date];
  const day = data.fitness.plans.flatMap((plan) => plan.days).find(({ id }) => id === dayId);
  return { date, name: day?.name ?? '' };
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

/** At most `max` points: neighbouring values are averaged so long histories stay readable. */
function downsample(points, max) {
  if (points.length <= max) return points;
  const size = Math.ceil(points.length / max);
  const result = [];
  for (let start = 0; start < points.length; start += size) {
    const bucket = points.slice(start, start + size);
    result.push([bucket.at(-1)[0], bucket.reduce((sum, [, value]) => sum + value, 0) / bucket.length]);
  }
  return result;
}

const sortedLog = (log) => Object.entries(log ?? {}).sort(([a], [b]) => a.localeCompare(b));

/* ----- Body weight ----- */

function weightCard(data) {
  const { weights } = data.fitness;
  const points = sortedLog(weights);
  const latest = latestWeight(weights);
  const todayValue = weights[data.today];
  const since = addDaysTo(data.today, -30);
  const base = points.find(([date]) => date >= since && date !== latest?.date);
  const change = latest && base ? latest.weight - base[1] : null;
  const followers = data.goals.filter((goal) => goal.fitnessSource?.type === 'bodyweight');
  const changeText = change === null ? '' : html`<span class="weight-change" data-direction="${Math.sign(change)}">${(change > 0 ? '+' : change < 0 ? '−' : '±') + kilograms(Math.abs(Math.round(change * 10) / 10))} ${t('in 30 days', 'in 30 Tagen')}</span>`;
  const shown = fitnessView.range ? points.filter(([date]) => date >= addDaysTo(data.today, -fitnessView.range)) : points;
  const values = shown.map(([, value]) => value);
  const facts = values.length > 1 ? html`<div class="stat-chips">
      <span class="stat-chip">${t('Lowest', 'Niedrigster')}: <strong>${kilograms(Math.min(...values))}</strong></span>
      <span class="stat-chip">${t('Highest', 'Höchster')}: <strong>${kilograms(Math.max(...values))}</strong></span>
      <span class="stat-chip">Ø <strong>${kilograms(Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10)}</strong></span></div>` : '';
  // The list only shows the latest entries; correcting or deleting happens in the detail view.
  const recent = [...points].reverse().slice(0, 5).map(([date, value]) => html`<li><span>${formatDate(date)}</span><strong>${kilograms(value)}</strong>
</li>`).join('');
  const goals = followers.map((goal) => html`<li><span class="linked-source">${raw(icon('goal'))}${goal.title}</span><span>${kilograms(goal.progress) + ' → ' + kilograms(goal.target)}</span></li>`).join('');
  return html`<section class="card fitness-card" id="fitness-weight">
    <header class="card-head"><div class="card-title"><span class="tile-icon fitness">${raw(icon('scale'))}</span><h2>${t('Body weight', 'Körpergewicht')}</h2></div>
      <div class="card-tools"><button type="button" class="button ghost small" data-action="fitness-weight-import" title="${t('Import weights from a text or CSV file, e.g. a list you kept elsewhere', 'Gewichte aus einer Text- oder CSV-Datei importieren, z. B. aus einer eigenen Liste')}">${raw(icon('upload'))}${t('Import', 'Importieren')}</button>
        <button type="button" class="button secondary small" data-action="fitness-goal" data-source="bodyweight">${raw(icon('goal'))}${t('Set a goal', 'Ziel festlegen')}</button>
        <input type="file" id="weight-import-file" accept=".csv,.txt,text/csv,text/plain" hidden></div></header>
    <div class="weight-now">
      <strong class="weight-value">${latest ? kilograms(latest.weight) : '–'}</strong>
      ${raw(changeText)}
      ${raw(latest ? html`<span class="row-text">${t('Logged ', 'Eingetragen ') + formatDate(latest.date)}</span>` : '')}
    </div>
    ${raw(points.length > 1 ? html`<div class="segmented small range-switch" role="group" aria-label="${t('Range', 'Zeitraum')}">${raw(WEIGHT_RANGES.map((range) => html`<button type="button" data-action="fitness-range" data-range="${range}" aria-pressed="${fitnessView.range === range}">${range === 90 ? t('3 months', '3 Monate') : range === 365 ? t('1 year', '1 Jahr') : t('All', 'Alles')}</button>`).join(''))}</div>` : '')}
    ${raw(lineChart(downsample(shown, 120), t('Body weight over time', 'Körpergewicht im Verlauf')))}
    ${raw(facts)}
    <form class="weight-form" data-fitness-form="weight">
      <label class="field">${todayValue === undefined ? t('Today’s weight in kg', 'Heutiges Gewicht in kg') : t('Today’s weight in kg (logged)', 'Heutiges Gewicht in kg (eingetragen)')}<input name="weight" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="${todayValue === undefined ? '' : formatDecimal(todayValue)}" placeholder="${latest ? formatDecimal(latest.weight) : t('e.g. 80.5', 'z. B. 80,5')}" required autocomplete="off"></label>
      <button type="submit" class="button primary">${raw(icon(todayValue === undefined ? 'plus' : 'check'))}${todayValue === undefined ? t('Log today', 'Heute eintragen') : t('Save change', 'Änderung speichern')}</button>
    </form>
    ${raw(recent ? '<ul class="weight-list">' + recent + '</ul>' : html`<p class="hint">${t('Log your weight to see how it develops. Goals can follow it automatically.', 'Trage dein Gewicht ein, um den Verlauf zu sehen. Ziele können ihm automatisch folgen.')}</p>`)}
    ${raw(points.length ? html`<button type="button" class="button secondary" data-action="fitness-weight-details">${raw(icon('gauge'))}${t('All values & statistics', 'Alle Werte & Statistik')}</button>` : '')}
    ${raw(goals ? html`<h3 class="subhead">${t('Goals following your weight', 'Ziele, die deinem Gewicht folgen')}</h3><ul class="weight-list goals">${raw(goals)}</ul>` : '')}
  </section>`;
}

/* ----- Training plans ----- */

function exerciseRow(plan, day, exercise) {
  const key = exercise.id;
  const open = fitnessView.expanded === key;
  const ids = html` data-plan="${plan.id}" data-day="${day.id}" data-exercise="${exercise.id}"`;
  const unitLabel = exercise.unit === 'seconds' ? t('Seconds', 'Sekunden') : t('Repetitions', 'Wiederholungen');
  const history = lineChart(sortedLog(exercise.log).slice(-12), t('Progress of ', 'Verlauf: ') + exercise.name);
  const form = open ? html`<form class="exercise-form" data-fitness-form="exercise"${raw(ids)}>
      <label class="field">${t('Weight in kg', 'Gewicht in kg')}<input name="weight" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="${formatDecimal(exercise.weight)}" required></label>
      <label class="field">${unitLabel}<input name="reps" type="number" min="1" max="${exercise.unit === 'seconds' ? 3600 : 1000}" step="1" inputmode="numeric" value="${exercise.reps}" required></label>
      <button type="submit" class="button primary small">${t('Save', 'Speichern')}</button>
      ${raw(history)}
      <p class="hint">${exercise.weight > 0 ? t('Goals from this exercise follow its weight.', 'Ziele aus dieser Übung folgen ihrem Gewicht.') :
        t('Without a weight, goals from this exercise follow the ', 'Ohne Gewicht folgen Ziele aus dieser Übung den ') + (exercise.unit === 'seconds' ? t('seconds.', 'Sekunden.') : t('repetitions.', 'Wiederholungen.'))}</p>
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
    <header class="card-head"><div class="card-title"><span class="tile-icon fitness">${raw(icon('dumbbell'))}</span><h2>${plan.name}</h2></div>
      <button type="button" class="button secondary small" data-action="fitness-plan-edit" data-id="${plan.id}">${raw(icon('edit'))}${t('Edit', 'Bearbeiten')}</button></header>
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
    <header class="card-head"><div class="card-title"><span class="tile-icon fitness">${raw(icon('dumbbell'))}</span><h2>${t('Training plan', 'Trainingsplan')}</h2></div></header>
    <p class="hint">${t('Build your own plan or start from a template and adjust it.', 'Erstelle deinen eigenen Plan oder starte mit einer Vorlage und passe sie an.')}</p>
    <div class="presets">${raw(presets)}</div>
    <button type="button" class="button primary" data-action="fitness-plan-new">${raw(icon('plus'))}${t('Create my own plan', 'Eigenen Plan erstellen')}</button>
  </section>`;
}

/* ----- Page and Today ----- */

function summary(data) {
  const week = fitnessWeek(data);
  const last = lastSession(data);
  const chip = (strong, text) => html`<span class="stat-chip"><strong>${strong}</strong> ${text}</span>`;
  return html`<section class="card week-summary"><h2>${t('This week', 'Diese Woche')}</h2><div class="stat-chips">
    ${raw(week.total ? chip(week.sessions + '/' + week.total, t('trainings', 'Trainings')) : chip(String(week.sessions), t('trainings', 'Trainings')))}
    ${raw(last ? chip(formatDate(last.date), t('last training', 'letztes Training') + (last.name ? ' · ' + last.name : '')) : '')}
  </div></section>`;
}

export function fitnessPage(data) {
  const plans = data.fitness.plans;
  const newButton = plans.length ? html`<div class="toolbar-line"><button type="button" class="button secondary small" data-action="fitness-plan-new">${raw(icon('plus'))}${t('New plan', 'Neuer Plan')}</button></div>` : '';
  return summary(data) + html`<div class="columns fitness-columns">
    <div class="stack">${raw(weightCard(data))}</div>
    <div class="stack">${raw(plans.length ? plans.map((plan) => planCard(data, plan)).join('') + newButton : emptyPlans())}</div>
  </div>`;
}

/** A compact card on Today with the training days planned for today. */
export function trainingTodayCard(data) {
  const days = trainingToday(data);
  if (!days.length) return '';
  const rows = days.map(({ plan, day, done }) => html`<li class="row${raw(done ? ' is-done' : '')}">
      <button type="button" class="check${raw(done ? ' is-done' : '')}" data-action="fitness-session" data-plan="${plan.id}" data-day="${day.id}" data-done="${!done}" aria-pressed="${done}" aria-label="${t('Training done: ', 'Training erledigt: ') + day.name}"><span class="check-box">${raw(done ? icon('check') : '')}</span></button>
      <div class="row-body"><span class="entry-title">${day.name}</span>
        <div class="row-meta"><span class="kind-icon fitness">${raw(icon('dumbbell'))}</span><span class="row-text">${plan.name + ' · ' + day.exercises.length + ' ' + (day.exercises.length === 1 ? t('exercise', 'Übung') : t('exercises', 'Übungen'))}</span></div></div>
      <a class="link" href="#fitness">${t('Open', 'Öffnen')}</a>
    </li>`).join('');
  return html`<section class="card today-section" data-tone="fitness">
    <header class="section-title"><span class="tone-dot"></span><h2>${t('Training today', 'Training heute')}</h2></header>
    <ul class="rows">${raw(rows)}</ul>
  </section>`;
}

/* ----- Starting values for the editors ----- */

const roundTo = (value, step) => Math.round(value / step) * step;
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
  const seconds = exercise.unit === 'seconds';
  const target = metric === 'weight' ? roundTo(value + Math.max(5, value * 0.15), 2.5) : value + (seconds ? 15 : 5);
  const unit = metric === 'weight' ? 'kg' : seconds ? t('s', 's') : t('reps', 'Wdh.');
  return { title: exercise.name + ': ' + formatDecimal(target) + ' ' + unit, direction: 'increase', progress: value, target,
    unit, step: metric === 'weight' ? 2.5 : seconds ? 5 : 1, fitnessSource: { type: 'exercise', id: exercise.id, metric } };
}

const weeklyOn = (day) => day.weekdays?.length ? { weekdays: day.weekdays, every: 1, unit: 'days' } : { every: 1, unit: 'days' };

/** A routine for a training day on its weekdays; the exercises go into the notes. */
export function dayRoutinePrefill(plan, day, today) {
  return { title: t('Training: ', 'Training: ') + day.name, start: today, ...weeklyOn(day), notes: exerciseNotes(day) };
}

/** A routine that tracks the sets × repetitions of an exercise each day (amounts in thousandths). */
export function exerciseRoutinePrefill(exercise, day, today) {
  const total = exercise.sets * exercise.reps;
  const unit = exercise.unit === 'seconds' ? t('s', 's') : t('reps', 'Wdh.');
  return { title: exercise.name, start: today, ...weeklyOn(day),
    measurement: { target: total * 1000, step: exercise.reps * 1000, unit, amount: 0 }, notes: exerciseSummary(exercise) };
}
