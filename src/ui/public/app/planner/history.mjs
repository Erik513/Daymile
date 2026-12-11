/** History views: recent routine dates, amounts over time, goal progress and the weekly review. */
import { followsFitness, loggedDates, marksOf, trainingCount, weekStartOf } from '../../../../model/fitness/fitness.mjs';
import { routineHistory } from '../../../../model/routines/history.mjs';
import { addDays } from '../../../../model/calendar.mjs';
import { flag, formatAmount, formatDate, formatDecimal, html, raw, signedDecimal, statChip, formatWeight } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { remember, remembered } from '../core/remember.mjs';

const STATE_LABELS = () => ({
  done: t('done', 'erledigt'), partial: t('partly done', 'teilweise'), missed: t('missed', 'verpasst'),
  open: t('still open', 'noch offen'), unknown: t('before recording began', 'vor Beginn der Aufzeichnung')
});

function routineStats(routine, history) {
  const counted = history.filter(({ state }) => state !== 'open' && state !== 'unknown');
  const done = counted.filter(({ state }) => state === 'done').length;
  let streak = 0;
  for (const { state } of history) {
    if (state === 'open') continue;
    if (state !== 'done') break;
    streak++;
  }
  const stats = [
    html`<span class="stat-chip"><strong>${streak}</strong> ${t('in a row', 'in Folge')}</span>`,
    counted.length ? html`<span class="stat-chip"><strong>${done}/${counted.length}</strong> ${t('done', 'erledigt')} (${Math.round(done / counted.length * 100)} %)</span>` : ''
  ];
  if (routine.measurement) {
    const logged = history.filter(({ state }) => state !== 'unknown' && state !== 'open');
    if (logged.length) {
      const average = logged.reduce((sum, { value }) => sum + value, 0) / logged.length;
      stats.push(html`<span class="stat-chip">Ø <strong>${formatAmount(Math.round(average), routine.measurement.unit)}</strong></span>`);
    }
  }
  return stats.join('');
}

/** The last dates of a routine as coloured squares (oldest left) plus streak, rate, average and an amount chart. */
export function routineHistorySection(routine, today) {
  const history = routineHistory(routine, today, 14);
  if (!history.length) return '';
  const labels = STATE_LABELS();
  const squares = [...history].reverse().map(({ date, state, value }) => {
    const amount = routine.measurement && value ? ' · ' + formatAmount(value, routine.measurement.unit) : '';
    return html`<span class="history-day" data-state="${state}" title="${formatDate(date) + ': ' + labels[state] + amount}"></span>`;
  }).join('');
  return html`<section class="action-section">
    <h3>${raw(icon('clock'))}${t('History', 'Verlauf')}</h3>
    <div class="history-days" role="img" aria-label="${t('Last dates', 'Letzte Termine')}">${raw(squares)}</div>
    <div class="history-legend">${raw(['done', 'partial', 'missed', 'unknown'].map((state) => html`<span><i class="history-day" data-state="${state}"></i>${labels[state]}</span>`).join(''))}</div>
    <div class="stat-chips">${raw(routineStats(routine, history))}</div>
    ${raw(routine.measurement ? amountSection(routine, today) : '')}
  </section>`;
}

/**
 * Add or correct what was forgotten: for a routine an earlier day (ticked, or its amount), for a goal
 * the value on a date, for a task the day it was done.
 */
