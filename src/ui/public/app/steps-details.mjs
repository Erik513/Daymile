/**
 * Steps as shown in the detail view: figures, charts and every day per month. The view around them (range,
 * folding, tables, input) is in fitness-details.mjs and the same as for the body weight.
 */
import { addDays, daysBetween } from '../../../model/calendar.mjs';
import { axisTicks, lastDays, loggingStreak, monthlySummary, movingAverage, summary, weekdayDeviation, weeklySummary, weightSeries } from '../../../model/weight-stats.mjs';
import { chartFrame, deviationChart, empty, MARGIN, monthName, shortDay, shortMonth, verticalScale, xLabels, yAxis, dayActions, dayLabel, editActions } from './chart-parts.mjs';
import { fitnessData, stepsTargetOn } from './fitness.mjs';
import { escapeHtml, formatDate, formatDecimal, html, raw, signedDecimal, trendOf, weekdayName } from './format.mjs';
import { t } from './i18n.mjs';
import { preferences } from './preferences.mjs';
import { store } from './store.mjs';

const count = (value) => formatDecimal(Math.round(value));

/* ----- Data for the chosen range ----- */

function dataset(range) {
  const data = fitnessData(store.data);
  const all = weightSeries(data.fitness.steps);
  return {
    range, data, all, points: lastDays(all, data.today, range),
    average: new Map(movingAverage(all, 7).map(({ date, value }) => [date, value])),
    // The target of a day is the milestone that was active then; `target` is today's.
    targetOn: (date) => stepsTargetOn(data, date),
    target: stepsTargetOn(data, data.today)
  };
}

/* ----- Figures ----- */

const cell = (label, value, note = '') =>
  html`<div class="stat-cell"><span class="stat-label">${label}</span><strong>${value}</strong>${raw(note ? '<span class="stat-note">' + escapeHtml(note) + '</span>' : '')}</div>`;

function figures({ data, all, points, target, targetOn }) {
  const stats = summary(points);
  const cells = [];
  let headline = t('no steps in this range', 'keine Schritte in diesem Zeitraum');
  if (stats) {
    const total = points.reduce((sum, { value }) => sum + value, 0);
    const reached = target ? points.filter(({ date, value }) => value >= targetOn(date)).length : 0;
    headline = 'Ø ' + count(stats.average) + ' · ' + t('best ', 'Bestwert ') + count(stats.max.value);
    cells.push(
      cell(t('Average', 'Durchschnitt'), count(stats.average), t('median ', 'Median ') + count(stats.median) + ' · ± ' + count(stats.deviation)),
      cell(t('Best day', 'Bester Tag'), count(stats.max.value), shortDay(stats.max.date)),
      cell(t('Lowest day', 'Schwächster Tag'), count(stats.min.value), shortDay(stats.min.date)),
      cell(t('Total', 'Summe'), count(total), points.length + ' ' + t('days', 'Tage') + ' · ' + count(total / Math.max(1, stats.span) * 7) + ' ' + t('per week', 'pro Woche')),
      cell(t('Logged', 'Eingetragen'), String(stats.count), Math.round(stats.coverage * 100) + ' % ' + t('of ', 'von ') + stats.span + ' ' + t('days', 'Tagen') + ' · ' + t('streak ', 'Serie ') + loggingStreak(data.fitness.steps, data.today))
    );
    if (target) cells.push(cell(t('Target reached', 'Ziel erreicht'), reached + ' / ' + stats.count, t('target now ', 'Ziel jetzt ') + count(target) + ' · ' + Math.round(reached / stats.count * 100) + ' % ' + t('(each day against its level then)', '(jeder Tag gegen seine damalige Stufe)')));
  }
  return { headline, cells };
}

/* ----- Charts ----- */

/** Ticks from zero up to a little above the highest value or target. */
const stepTicks = (high) => axisTicks(0, Math.max(high, 1) * 1.12);

const targetLine = (frame, y, target) => target ?
  `<line class="target-line" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/>` +
  `<text class="chart-label target-label" x="${frame.width - MARGIN.right}" y="${(y(target) - 4).toFixed(1)}" text-anchor="end">${escapeHtml(t('Target ', 'Ziel ') + count(target))}</text>` : '';

