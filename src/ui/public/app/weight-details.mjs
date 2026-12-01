/**
 * Body weight in detail: figures, charts (with axes, values and tooltips) and the entries as tables
 * per month, where any entry can be corrected, added or deleted (with a confirmation).
 */
import { dayNumber } from '../../../model/calendar.mjs';
import { axisTicks, lastDays, loggingStreak, monthlySummary, movingAverage, projectedDate, roundTo, summary, weekdayDeviation, weeklySummary, weeklyTrend, weightSeries } from '../../../model/weight-stats.mjs';
import { confirmAction, notify } from './dialogs.mjs';
import { escapeHtml, formatDate, formatDecimal, html, parseDecimal, raw, weekdayName } from './format.mjs';
import { locale, t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { change, store } from './store.mjs';

const dialog = document.querySelector('#weight-details');
const body = dialog.querySelector('#weight-details-body');
const controls = body.querySelector('.wd-controls');
const figures = body.querySelector('.wd-figures');
const charts = body.querySelector('.wd-charts');
const tables = body.querySelector('.wd-tables');

const RANGES = [30, 90, 180, 365, 0];
let range = 180;
let editing;
const openMonths = new Set();
let latestMonthOpened = false;

/* ----- Formatting ----- */

const kg = (value, unit = true) => formatDecimal(roundTo(value, 2)) + (unit ? ' kg' : '');
const signed = (value, digits = 2) => {
  const rounded = roundTo(value, digits);
  return (rounded > 0 ? '+' : rounded < 0 ? '−' : '±') + formatDecimal(Math.abs(rounded));
};
const dateFormat = (options) => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', ...options });
const monthName = (month) => dateFormat({ month: 'long', year: 'numeric' }).format(new Date(month + '-01T00:00:00Z'));
const shortMonth = (month) => dateFormat({ month: 'short', year: '2-digit' }).format(new Date(month + '-01T00:00:00Z'));
const shortDay = (date) => dateFormat({ day: 'numeric', month: 'short' }).format(new Date(date + 'T00:00:00Z'));
const rangeLabel = (days) => ({ 30: t('1 month', '1 Monat'), 90: t('3 months', '3 Monate'), 180: t('6 months', '6 Monate'), 365: t('1 year', '1 Jahr'), 0: t('All', 'Alles') })[days];
const direction = (value) => value > 0 ? 'up' : value < 0 ? 'down' : 'same';

/* ----- Data for the chosen range ----- */

function dataset() {
  const { data } = store;
  const all = weightSeries(data.fitness.weights);
  const points = lastDays(all, data.today, range);
  const average = new Map(movingAverage(all, 7).map(({ date, value }) => [date, value]));
  const targets = data.goals.filter((goal) => goal.fitnessSource?.type === 'bodyweight')
    .map((goal) => ({ title: goal.title, target: goal.target, start: goal.startValue }));
  return { data, all, points, average, targets };
}

/* ----- Figures ----- */

function figure(label, value, note = '', tone = '') {
  return html`<div class="figure"${raw(tone ? ' data-tone="' + tone + '"' : '')}><span class="figure-label">${label}</span><strong>${value}</strong>${raw(note ? '<span class="figure-note">' + escapeHtml(note) + '</span>' : '')}</div>`;
}

function figureList({ data, all, points, targets }) {
  const stats = summary(points);
  if (!stats) return html`<p class="hint">${t('No entries in this range.', 'Keine Einträge in diesem Zeitraum.')}</p>`;
  const trend = weeklyTrend(all);
  const total = summary(all);
  const days = range ? rangeLabel(range) : t('all entries', 'alle Einträge');
  const items = [
    figure(t('Current', 'Aktuell'), kg(stats.last.value), formatDate(stats.last.date)),
    figure(t('Change', 'Veränderung'), signed(stats.change) + ' kg', t('since ', 'seit ') + shortDay(stats.first.date) + ' (' + days + ')', direction(stats.change)),
    figure(t('Average', 'Durchschnitt'), kg(stats.average), t('median ', 'Median ') + kg(stats.median)),
    figure(t('Lowest', 'Niedrigster'), kg(stats.min.value), formatDate(stats.min.date)),
    figure(t('Highest', 'Höchster'), kg(stats.max.value), formatDate(stats.max.date)),
    figure(t('Fluctuation', 'Schwankung'), '± ' + kg(stats.deviation), t('standard deviation', 'Standardabweichung')),
    figure(t('Trend', 'Trend'), trend === null ? '–' : signed(trend) + ' kg / ' + t('week', 'Woche'),
      trend === null ? t('needs 5 entries in 4 weeks', 'braucht 5 Einträge in 4 Wochen') : t('last 4 weeks', 'letzte 4 Wochen'), trend === null ? '' : direction(trend)),
    figure(t('Entries', 'Einträge'), String(stats.count), t('on ' + Math.round(stats.coverage * 100) + ' % of ' + stats.span + ' days', 'an ' + Math.round(stats.coverage * 100) + ' % von ' + stats.span + ' Tagen')),
    figure(t('Streak', 'Serie'), String(loggingStreak(data.fitness.weights, data.today)), t('days in a row', 'Tage in Folge')),
    figure(t('Since the first entry', 'Seit dem ersten Eintrag'), signed(total.change) + ' kg', t('from ', 'von ') + kg(total.first.value) + ' · ' + formatDate(total.first.date), direction(total.change))
  ];
  for (const goal of targets) {
    const remaining = goal.target - stats.last.value;
    const date = projectedDate(stats.last, goal.target, trend);
    items.push(figure(goal.title, remaining === 0 ? t('Reached', 'Erreicht') : (remaining > 0 ? '+' : '−') + kg(Math.abs(remaining)),
      t('to ', 'bis ') + kg(goal.target) + (date ? ' · ' + t('at this trend ', 'bei diesem Trend ') + formatDate(date) : ''), 'goal'));
  }
  return items.join('');
}

/* ----- Charts ----- */

const MARGIN = { left: 50, right: 14, top: 26, bottom: 28 };

function chartFrame(width, height) {
  return { width, height, innerWidth: width - MARGIN.left - MARGIN.right, innerHeight: height - MARGIN.top - MARGIN.bottom };
}

/** Horizontal grid lines and value labels on the left. */
function yAxis(frame, ticks, scale) {
  return ticks.map((tick) => `<line class="chart-grid" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${scale(tick).toFixed(1)}" y2="${scale(tick).toFixed(1)}"/>` +
    `<text class="chart-label" x="${MARGIN.left - 7}" y="${(scale(tick) + 3.5).toFixed(1)}" text-anchor="end">${escapeHtml(formatDecimal(roundTo(tick, 2)))}</text>`).join('');
}

/** Labels along the bottom, thinned so they never touch. */
function xLabels(frame, items, minGap = 52) {
  const every = Math.max(1, Math.ceil(minGap / (frame.innerWidth / Math.max(1, items.length))));
  return items.filter((_, index) => index % every === 0)
    .map(({ x, label }) => `<text class="chart-label" x="${x.toFixed(1)}" y="${frame.height - 8}" text-anchor="middle">${escapeHtml(label)}</text>`).join('');
}

const empty = (message) => html`<p class="hint chart-empty">${message}</p>`;

/** The value range of the main chart, kept for the tooltip. */
let mainDomain = { min: 0, max: 1 };

/** The weight over time: entries, the 7-day average, goal lines, extremes and a tooltip on hover or touch. */
function mainChart(width, { points, average, targets: allTargets }) {
  if (points.length < 2) return empty(t('At least two entries are needed for a chart.', 'Für ein Diagramm braucht es mindestens zwei Einträge.'));
  const frame = chartFrame(width, 300);
  const first = dayNumber(points[0].date);
  const span = Math.max(1, dayNumber(points.at(-1).date) - first);
  const x = (date) => MARGIN.left + (dayNumber(date) - first) / span * frame.innerWidth;
  const data = [...points.map(({ value }) => value), ...points.map(({ date }) => average.get(date))];
  const reach = Math.max(1, Math.max(...data) - Math.min(...data)) * 1.5;
  // A goal far away from the data would flatten the curve: it only gets a note at the edge.
  const targets = allTargets.filter(({ target }) => target >= Math.min(...data) - reach && target <= Math.max(...data) + reach);
  const distant = allTargets.filter((goal) => !targets.includes(goal));
  const { ticks, min, max } = axisTicks(Math.min(...data, ...targets.map(({ target }) => target)), Math.max(...data, ...targets.map(({ target }) => target)));
  mainDomain = { min, max };
  const y = (value) => MARGIN.top + (1 - (value - min) / (max - min)) * frame.innerHeight;
  const line = (list) => list.map(({ date, value }) => `${x(date).toFixed(1)},${y(value).toFixed(1)}`).join(' ');

  let labels;
  if (span > 120) {
    const months = [...new Set(points.map(({ date }) => date.slice(0, 7)))];
    labels = months.map((month) => ({ x: x(points.find(({ date }) => date.startsWith(month)).date), label: shortMonth(month) }));
  } else {
    const count = Math.max(2, Math.floor(frame.innerWidth / 80));
    labels = Array.from({ length: count + 1 }, (_, index) => {
      const date = new Date((first + Math.round(index * span / count)) * 86_400_000).toISOString().slice(0, 10);
      return { x: x(date), label: shortDay(date) };
    });
  }

  const lowest = points.reduce((best, point) => point.value < best.value ? point : best);
  const highest = points.reduce((best, point) => point.value > best.value ? point : best);
  const last = points.at(-1);
  const mark = (point, above) => `<circle class="chart-mark" cx="${x(point.date).toFixed(1)}" cy="${y(point.value).toFixed(1)}" r="4"/>` +
    `<text class="chart-value" x="${Math.min(Math.max(x(point.date), MARGIN.left + 18), frame.width - MARGIN.right - 18).toFixed(1)}" y="${Math.max(13, y(point.value) + (above ? -9 : 17)).toFixed(1)}" text-anchor="middle">${escapeHtml(kg(point.value, false))}</text>`;
  const goalLines = targets.map(({ title, target }) => `<line class="chart-target" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/>` +
    `<text class="chart-target-label" x="${frame.width - MARGIN.right - 4}" y="${(y(target) - 5).toFixed(1)}" text-anchor="end">${escapeHtml(title + ' · ' + kg(target, false))}</text>`).join('');
  const dots = points.length <= 150 ? points.map(({ date, value }) => `<circle class="chart-dot" cx="${x(date).toFixed(1)}" cy="${y(value).toFixed(1)}" r="2.6"/>`).join('') : '';
  const averageLine = points.map(({ date }) => ({ date, value: average.get(date) }));
  const notes = distant.map(({ title, target }, index) => `<text class="chart-target-label" x="${frame.width - MARGIN.right - 4}" y="${target < min ? frame.height - MARGIN.bottom - 6 - index * 14 : MARGIN.top + 11 + index * 14}" text-anchor="end">${target < min ? '▼' : '▲'} ${escapeHtml(title + ' · ' + kg(target, false))}</text>`).join('');

  return html`<div class="chart-wrap" data-chart="main"><svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Body weight over time', 'Körpergewicht im Verlauf')}">
    ${raw(yAxis(frame, ticks, y))}${raw(xLabels(frame, labels, 56))}${raw(goalLines)}${raw(notes)}
    <polyline class="chart-raw${points.length > 150 ? ' faint' : ''}" points="${line(points)}"/>${raw(dots)}
    <polyline class="chart-average" points="${line(averageLine)}"/>
    ${raw(mark(lowest, false))}${raw(highest === lowest ? '' : mark(highest, true))}${raw(last === lowest || last === highest ? '' : mark(last, true))}
    <line class="chart-cursor" y1="${MARGIN.top}" y2="${frame.height - MARGIN.bottom}" style="display:none"/><circle class="chart-cursor-dot" r="5" style="display:none"/>
  </svg><div class="chart-tip" hidden></div></div>
  <div class="chart-legend"><span><i class="swatch raw"></i>${t('Entry', 'Eintrag')}</span><span><i class="swatch average"></i>${t('7-day average', '7-Tage-Durchschnitt')}</span>${raw(targets.length ? '<span><i class="swatch target"></i>' + escapeHtml(t('Goal', 'Ziel')) + '</span>' : '')}</div>`;
}

/** Tooltip and cursor for the main chart; the data is looked up by the pointer position. */
function attachTooltip(width, { points, average }) {
  const wrap = charts.querySelector('[data-chart="main"]');
  if (!wrap || points.length < 2) return;
  const svg = wrap.querySelector('svg');
  const tip = wrap.querySelector('.chart-tip');
  const cursor = svg.querySelector('.chart-cursor');
  const dot = svg.querySelector('.chart-cursor-dot');
  const frame = chartFrame(width, 300);
  const first = dayNumber(points[0].date);
  const span = Math.max(1, dayNumber(points.at(-1).date) - first);
  const { min, max } = mainDomain;
  const hide = () => {
    tip.hidden = true;
    cursor.style.display = dot.style.display = 'none';
  };
  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    const pointer = (event.clientX - rect.left) * (width / rect.width);
    const day = first + (pointer - MARGIN.left) / frame.innerWidth * span;
    let index = 0;
    points.forEach((point, candidate) => { if (Math.abs(dayNumber(point.date) - day) < Math.abs(dayNumber(points[index].date) - day)) index = candidate; });
    const point = points[index];
    const x = MARGIN.left + (dayNumber(point.date) - first) / span * frame.innerWidth;
    const y = MARGIN.top + (1 - (point.value - min) / (max - min)) * frame.innerHeight;
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    cursor.style.display = dot.style.display = '';
    const previous = points[index - 1];
    tip.innerHTML = html`<strong>${formatDate(point.date)}</strong><span>${kg(point.value)}</span><span class="hint">Ø 7 ${t('days', 'Tage')}: ${kg(average.get(point.date))}</span>${raw(previous ? html`<span class="hint">${signed(point.value - previous.value)} kg ${t('to the entry before', 'zum Eintrag davor')}</span>` : '')}`;
    tip.hidden = false;
    const tipWidth = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(4, x * (rect.width / width) - tipWidth / 2), rect.width - tipWidth - 4) + 'px';
    tip.style.top = Math.max(0, y * (rect.height / frame.height) - tip.offsetHeight - 14) + 'px';
  };
  wrap.addEventListener('pointermove', show);
  wrap.addEventListener('pointerdown', show);
  wrap.addEventListener('pointerleave', hide);
}