export function correctSection(kind, entry, today) {
  if (!['task', 'routine', 'goal'].includes(kind) || (kind === 'routine' && entry.fitnessSource) || entry.linkedRoutineId || (kind === 'goal' && entry.fitnessSource)) return '';
  const latest = kind === 'routine' ? addDays(today, -1) : today;
  if (kind === 'routine' && latest < entry.start) return '';
  const unit = kind === 'goal' ? entry.unit : entry.measurement?.unit;
  const label = kind === 'task' ? t('Done on', 'Erledigt am') : t('Date', 'Datum');
  const value = kind === 'task' ? '' : kind === 'routine' && !entry.measurement ?
    html`<label class="field">${t('Done', 'Erledigt')}<span class="past-check"><input type="checkbox" name="value" checked></span></label>` :
    html`<label class="field">${(kind === 'goal' ? t('Value', 'Stand') : t('Amount', 'Menge')) + (unit ? ' (' + unit + ')' : '')}<input name="value" type="text" inputmode="decimal" autocomplete="off" required></label>`;
  return html`<form autocomplete="off" class="action-section" data-form="past">
    <h3>${raw(icon('edit'))}${t('Add or correct', 'Nachtragen & korrigieren')}</h3>
    <div class="past-fields"><label class="field">${label}<input name="date" type="date" required max="${latest}" value="${kind === 'task' ? entry.completedOn ?? latest : latest}"${raw(kind === 'routine' ? ' min="' + entry.start + '"' : '')}></label>${raw(value)}</div>
    <button type="submit" class="button secondary">${t('Save', 'Speichern')}</button>
  </form>`;
}

/* ----- Amounts over time ----- */

/** How many dates the amount chart shows. */
const AMOUNT_RANGES = [7, 30];
let amountRange = remembered('amountRange', 7);
export const setAmountRange = (range) => {
  if (!AMOUNT_RANGES.includes(range)) return;
  amountRange = range;
  remember('amountRange', range);
};

/**
 * One bar from left to right: the amount so far, a mark for the target and a mark for the value before, for comparison.
 * Amounts are in thousandths (as stored); `target` and `previous` may be missing.
 */
function comparisonBar({ value, target, previous, previousLabel, unit = '' }) {
  const top = Math.max(value, target ?? 0, previous ?? 0, 1) * 1.04;
  const at = (amount) => (amount / top * 100).toFixed(1) + '%';
  const reached = Boolean(target) && value >= target;
  return html`<div class="compare-bar" role="img" aria-label="${formatAmount(value, unit)}">
    <div class="compare-track"><span class="compare-fill" data-reached="${reached}" style="width: ${at(value)}"></span>${raw(target ? html`<span class="compare-mark target" style="left: ${at(target)}"></span>` : '')}${raw(previous !== undefined ? html`<span class="compare-mark previous" style="left: ${at(previous)}"></span>` : '')}</div>
    <div class="compare-legend"><strong>${formatAmount(value, unit)}</strong>${raw(target ? html`<span class="target">${t('Target', 'Ziel')} ${formatAmount(target, unit)}</span>` : '')}${raw(previous !== undefined ? html`<span class="previous">${previousLabel} ${formatAmount(previous, unit)}</span>` : '')}</div>
  </div>`;
}

/** The comparison bar of a routine with an amount: the newest occurrence against its target and the one before. */
export function amountBar(routine, today) {
  const [current, ...earlier] = routineHistory(routine, today, 6);
  if (!current) return '';
  const previous = earlier.find(({ state }) => state !== 'unknown');
  const label = previous && previous.date === addDays(today, -1) ? t('Yesterday', 'Gestern') : previous ? formatDate(previous.date) : '';
  return comparisonBar({ value: current.value, target: current.target, previous: previous?.value, previousLabel: label, unit: routine.measurement.unit });
}

/** What the colours of the amount bars mean. */
const amountLegend = () => html`<div class="amount-legend"><span data-state="done">${t('Target reached', 'Ziel erreicht')}</span><span data-state="partial">${t('Below target', 'Unter dem Ziel')}</span><span data-state="missed">${t('Nothing logged', 'Nichts erfasst')}</span><span class="line">${t('Dashed: target', 'Gestrichelt: Ziel')}</span></div>`;