/** One bar per day with the 7-day average as a line and the target as a dashed line. */
function dailyChart(width, { points, average, target, targetOn }) {
  if (points.length < 2) return empty(t('Needs steps from at least two days.', 'Braucht Schritte von mindestens zwei Tagen.'));
  const frame = chartFrame(width, 240);
  const { ticks, min, max } = stepTicks(Math.max(target, ...points.map(({ value }) => value)));
  const y = verticalScale(frame, min, max);
  const first = points[0].date;
  const span = daysBetween(first, points.at(-1).date) + 1;
  const slot = frame.innerWidth / span;
  const x = (date) => MARGIN.left + slot * (daysBetween(first, date) + 0.5);
  const barWidth = Math.min(18, Math.max(1.5, slot * 0.7));
  const bars = points.map(({ date, value }) => `<g class="day-bar" data-reached="${!target || value >= targetOn(date)}"><title>${escapeHtml(formatDate(date) + ': ' + count(value) + (target ? ' (' + Math.round(value / targetOn(date) * 100) + ' % ' + t('of ', 'von ') + count(targetOn(date)) + ')' : ''))}</title>` +
    `<rect x="${(x(date) - barWidth / 2).toFixed(1)}" y="${y(value).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(1, y(min) - y(value)).toFixed(1)}" rx="1.5"/></g>`).join('');
  const line = points.map(({ date }) => x(date).toFixed(1) + ',' + y(average.get(date)).toFixed(1)).join(' ');
  const levels = Array.from({ length: span }, (_, index) => [MARGIN.left + slot * index, MARGIN.left + slot * (index + 1), y(targetOn(addDays(first, index)))]);
  const targetSteps = target ? `<polyline class="target-line" points="${levels.map(([from, to, level]) => from.toFixed(1) + ',' + level.toFixed(1) + ' ' + to.toFixed(1) + ',' + level.toFixed(1)).join(' ')}"/>` +
    `<text class="chart-label target-label" x="${frame.width - MARGIN.right}" y="${(levels.at(-1)[2] - 4).toFixed(1)}" text-anchor="end">${escapeHtml(t('Target ', 'Ziel ') + count(target))}</text>` : '';
  const labels = points.filter((_, index) => index % Math.max(1, Math.round(points.length / 8)) === 0).map(({ date }) => ({ x: x(date), label: shortDay(date) }));
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Steps per day', 'Schritte pro Tag')}">
    ${raw(yAxis(frame, ticks, y))}${raw(xLabels(frame, labels, 56))}${raw(bars)}<polyline class="avg-line" points="${line}"/>${raw(targetSteps)}</svg>`;
}

/** Bars of an average per period (weeks or months) with the value on top where there is room. */
function averageChart(width, items, { target, minGap, ariaLabel }) {
  if (items.length < 2) return empty(t('Needs steps from at least two periods.', 'Braucht Schritte aus mindestens zwei Zeiträumen.'));
  const frame = chartFrame(width, 220);
  const { ticks, min, max } = stepTicks(Math.max(target, ...items.map(({ value }) => value)));
  const y = verticalScale(frame, min, max);
  const slot = frame.innerWidth / items.length;
  const barWidth = Math.min(34, Math.max(3, slot * 0.62));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const bars = items.map((item, index) => `<g class="day-bar" data-reached="${!target || item.value >= target}"><title>${escapeHtml(item.title)}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${y(item.value).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(2, y(min) - y(item.value)).toFixed(1)}" rx="3"/>` +
    (slot >= 40 ? `<text class="chart-value" x="${centre(index).toFixed(1)}" y="${Math.max(13, y(item.value) - 6).toFixed(1)}" text-anchor="middle">${escapeHtml(count(item.value))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${ariaLabel}">
    ${raw(yAxis(frame, ticks, y))}${raw(xLabels(frame, items.map((item, index) => ({ x: centre(index), label: item.label })), minGap))}${raw(bars)}${raw(targetLine(frame, y, target))}</svg>`;
}

const weekChart = (width, { points, target }) => averageChart(width, weeklySummary(points, preferences().weekStart).map((week) => ({
  label: shortDay(week.from), value: week.average, title: t('Week of ', 'Woche ab ') + formatDate(week.from) + ': Ø ' + count(week.average) + ' (' + week.count + ')'
})), { target, minGap: 52, ariaLabel: t('Average steps per week', 'Durchschnittliche Schritte pro Woche') });

const monthChart = (width, { points, target }) => averageChart(width, monthlySummary(points).map((month) => ({
  label: shortMonth(month.month), value: month.average, title: monthName(month.month) + ': Ø ' + count(month.average) + ' (' + month.count + ')'
})), { target, minGap: 46, ariaLabel: t('Average steps per month', 'Durchschnittliche Schritte pro Monat') });

function weekdayChart(width, { points }) {
  const days = weekdayDeviation(points).filter((day) => day.count > 0);
  if (days.length < 3 || points.length < 14) return empty(t('Needs at least two weeks of steps.', 'Braucht mindestens zwei Wochen Schritte.'));
  // More steps are good: the colours are the other way round than for the weight.
  return deviationChart(width, days.map((day) => ({ label: weekdayName(day.weekday), value: day.deviation,
    title: weekdayName(day.weekday, 'long') + ': Ø ' + count(day.average) + ' (' + day.count + ')' })),
    { height: 200, valueLabels: true, minGap: 30, ariaLabel: t('Steps by weekday', 'Schritte nach Wochentag'), format: (value) => signedDecimal(value, 0), tone: (value) => trendOf(-value) });
}

const charts = () => [
  ['daily', t('Development', 'Verlauf'), t('One bar per day, the line is the average of the last 7 days. Bars below the target are paler.', 'Ein Balken pro Tag, die Linie ist der Durchschnitt der letzten 7 Tage. Balken unter dem Ziel sind heller.'), dailyChart],
  ['months', t('Months', 'Monate'), t('The average per day in each month.', 'Der Durchschnitt pro Tag in jedem Monat.'), monthChart],
  ['weeks', t('Weeks', 'Wochen'), t('The average per day in each week.', 'Der Durchschnitt pro Tag in jeder Woche.'), weekChart],
  ['weekdays', t('By weekday', 'Nach Wochentag'), t('How far the average of each weekday lies from your overall average.', 'Wie weit der Durchschnitt jedes Wochentags von deinem Gesamtdurchschnitt abweicht.'), weekdayChart]
];

/* ----- Input ----- */

const addFields = () => html`<label class="field">${t('Steps', 'Schritte')}<input name="steps" type="text" inputmode="numeric" pattern="[0-9]{1,6}" autocomplete="off" required></label>
        <button type="submit" class="button primary">${t('Save', 'Speichern')}</button>
        <p class="hint">${t('Steps on a day that already has some replace them.', 'Schritte an einem Tag, der schon welche hat, ersetzen sie.')}</p>`;

/* ----- Tables ----- */

function entryRow({ date, value, delta, average, target, editing }) {
  const day = dayLabel(date);
  // More steps are good: the colours of an increase and a decrease are the other way round than for the weight.
  const deltaTone = delta === null ? 'same' : trendOf(-delta);
  if (editing === date) {
    return html`<tr class="is-editing"><td colspan="5"><div class="wd-edit">
      <div class="wd-edit-line"><strong class="wd-edit-day">${raw(day)}</strong>
        <input class="wd-input" name="steps" form="wd-row-form" type="text" inputmode="numeric" pattern="[0-9]{1,6}" value="${value}" required aria-label="${t('Steps on ', 'Schritte am ') + formatDate(date)}">
        ${raw(editActions())}</div>
    </div></td></tr>`;
  }
  return html`<tr><td>${raw(day)}</td><td class="num"><strong>${count(value)}</strong>${raw(target && value >= target ? ' <span class="steps-reached" title="' + t('Target reached', 'Ziel erreicht') + '">✓</span>' : '')}</td>
    <td class="num" data-direction="${deltaTone}">${delta === null ? '–' : signedDecimal(delta, 0)}</td><td class="num wd-optional">${average === undefined ? '–' : count(average)}</td><td class="wd-actions">${raw(dayActions(date))}</td></tr>`;
}

/** The months with their facts and rows, the oldest first. */
function months({ all, average, targetOn }, editing) {
  const deltas = new Map(all.map(({ date, value }, index) => [date, index ? value - all[index - 1].value : null]));
  let before = null;
  return monthlySummary(all).map((own) => {
    const changeToBefore = before ? own.average - before.average : null;
    before = own;
    return {
      month: own.month,
      rows: all.filter(({ date }) => date.startsWith(own.month)).map(({ date, value }) => entryRow({ date, value, delta: deltas.get(date), average: average.get(date), target: targetOn(date), editing })).reverse(),
      average: count(own.average),
      range: t('total ', 'Summe ') + count(own.average * own.count),
      count: own.count + ' ' + t('days', 'Tage'),
      marks: '',
      change: changeToBefore === null ? '' : html`<span class="figure-delta" data-direction="${trendOf(-changeToBefore)}">${signedDecimal(changeToBefore, 0)}</span>`
    };
  });
}

const columns = () => html`<th>${t('Day', 'Tag')}</th><th class="num">${t('Steps', 'Schritte')}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num wd-optional">Ø 7 ${t('days', 'Tage')}</th><th></th>`;

/** The command that saves the form of a new day or of the day being corrected. */
const save = (form, date) => ({ action: 'logSteps', date, steps: form.elements.steps.value.trim() });

/** The command and question to delete a day. */
const deletion = (date) => ({
  command: { action: 'logSteps', date, steps: 0 },
  text: t('The steps of ' + formatDate(date) + ' (' + count(store.data.fitness.steps[date]) + ') will be deleted. This cannot be undone.',
    'Die Schritte vom ' + formatDate(date) + ' (' + count(store.data.fitness.steps[date]) + ') werden gelöscht. Das lässt sich nicht rückgängig machen.')
});

export const stepsView = {
  key: 'steps', name: () => t('Steps', 'Schritte'), title: () => t('Steps in detail', 'Schritte im Detail'),
  tableClass: 'steps-table', factsClass: 'steps-month-facts',
  dataset, figures, charts, addFields, columns, months, save, deletion,
  toolbar: () => '', tools: () => '', drawn() {}, click: () => false,
  clearAdded(form) { form.elements.steps.value = ''; },
  hasEntries: () => Object.keys(store.data.fitness.steps).length > 0
};