/** One bar per month from its lowest to its highest value, with the average marked. */
function monthChart(width, { points }) {
  const months = monthlySummary(points);
  if (months.length < 2) return empty(t('Needs entries from at least two months.', 'Braucht Einträge aus mindestens zwei Monaten.'));
  const frame = chartFrame(width, 240);
  const { ticks, min, max } = axisTicks(Math.min(...months.map(({ min: low }) => low)), Math.max(...months.map(({ max: high }) => high)));
  const y = (value) => MARGIN.top + (1 - (value - min) / (max - min)) * frame.innerHeight;
  const slot = frame.innerWidth / months.length;
  const barWidth = Math.min(34, Math.max(4, slot * 0.6));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const showValues = slot >= 40;
  const bars = months.map((month, index) => `<g class="month-bar"><title>${escapeHtml(monthName(month.month) + ': Ø ' + kg(month.average) + ' (' + kg(month.min, false) + ' – ' + kg(month.max, false) + ', ' + month.count + ')')}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${y(month.max).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(3, y(month.min) - y(month.max)).toFixed(1)}" rx="3"/>` +
    `<line x1="${(centre(index) - barWidth / 2 - 2).toFixed(1)}" x2="${(centre(index) + barWidth / 2 + 2).toFixed(1)}" y1="${y(month.average).toFixed(1)}" y2="${y(month.average).toFixed(1)}"/>` +
    (showValues ? `<text class="chart-value" x="${centre(index).toFixed(1)}" y="${(y(month.max) - 6).toFixed(1)}" text-anchor="middle">${escapeHtml(kg(month.average, false))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Weight range per month', 'Gewichtsspanne pro Monat')}">
    ${raw(yAxis(frame, ticks, y))}${raw(xLabels(frame, months.map((month, index) => ({ x: centre(index), label: shortMonth(month.month) })), 46))}${raw(bars)}</svg>`;
}

/** Zero-centred bars (gain up, loss down) for a list of `{ label, value, title }`. */
function deviationChart(width, items, { height = 220, valueLabels = false, minGap = 46, ariaLabel }) {
  const frame = chartFrame(width, height);
  const limit = Math.max(...items.map(({ value }) => Math.abs(value)), 0.1);
  const { ticks, min, max } = axisTicks(-limit, limit, 4);
  const y = (value) => MARGIN.top + (1 - (value - min) / (max - min)) * frame.innerHeight;
  const slot = frame.innerWidth / items.length;
  const barWidth = Math.min(36, Math.max(3, slot * 0.62));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const showValues = valueLabels || slot >= 36;
  const bars = items.map((item, index) => `<g class="dev-bar" data-direction="${direction(item.value)}"><title>${escapeHtml(item.title)}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${Math.min(y(item.value), y(0)).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(1.5, Math.abs(y(item.value) - y(0))).toFixed(1)}" rx="2"/>` +
    (showValues ? `<text class="chart-value" x="${centre(index).toFixed(1)}" y="${(item.value >= 0 ? y(item.value) - 5 : y(item.value) + 13).toFixed(1)}" text-anchor="middle">${escapeHtml(signed(item.value))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${ariaLabel}">
    ${raw(yAxis(frame, ticks, y))}<line class="chart-zero" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
    ${raw(xLabels(frame, items.map((item, index) => ({ x: centre(index), label: item.label })), minGap))}${raw(bars)}</svg>`;
}

function weekChart(width, { points }) {
  const weeks = weeklySummary(points, preferences().weekStart).filter(({ change: weekChange }) => weekChange !== null).slice(-52);
  if (weeks.length < 2) return empty(t('Needs entries from at least three weeks.', 'Braucht Einträge aus mindestens drei Wochen.'));
  return deviationChart(width, weeks.map((week) => ({ label: shortDay(week.from), value: week.change,
    title: t('Week of ', 'Woche ab ') + formatDate(week.from) + ': Ø ' + kg(week.average) + ' (' + signed(week.change) + ' kg, ' + week.count + ')' })),
    { ariaLabel: t('Change per week', 'Veränderung pro Woche'), minGap: 56 });
}

function weekdayChart(width, { points }) {
  const days = weekdayDeviation(points).filter(({ count }) => count > 0);
  if (days.length < 3 || points.length < 14) return empty(t('Needs at least two weeks of entries.', 'Braucht mindestens zwei Wochen Einträge.'));
  return deviationChart(width, days.map((day) => ({ label: weekdayName(day.weekday), value: day.deviation,
    title: weekdayName(day.weekday, 'long') + ': Ø ' + kg(day.average) + ' (' + day.count + ')' })),
    { height: 200, valueLabels: true, minGap: 30, ariaLabel: t('Weight by weekday', 'Gewicht nach Wochentag') });
}

/** Each chart is drawn at the width of its own card, so text keeps its size in one or two columns. */
function renderCharts() {
  if (!store.data) return;
  const context = dataset();
  const cards = [
    ['main', t('Development', 'Verlauf'), t('Every entry, the average of the last 7 days and your goals. Point at the chart for exact values.', 'Jeder Eintrag, der Durchschnitt der letzten 7 Tage und deine Ziele. Fahre über das Diagramm für genaue Werte.'), mainChart],
    ['months', t('Months', 'Monate'), t('From the lowest to the highest value of each month; the line marks the average.', 'Vom niedrigsten bis zum höchsten Wert eines Monats; die Linie zeigt den Durchschnitt.'), monthChart],
    ['weeks', t('Change per week', 'Veränderung pro Woche'), t('Average of a week compared with the week before. Green: lighter, amber: heavier.', 'Durchschnitt einer Woche gegenüber der Woche davor. Grün: leichter, gelb: schwerer.'), weekChart],
    ['weekdays', t('By weekday', 'Nach Wochentag'), t('How far the average of each weekday lies from your overall average.', 'Wie weit der Durchschnitt jedes Wochentags von deinem Gesamtdurchschnitt abweicht.'), weekdayChart]
  ];
  charts.innerHTML = cards.map(([key, title, description]) => html`<section class="chart-card"><h3>${title}</h3><p class="hint">${description}</p><div class="chart-slot" data-slot="${key}"></div></section>`).join('');
  for (const [key, , , draw] of cards) {
    const slot = charts.querySelector('[data-slot="' + key + '"]');
    const width = Math.max(240, Math.floor(slot.clientWidth) || 600);
    slot.innerHTML = draw(width, context);
    if (key === 'main') attachTooltip(width, context);
  }
}

/* ----- Controls and tables ----- */

function renderControls() {
  const today = store.data.today;
  controls.innerHTML = html`<div class="segmented" role="group" aria-label="${t('Range', 'Zeitraum')}">${raw(RANGES.map((days) => html`<button type="button" data-wd-range="${days}" aria-pressed="${range === days}">${rangeLabel(days)}</button>`).join(''))}</div>
    <details class="wd-add"><summary class="button secondary small">${raw(icon('plus'))}${t('Add or correct an entry', 'Eintrag hinzufügen oder nachtragen')}</summary>
      <form class="wd-add-form" data-wd-form="add">
        <label class="field">${t('Date', 'Datum')}<input name="date" type="date" max="${today}" value="${today}" required></label>
        <label class="field">${t('Weight in kg', 'Gewicht in kg')}<input name="weight" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" required autocomplete="off"></label>
        <button type="submit" class="button primary">${t('Save', 'Speichern')}</button>
        <p class="hint">${t('An entry on a day that already has one replaces it.', 'Ein Eintrag an einem Tag, der schon einen hat, ersetzt ihn.')}</p>
      </form></details>`;
}

function entryRow(point, previous, average) {
  const isEditing = editing === point.date;
  const delta = previous ? point.value - previous.value : null;
  const weekday = weekdayName(new Date(point.date + 'T00:00:00Z').getUTCDay() || 7);
  const day = Number(point.date.slice(8));
  const value = isEditing ? html`<input class="wd-input" name="weight" form="wd-row-form" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="${formatDecimal(point.value)}" required aria-label="${t('Weight in kg', 'Gewicht in kg')}">` : html`<strong>${kg(point.value)}</strong>`;
  const actions = isEditing ?
    html`<button type="submit" form="wd-row-form" class="icon-button solid" aria-label="${t('Save', 'Speichern')}">${raw(icon('check'))}</button><button type="button" class="icon-button" data-wd-cancel aria-label="${t('Cancel', 'Abbrechen')}">${raw(icon('close'))}</button>` :
    html`<button type="button" class="icon-button" data-wd-edit="${point.date}" aria-label="${t('Correct the entry of ', 'Eintrag korrigieren: ') + formatDate(point.date)}" title="${t('Correct', 'Korrigieren')}">${raw(icon('edit'))}</button><button type="button" class="icon-button danger" data-wd-delete="${point.date}" aria-label="${t('Delete the entry of ', 'Eintrag löschen: ') + formatDate(point.date)}" title="${t('Delete', 'Löschen')}">${raw(icon('remove'))}</button>`;
  return html`<tr${raw(isEditing ? ' class="is-editing"' : '')}><td><span class="wd-weekday">${weekday}</span> ${day + '.'}</td><td class="num">${raw(value)}</td>
    <td class="num" data-direction="${delta === null ? 'same' : direction(delta)}">${delta === null ? '–' : signed(delta)}</td><td class="num wd-optional">${kg(average, false)}</td><td class="wd-actions">${raw(actions)}</td></tr>`;
}

function monthSection(month, entries, previousMonth, averages, open) {
  const change = previousMonth ? month.last.value - previousMonth.last.value : null;
  const rows = [...entries].map((point, index) => entryRow(point, entries[index - 1] ?? previousMonth?.last, averages.get(point.date))).reverse().join('');
  return html`<details class="wd-month" data-month="${month.month}"${raw(open ? ' open' : '')}>
    <summary><span class="wd-month-name">${monthName(month.month)}</span>
      <span class="wd-month-facts"><span>Ø <strong>${kg(month.average)}</strong></span><span class="wd-optional">${kg(month.min, false)} – ${kg(month.max, false)} kg</span><span class="wd-optional">${month.count} ${month.count === 1 ? t('entry', 'Eintrag') : t('entries', 'Einträge')}</span>
      ${raw(change === null ? '' : html`<span class="figure-delta" data-direction="${direction(change)}">${signed(change)} kg</span>`)}</span></summary>
    <table class="wd-table"><thead><tr><th>${t('Day', 'Tag')}</th><th class="num">${t('Weight', 'Gewicht')}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num wd-optional">Ø 7 ${t('days', 'Tage')}</th><th></th></tr></thead>
      <tbody>${raw(rows)}</tbody></table></details>`;
}

function renderTables() {
  const { all, average } = dataset();
  if (!all.length) {
    tables.innerHTML = html`<p class="hint">${t('No entries yet. Add the first one above.', 'Noch keine Einträge. Trage oben den ersten ein.')}</p>`;
    return;
  }
  const months = monthlySummary(all);
  if (!latestMonthOpened) {
    openMonths.add(months.at(-1).month);
    latestMonthOpened = true;
  }
  tables.innerHTML = html`<h3>${t('Entries by month', 'Einträge nach Monat')}</h3><form id="wd-row-form" data-wd-form="row"></form>` +
    [...months].reverse().map((month, index, list) => monthSection(month, all.filter(({ date }) => date.startsWith(month.month)), list[index + 1] ?? null, average, openMonths.has(month.month))).join('');
}

function renderStatic() {
  renderControls();
  figures.innerHTML = figureList(dataset());
  renderTables();
}

/** Renders everything; keeps the scroll position and the month being edited. */
function renderAll() {
  const scrollTop = body.scrollTop;
  renderStatic();
  renderCharts();
  body.scrollTop = scrollTop;
}

export function openWeightDetails() {
  if (!store.data) return;
  editing = undefined;
  if (!dialog.open) dialog.showModal();
  renderAll();
}

/** Called after every change: refresh unless a value is being typed. */
export function renderWeightDetails() {
  if (!dialog.open || !store.data) return;
  if (body.contains(document.activeElement) && document.activeElement.matches('input')) return;
  renderAll();
}

/* ----- Input ----- */

dialog.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { wdRange, wdEdit, wdDelete } = target.dataset;
  if (wdRange !== undefined) {
    range = Number(wdRange);
    renderAll();
  } else if (wdEdit) {
    editing = wdEdit;
    renderTables();
    body.querySelector('.wd-input')?.select();
  } else if ('wdCancel' in target.dataset) {
    editing = undefined;
    renderTables();
  } else if (wdDelete) {
    confirmAction({
      command: { action: 'deleteWeight', date: wdDelete },
      title: t('Delete this entry?', 'Diesen Eintrag löschen?'),
      text: t('The weight of ' + formatDate(wdDelete) + ' (' + kg(store.data.fitness.weights[wdDelete]) + ') will be deleted. This cannot be undone.',
        'Das Gewicht vom ' + formatDate(wdDelete) + ' (' + kg(store.data.fitness.weights[wdDelete]) + ') wird gelöscht. Das lässt sich nicht rückgängig machen.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Entry deleted', 'Eintrag gelöscht')
    });
  }
});

dialog.addEventListener('toggle', (event) => {
  const { month } = event.target.dataset ?? {};
  if (month) openMonths[event.target.open ? 'add' : 'delete'](month);
}, true);

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const weight = parseDecimal(form.elements.weight.value);
    if (form.dataset.wdForm === 'add') {
      if (await change({ action: 'logWeight', date: form.elements.date.value, weight })) notify(t('Entry saved', 'Eintrag gespeichert'));
    } else if (await change({ action: 'logWeight', date: editing, weight })) {
      editing = undefined;
      notify(t('Entry corrected', 'Eintrag korrigiert'));
    }
    renderAll();
  } catch (error) {
    notify(error.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
});

// Charts are drawn at the width that is available, so they are redrawn when it changes.
let lastWidth = 0;
new ResizeObserver(() => {
  const width = Math.floor(charts.clientWidth);
  if (dialog.open && Math.abs(width - lastWidth) > 8) {
    lastWidth = width;
    renderCharts();
  }
}).observe(body);