/** Bars of the amount logged on each date, with the target as a dashed line. `compact` is the small version for folded details. */
function amountChart(routine, today, range = amountRange) {
  if (!routine.measurement) return '';
  const bars = routineHistory(routine, today, range).filter(({ state }) => state !== 'unknown').reverse();
  if (!bars.length) return '';
  const { unit } = routine.measurement;
  // The dashed line is the target of the newest bar (a milestone's amount while one is active).
  const target = bars.at(-1).target;
  const max = Math.max(target, ...bars.map(({ value }) => value)) || 1;
  const slot = 300 / bars.length;
  // A few days must not become fat blocks: a bar is at most 18 wide (of 300).
  const width = Math.min(18, Math.max(2, slot * 0.68));
  const height = 84;
  const y = (value) => height - 3 - (value / max) * (height - 8);
  const rects = bars.map(({ date, value, state }, index) => html`<rect x="${(index * slot + (slot - width) / 2).toFixed(1)}" y="${Math.min(y(value), height - 5).toFixed(1)}" width="${width.toFixed(1)}" height="${Math.max(value || state === 'missed' ? 2 : 0, height - 3 - y(value)).toFixed(1)}" rx="1.5" data-state="${state}"><title>${formatDate(date) + ': ' + formatAmount(value, unit)}</title></rect>`).join('');
  return html`<svg class="amount-chart" viewBox="0 0 300 ${height}" preserveAspectRatio="none" role="img" aria-label="${t('Amount per date', 'Menge pro Termin')}">
    <line x1="0" x2="300" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}" class="amount-chart-target"></line>${raw(rects)}</svg>${raw(amountLegend())}`;
}

function amountSection(routine, today) {
  const dates = routineHistory(routine, today, amountRange).filter(({ state }) => state !== 'unknown');
  if (!dates.length) return '';
  const counted = dates.filter(({ state }) => state !== 'open');
  const { unit } = routine.measurement;
  const total = counted.reduce((sum, { value }) => sum + value, 0);
  const best = counted.reduce((top, entry) => entry.value > top.value ? entry : top, { value: 0 });
  const hit = counted.filter(({ state }) => state === 'done').length;
  const range = (days) => html`<button type="button" data-history-range="${days}" aria-pressed="${amountRange === days}">${t('Last ' + days, 'Letzte ' + days)}</button>`;
  const chips = counted.length ? statChip(t('Total', 'Summe'), formatAmount(total, unit)) + statChip('Ø', formatAmount(Math.round(total / counted.length), unit)) +
    statChip(t('Best', 'Bester Wert'), formatAmount(best.value, unit)) + statChip(t('Target reached', 'Ziel erreicht'), hit + '/' + counted.length) : '';
  return html`<div class="amount-block">
    <div class="amount-head"><h4>${t('Amount per date', 'Menge pro Termin')}</h4><div class="segmented small" role="group" aria-label="${t('Range', 'Zeitraum')}">${raw(AMOUNT_RANGES.map(range).join(''))}</div></div>
    ${raw(amountChart(routine, today))}
    <div class="amount-dates"><span>${formatDate(dates.at(-1).date)}</span><span>${formatDate(dates[0].date)}</span></div>
    <div class="stat-chips">${raw(chips)}</div>
  </div>`;
}

/** A small line chart of the goal value over the logged days. */
export function goalHistorySection(goal) {
  const points = Object.entries(goal.log ?? {}).sort(([a], [b]) => a.localeCompare(b)).slice(-30);
  if (points.length < 2) {
    return html`<section class="action-section"><h3>${raw(icon('clock'))}${t('History', 'Verlauf')}</h3>
      <p class="hint">${t('The history grows with every new value you enter.', 'Der Verlauf wächst mit jedem neuen Wert, den du einträgst.')}</p></section>`;
  }
  const values = points.map(([, value]) => value);
  // The target that applies now (a level, or the final target).
  const target = goal.currentTarget ?? goal.target;
  const low = Math.min(...values, goal.direction === 'decrease' ? target : 0);
  const high = Math.max(...values, goal.direction === 'decrease' ? Math.max(...values) : target);
  const span = high - low || 1;
  const x = (index) => (index / (points.length - 1)) * 300;
  const y = (value) => 70 - ((value - low) / span) * 64;
  const line = points.map(([, value], index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const targetY = y(target).toFixed(1);
  const change = values.at(-1) - values[0];
  const unit = goal.unit ? ' ' + goal.unit : '';
  const number = goal.fitnessSource?.type === 'bodyweight' ? formatWeight : formatDecimal;
  return html`<section class="action-section">
    <h3>${raw(icon('clock'))}${t('History', 'Verlauf')}</h3>
    <svg class="goal-chart" viewBox="0 0 300 76" preserveAspectRatio="none" role="img" aria-label="${t('Progress over time', 'Fortschritt über die Zeit')}">
      <line x1="0" x2="300" y1="${targetY}" y2="${targetY}" class="goal-chart-target"></line>
      <polyline points="${line}" class="goal-chart-line"></polyline>
    </svg>
    <div class="stat-chips">
      <span class="stat-chip">${t('Since ', 'Seit ') + formatDate(points[0][0])}: <strong>${(change > 0 ? '+' : '') + number(change) + unit}</strong></span>
      <span class="stat-chip">${t('Target', 'Ziel')}: <strong>${number(target) + unit}</strong></span>
    </div>
  </section>`;
}

/* ----- Weekly review ----- */

const inRange = (date, from, to) => Boolean(date) && date >= from && date <= to;
/** The last logged value on or before `date`. */
const valueOn = (log, date) => {
  const day = Object.keys(log ?? {}).filter((key) => key <= date).sort().at(-1);
  return day === undefined ? undefined : log[day];
};

/** What happened in the week `offset` weeks before the current one: tasks, routines, goals, trainings and weight. */
export function weekReview(data, offset = 0) {
  const from = addDays(weekStartOf(data.today, preferences().weekStart), offset * 7);
  const to = addDays(from, 6);
  const upto = to > data.today ? data.today : to;
  const tasks = data.tasks.filter(({ completedOn }) => inRange(completedOn, from, upto));
  const routines = data.routines.filter((routine) => !followsFitness('routine', routine)).map((routine) => ({
    routine,
    dates: routineHistory(routine, data.today, 120).filter(({ date, state }) => inRange(date, from, upto) && state !== 'unknown' && state !== 'open').reverse()
  })).filter(({ dates }) => dates.length)
    .map((entry) => ({ ...entry, done: entry.dates.filter(({ state }) => state === 'done').length }))
    .map((entry) => ({ ...entry, ratio: entry.done / entry.dates.length }));
  const total = routines.reduce((sum, { dates }) => sum + dates.length, 0);
  const kept = routines.reduce((sum, { done }) => sum + done, 0);
  const rate = total ? Math.round(kept / total * 100) + ' %' : '–';
  const best = [...routines].sort((a, b) => b.ratio - a.ratio || b.dates.length - a.dates.length)[0];
  const worst = [...routines].sort((a, b) => a.ratio - b.ratio || b.dates.length - a.dates.length)[0];
  const goals = data.goals.filter((goal) => !followsFitness('goal', goal)).map((goal) => ({ goal, before: valueOn(goal.log, addDays(from, -1)), after: valueOn(goal.log, upto) }))
    .filter(({ before, after }) => after !== undefined && before !== after);
  const trainings = data.fitness ? trainingCount(data.fitness, loggedDates(data.fitness).filter((date) => inRange(date, from, upto))) : 0;
  const sickDays = data.fitness ? loggedDates(data.fitness).filter((date) => inRange(date, from, upto) && marksOf(data.fitness, date).sick).length : 0;
  const weights = data.fitness?.weights ?? {};
  const loggedInWeek = Object.keys(weights).filter((date) => inRange(date, from, upto)).sort();
  const weightBefore = valueOn(weights, addDays(from, -1)) ?? weights[loggedInWeek[0]];
  const weightChange = loggedInWeek.length && weightBefore !== undefined ? weights[loggedInWeek.at(-1)] - weightBefore : null;

  const label = offset === 0 ? t('This week', 'Diese Woche') : offset === -1 ? t('Last week', 'Letzte Woche') : formatDate(from) + ' – ' + formatDate(to);
  const nav = (step, symbol, name, disabled) => html`<button type="button" class="icon-button" data-action="review-week" data-offset="${offset + step}" aria-label="${name}"${flag('disabled', disabled)}>${raw(icon(symbol))}</button>`;
  const chip = (strong, text) => html`<span class="stat-chip"><strong>${strong}</strong> ${text}</span>`;
  const strip = (dates) => dates.map(({ date, state }) => html`<span class="history-day" data-state="${state}" title="${formatDate(date)}"></span>`).join('');
  const rows = [...routines].sort((a, b) => a.ratio - b.ratio).slice(0, 12).map(({ routine, dates, done }) => {
    const sum = routine.measurement ? ' · Σ ' + formatAmount(dates.reduce((all, { value }) => all + value, 0), routine.measurement.unit) : '';
    return html`<li class="review-row"><span class="review-title">${routine.title}</span><span class="history-days compact">${raw(strip(dates))}</span><span class="review-count">${done + '/' + dates.length + sum}</span></li>`;
  }).join('');
  const goalRows = goals.slice(0, 5).map(({ goal, before, after }) => html`<li class="review-row"><span class="review-title">${goal.title}</span>
      <span class="review-count">${formatDecimal(after) + (goal.unit ? ' ' + goal.unit : '')} (${before === undefined ? t('new', 'neu') : signedDecimal(after - before, 3)})</span></li>`).join('');
  const taskRows = [...tasks].sort((a, b) => a.completedOn.localeCompare(b.completedOn) || a.title.localeCompare(b.title)).slice(0, 8).map((task) => html`<li class="review-row"><span class="review-title">${task.title}</span><span class="review-count">${formatDate(task.completedOn)}</span></li>`).join('');
  const highlight = (symbol, text, entry) => html`<p>${raw(icon(symbol))}<span>${text}<strong>${entry.routine.title}</strong> (${entry.done + '/' + entry.dates.length})</span></p>`;
  const highlights = best && routines.length > 1 ? highlight('sparkle', t('Strongest: ', 'Am besten: '), best) +
    (worst.ratio < 1 && worst !== best ? highlight('flag', t('Needs attention: ', 'Mehr Aufmerksamkeit: '), worst) : '') : '';
  const empty = !tasks.length && !total && !goals.length && !trainings && !sickDays && weightChange === null;
  const section = (title, list) => list ? html`<h3 class="subhead">${title}</h3><ul class="review-list">${raw(list)}</ul>` : '';
  return html`<section class="card week-review">
    <header class="review-head"><h2>${t('Weekly review', 'Wochenrückblick')}</h2>
      <div class="review-nav">${raw(nav(-1, 'left', t('Previous week', 'Vorherige Woche'), offset <= -12))}<span>${label}</span>${raw(nav(1, 'right', t('Next week', 'Nächste Woche'), offset >= 0))}</div></header>
    <div class="stat-chips">
      ${raw(chip(String(tasks.length), tasks.length === 1 ? t('task done', 'Aufgabe erledigt') : t('tasks done', 'Aufgaben erledigt')))}
      ${raw(chip(kept + '/' + total, t('routine dates kept', 'Routinen-Termine eingehalten') + ' (' + rate + ')'))}
      ${raw(trainings ? chip(String(trainings), trainings === 1 ? t('training', 'Training') : t('trainings', 'Trainings')) : '')}
      ${raw(sickDays ? chip(String(sickDays), sickDays === 1 ? t('sick day', 'Krankheitstag') : t('sick days', 'Krankheitstage')) : '')}
      ${raw(weightChange === null ? '' : chip(signedDecimal(weightChange, 2, true) + ' kg', t('body weight', 'Körpergewicht')))}
    </div>
    ${raw(empty ? html`<p class="hint">${t('Nothing was recorded in this week.', 'In dieser Woche wurde nichts erfasst.')}</p>` : '')}
    ${raw(highlights ? '<div class="review-highlights">' + highlights + '</div>' : '')}
    ${raw(section(t('Routines', 'Routinen'), rows))}
    ${raw(section(t('Goals', 'Ziele'), goalRows))}
    ${raw(section(t('Finished tasks', 'Erledigte Aufgaben'), taskRows))}
  </section>`;
}
