/**
 * Body weight and daily marks in detail: figures, charts (with axes, values and tooltips) and every day as
 * tables per month, where entries can be corrected, added, deleted (with a confirmation) and exported.
 *
 * Every chart keeps its data inside its axes: the axes are padded and each position is clamped to the plot.
 */
import { addDays, dayNumber, daysBetween } from '../../../model/calendar.mjs';
import { fitnessCsv, fitnessJson } from '../../../model/fitness-export.mjs';
import { loggedDates, marksOf, weekStartOf } from '../../../model/fitness.mjs';
import { axisTicks, lastDays, loggingStreak, monthlySummary, movingAverage, projectedDate, roundTo, summary, weekdayDeviation, weeklySummary, weeklyTrend, weightSeries } from '../../../model/weight-stats.mjs';
import { downloadTextFile } from './backup.mjs';
import { confirmAction, notify } from './dialogs.mjs';
import { MARK_ICONS, MARK_LABELS, MARK_ORDER, markSlots } from './fitness.mjs';
import { escapeHtml, formatDate, formatDecimal, html, parseDecimal, raw, weekdayName } from './format.mjs';
import { language, locale, t } from './i18n.mjs';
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
const MARKS = MARK_ORDER;
let range = 180;
let editing;
/** Which marks the charts show. */
const overlay = { trained: true, alcohol: true, sick: true };
const openMonths = new Set();
let latestMonthOpened = false;
/** Whether the group of figures is unfolded (it starts folded so the charts come first). */
let statsOpen = false;

/* ----- Formatting ----- */

const kg = (value, unit = true) => formatDecimal(roundTo(value, 2)) + (unit ? ' kg' : '');
/** Always two decimals, so a column of averages lines up. */
const twoDecimals = (value) => new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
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
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/* ----- Data for the chosen range ----- */

function dataset() {
  const { data } = store;
  const { fitness, today } = data;
  const all = weightSeries(fitness.weights);
  const dates = loggedDates(fitness);
  const first = range ? addDays(today, -(range - 1)) : (dates[0] ?? today);
  const points = lastDays(all, today, range);
  const average = new Map(movingAverage(all, 7).map(({ date, value }) => [date, value]));
  const targets = data.goals.filter((goal) => goal.fitnessSource?.type === 'bodyweight')
    .map((goal) => ({ title: goal.title, target: goal.target, start: goal.startValue }));
  const marks = new Map(dates.filter((date) => date >= first && date <= today).map((date) => [date, marksOf(fitness, date)])
    .filter(([, set]) => MARKS.some((mark) => set[mark])));
  // Trainings are counted per session (xx = 2); alcohol and sick days per day.
  const counts = Object.fromEntries(MARKS.map((mark) => [mark, mark === 'trained' ? [...marks.values()].reduce((sum, set) => sum + set.trained, 0) : [...marks.values()].filter((set) => set[mark]).length]));
  const trainedDays = [...marks.values()].filter((set) => set.trained).length;
  return { data, fitness, all, points, average, targets, marks, counts, trainedDays, first, span: daysBetween(first, today) + 1 };
}

/* ----- Figures ----- */

function cell(label, value, note = '', tone = '') {
  return html`<div class="stat-cell"${raw(tone ? ' data-tone="' + tone + '"' : '')}><span class="stat-label">${label}</span><strong>${value}</strong>${raw(note ? '<span class="stat-note">' + escapeHtml(note) + '</span>' : '')}</div>`;
}

/** The figures as compact cells in a group that can be folded; its summary line carries the essentials. */
function figureGroup({ data, all, points, targets, counts, trainedDays, span }) {
  const stats = summary(points);
  const labels = MARK_LABELS();
  const cells = [];
  let headline = '';
  if (stats) {
    const trend = weeklyTrend(all);
    const total = summary(all);
    const days = range ? rangeLabel(range) : t('all entries', 'alle Einträge');
    headline = kg(stats.last.value) + ' · ' + signed(stats.change) + ' kg · ' + (trend === null ? '' : signed(trend) + ' kg / ' + t('week', 'Woche'));
    cells.push(
      cell(t('Current', 'Aktuell'), kg(stats.last.value), formatDate(stats.last.date)),
      cell(t('Change', 'Veränderung'), signed(stats.change) + ' kg', t('since ', 'seit ') + shortDay(stats.first.date) + ' (' + days + ') · ' + t('overall ', 'gesamt ') + signed(total.change) + ' kg', direction(stats.change)),
      cell(t('Average', 'Durchschnitt'), kg(stats.average), t('median ', 'Median ') + kg(stats.median, false) + ' · ± ' + kg(stats.deviation, false)),
      cell(t('Range', 'Spanne'), kg(stats.min.value, false) + ' – ' + kg(stats.max.value), t('low ', 'tief ') + shortDay(stats.min.date) + ' · ' + t('high ', 'hoch ') + shortDay(stats.max.date)),
      cell(t('Trend', 'Trend'), trend === null ? '–' : signed(trend) + ' kg / ' + t('week', 'Woche'), trend === null ? t('needs 5 weights in 4 weeks', 'braucht 5 Gewichte in 4 Wochen') : t('last 4 weeks', 'letzte 4 Wochen'), trend === null ? '' : direction(trend)),
      cell(t('Weighed', 'Gewogen'), String(stats.count), Math.round(stats.coverage * 100) + ' % ' + t('of ', 'von ') + stats.span + ' ' + t('days', 'Tagen') + ' · ' + t('streak ', 'Serie ') + loggingStreak(data.fitness.weights, data.today))
    );
    for (const goal of targets) {
      const remaining = goal.target - stats.last.value;
      const date = projectedDate(stats.last, goal.target, trend);
      cells.push(cell(goal.title, remaining === 0 ? t('Reached', 'Erreicht') : (remaining > 0 ? '+' : '−') + kg(Math.abs(remaining)),
        t('to ', 'bis ') + kg(goal.target, false) + (date ? ' · ' + t('at this trend ', 'bei diesem Trend ') + shortDay(date) : ''), 'goal'));
    }
  } else {
    headline = t('no weights in this range', 'keine Gewichte in diesem Zeitraum');
  }
  const perWeek = formatDecimal(roundTo(counts.trained / span * 7, 1)) + ' ' + t('per week', 'pro Woche');
  const share = (count) => Math.round(count / span * 100) + ' % ' + t('of ', 'von ') + span + ' ' + t('days', 'Tagen');
  cells.push(
    cell(labels.alcohol, String(counts.alcohol), share(counts.alcohol), 'mark-alcohol'),
    cell(labels.sick, String(counts.sick), share(counts.sick), 'mark-sick'),
    cell(labels.trained, String(counts.trained), trainedDays + ' ' + t('days', 'Tage') + ' · ' + perWeek, 'mark-trained')
  );
  return html`<details class="wd-stats" data-wd-stats${raw(statsOpen ? ' open' : '')}>
    <summary><span class="wd-stats-title">${raw(icon('gauge'))}${t('Figures', 'Kennzahlen')} · ${rangeLabel(range)}</span><span class="wd-stats-headline">${headline}</span></summary>
    <div class="stat-grid">${raw(cells.join(''))}</div></details>`;
}

/* ----- Charts ----- */

const MARGIN = { left: 50, right: 14, top: 26, bottom: 28 };
const LANE = 12;

/** Axis ticks with some room above and below, so bars, points and their value labels never reach the frame. */
function paddedTicks(low, high, count = 5) {
  const span = high - low || 1;
  return axisTicks(low - span * 0.06, high + span * 0.16, count);
}

/** `extra` is additional height below the plot (lanes for marks). */
function chartFrame(width, height, extra = 0) {
  return { width, height: height + extra, innerWidth: width - MARGIN.left - MARGIN.right, innerHeight: height - MARGIN.top - MARGIN.bottom };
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
    .map(({ x, label }) => `<text class="chart-label" x="${clamp(x, MARGIN.left + 14, frame.width - 22).toFixed(1)}" y="${frame.height - 8}" text-anchor="middle">${escapeHtml(label)}</text>`).join('');
}

/** Maps a value to a vertical position inside the plot. */
const verticalScale = (frame, min, max) => (value) => clamp(MARGIN.top + (1 - (value - min) / (max - min)) * frame.innerHeight, MARGIN.top, MARGIN.top + frame.innerHeight);

const empty = (message) => html`<p class="hint chart-empty">${message}</p>`;

/** The geometry of the main chart, kept for the tooltip. */
let mainGeometry;

/** The weight over time with the 7-day average, goal lines, extremes, and sick days / trainings / alcohol as overlays. */
function mainChart(width, { points, average, targets: allTargets, marks }) {
  if (points.length < 2) return empty(t('At least two weights are needed for a chart.', 'Für ein Diagramm braucht es mindestens zwei Gewichte.'));
  const lanes = ['trained', 'alcohol'].filter((mark) => overlay[mark]);
  const frame = chartFrame(width, 300, lanes.length * LANE);
  const first = dayNumber(points[0].date);
  const days = Math.max(1, dayNumber(points.at(-1).date) - first);
  const x = (date) => clamp(MARGIN.left + (dayNumber(date) - first) / days * frame.innerWidth, MARGIN.left, MARGIN.left + frame.innerWidth);
  const data = [...points.map(({ value }) => value), ...points.map(({ date }) => average.get(date))];
  const reach = Math.max(1, Math.max(...data) - Math.min(...data)) * 1.5;
  // A goal far away from the data would flatten the curve: it only gets a note at the edge.
  const targets = allTargets.filter(({ target }) => target >= Math.min(...data) - reach && target <= Math.max(...data) + reach);
  const distant = allTargets.filter((goal) => !targets.includes(goal));
  const targetValues = targets.map(({ target }) => target);
  const { ticks, min, max } = paddedTicks(Math.min(...data, ...targetValues), Math.max(...data, ...targetValues));
  const y = verticalScale(frame, min, max);
  const line = (list) => list.map(({ date, value }) => `${x(date).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  mainGeometry = { frame, first, days, min, max };

  let labels;
  if (days > 120) {
    const months = [...new Set(points.map(({ date }) => date.slice(0, 7)))];
    labels = months.map((month) => ({ x: x(points.find(({ date }) => date.startsWith(month)).date), label: shortMonth(month) }));
  } else {
    const count = Math.max(2, Math.floor(frame.innerWidth / 80));
    labels = Array.from({ length: count + 1 }, (_, index) => {
      const date = new Date((first + Math.round(index * days / count)) * 86_400_000).toISOString().slice(0, 10);
      return { x: x(date), label: shortDay(date) };
    });
  }

  const lowest = points.reduce((best, point) => point.value < best.value ? point : best);
  const highest = points.reduce((best, point) => point.value > best.value ? point : best);
  const last = points.at(-1);
  const labelX = (point) => clamp(x(point.date), MARGIN.left + 18, frame.width - MARGIN.right - 18);
  const mark = (point, above) => `<circle class="chart-mark" cx="${x(point.date).toFixed(1)}" cy="${y(point.value).toFixed(1)}" r="4"/>` +
    `<text class="chart-value" x="${labelX(point).toFixed(1)}" y="${Math.max(13, y(point.value) + (above ? -9 : 17)).toFixed(1)}" text-anchor="middle">${escapeHtml(kg(point.value, false))}</text>`;
  const goalLines = targets.map(({ title, target }) => `<line class="chart-target" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/>` +
    `<text class="chart-target-label" x="${frame.width - MARGIN.right - 4}" y="${Math.max(13, y(target) - 5).toFixed(1)}" text-anchor="end">${escapeHtml(title + ' · ' + kg(target, false))}</text>`).join('');
  const notes = distant.map(({ title, target }, index) => `<text class="chart-target-label" x="${frame.width - MARGIN.right - 4}" y="${target < min ? MARGIN.top + frame.innerHeight - 6 - index * 14 : MARGIN.top + 11 + index * 14}" text-anchor="end">${target < min ? '▼' : '▲'} ${escapeHtml(title + ' · ' + kg(target, false))}</text>`).join('');
  const dots = points.length <= 150 ? points.map(({ date, value }) => `<circle class="chart-dot" cx="${x(date).toFixed(1)}" cy="${y(value).toFixed(1)}" r="2.6"/>`).join('') : '';
  const averageLine = points.map(({ date }) => ({ date, value: average.get(date) }));

  // Marks inside the weighed period: sick days as bands behind the data, trainings and alcohol as ticks below.
  const dayWidth = Math.max(1.5, frame.innerWidth / (days + 1));
  const inPeriod = [...marks].filter(([date]) => date >= points[0].date && date <= points.at(-1).date);
  const markedLabel = (key, set) => MARK_LABELS()[key] + (key === 'trained' && set.trained > 1 ? ' ×' + set.trained : '');
  const bands = overlay.sick ? inPeriod.filter(([, set]) => set.sick).map(([date]) => {
    const left = clamp(x(date) - dayWidth / 2, MARGIN.left, MARGIN.left + frame.innerWidth - dayWidth);
    return `<rect class="chart-sick" x="${left.toFixed(1)}" y="${MARGIN.top}" width="${dayWidth.toFixed(1)}" height="${frame.innerHeight}"><title>${escapeHtml(formatDate(date) + ' · ' + MARK_LABELS().sick)}</title></rect>`;
  }).join('') : '';
  const laneTicks = lanes.map((key, lane) => {
    const top = MARGIN.top + frame.innerHeight + 6 + lane * LANE;
    const ticksOfLane = inPeriod.filter(([, set]) => set[key]).map(([date, set]) => {
      const left = clamp(x(date) - dayWidth * 0.35, MARGIN.left, MARGIN.left + frame.innerWidth - dayWidth * 0.7);
      return `<rect class="chart-lane ${key}${key === 'trained' && set.trained > 1 ? ' two' : ''}" x="${left.toFixed(1)}" y="${top}" width="${Math.max(1.5, dayWidth * 0.7).toFixed(1)}" height="8" rx="1"><title>${escapeHtml(formatDate(date) + ' · ' + markedLabel(key, set))}</title></rect>`;
    }).join('');
    return `<text class="chart-label" x="${MARGIN.left - 7}" y="${top + 7}" text-anchor="end">${escapeHtml(MARK_LABELS()[key])}</text>${ticksOfLane}`;
  }).join('');
  const plotBottom = MARGIN.top + frame.innerHeight;

  return html`<div class="chart-wrap" data-chart="main"><svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Body weight over time', 'Körpergewicht im Verlauf')}">
    ${raw(yAxis(frame, ticks, y))}${raw(bands)}${raw(xLabels(frame, labels, 56))}${raw(goalLines)}${raw(notes)}
    <polyline class="chart-raw${points.length > 150 ? ' faint' : ''}" points="${line(points)}"/>${raw(dots)}
    <polyline class="chart-average" points="${line(averageLine)}"/>
    ${raw(mark(lowest, false))}${raw(highest === lowest ? '' : mark(highest, true))}${raw(last.value === lowest.value || last.value === highest.value ? '' : mark(last, true))}${raw(laneTicks)}
    <line class="chart-cursor" y1="${MARGIN.top}" y2="${plotBottom}" style="display:none"/><circle class="chart-cursor-dot" r="5" style="display:none"/>
  </svg><div class="chart-tip" hidden></div></div>
  <div class="chart-legend"><span><i class="swatch raw"></i>${t('Weight', 'Gewicht')}</span><span><i class="swatch average"></i>${t('7-day average', '7-Tage-Durchschnitt')}</span>${raw(targets.length ? '<span><i class="swatch target"></i>' + escapeHtml(t('Goal', 'Ziel')) + '</span>' : '')}${raw(overlay.sick ? '<span><i class="swatch sick"></i>' + escapeHtml(MARK_LABELS().sick) + '</span>' : '')}</div>`;
}

/** Tooltip and cursor for the main chart; the data is looked up by the pointer position. */
function attachTooltip(width, { points, average, marks }) {
  const wrap = charts.querySelector('[data-chart="main"]');
  if (!wrap || points.length < 2 || !mainGeometry) return;
  const svg = wrap.querySelector('svg');
  const tip = wrap.querySelector('.chart-tip');
  const cursor = svg.querySelector('.chart-cursor');
  const dot = svg.querySelector('.chart-cursor-dot');
  const { frame, first, days, min, max } = mainGeometry;
  const y = verticalScale(frame, min, max);
  const hide = () => {
    tip.hidden = true;
    cursor.style.display = dot.style.display = 'none';
  };
  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    const pointer = (event.clientX - rect.left) * (width / rect.width);
    const day = first + (pointer - MARGIN.left) / frame.innerWidth * days;
    let index = 0;
    points.forEach((point, candidate) => { if (Math.abs(dayNumber(point.date) - day) < Math.abs(dayNumber(points[index].date) - day)) index = candidate; });
    const point = points[index];
    const x = clamp(MARGIN.left + (dayNumber(point.date) - first) / days * frame.innerWidth, MARGIN.left, MARGIN.left + frame.innerWidth);
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y(point.value));
    cursor.style.display = dot.style.display = '';
    const previous = points[index - 1];
    const set = marks.get(point.date);
    const marked = set ? MARKS.filter((key) => set[key]).map((key) => MARK_LABELS()[key] + (key === 'trained' && set.trained > 1 ? ' ×' + set.trained : '')).join(' · ') : '';
    tip.innerHTML = html`<strong>${formatDate(point.date)}</strong><span>${kg(point.value)}</span><span class="hint">Ø 7 ${t('days', 'Tage')}: ${kg(average.get(point.date))}</span>${raw(previous ? html`<span class="hint">${signed(point.value - previous.value)} kg ${t('to the entry before', 'zum Eintrag davor')}</span>` : '')}${raw(marked ? html`<span class="hint">${marked}</span>` : '')}`;
    tip.hidden = false;
    const tipWidth = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(4, x * (rect.width / width) - tipWidth / 2), rect.width - tipWidth - 4) + 'px';
    tip.style.top = Math.max(0, y(point.value) * (rect.height / frame.height) - tip.offsetHeight - 14) + 'px';
  };
  wrap.addEventListener('pointermove', show);
  wrap.addEventListener('pointerdown', show);
  wrap.addEventListener('pointerleave', hide);
}

/** One bar per month from its lowest to its highest value, with the average marked. */
function monthChart(width, { points }) {
  const months = monthlySummary(points);
  if (months.length < 2) return empty(t('Needs weights from at least two months.', 'Braucht Gewichte aus mindestens zwei Monaten.'));
  const frame = chartFrame(width, 240);
  const { ticks, min, max } = paddedTicks(Math.min(...months.map(({ min: low }) => low)), Math.max(...months.map(({ max: high }) => high)));
  const y = verticalScale(frame, min, max);
  const slot = frame.innerWidth / months.length;
  const barWidth = Math.min(34, Math.max(4, slot * 0.6));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const showValues = slot >= 40;
  const bars = months.map((month, index) => `<g class="month-bar"><title>${escapeHtml(monthName(month.month) + ': Ø ' + kg(month.average) + ' (' + kg(month.min, false) + ' – ' + kg(month.max, false) + ', ' + month.count + ')')}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${y(month.max).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(3, y(month.min) - y(month.max)).toFixed(1)}" rx="3"/>` +
    `<line x1="${(centre(index) - barWidth / 2 - 2).toFixed(1)}" x2="${(centre(index) + barWidth / 2 + 2).toFixed(1)}" y1="${y(month.average).toFixed(1)}" y2="${y(month.average).toFixed(1)}"/>` +
    (showValues ? `<text class="chart-value" x="${centre(index).toFixed(1)}" y="${Math.max(13, y(month.max) - 6).toFixed(1)}" text-anchor="middle">${escapeHtml(kg(month.average, false))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Weight range per month', 'Gewichtsspanne pro Monat')}">
    ${raw(yAxis(frame, ticks, y))}${raw(xLabels(frame, months.map((month, index) => ({ x: centre(index), label: shortMonth(month.month) })), 46))}${raw(bars)}</svg>`;
}

/** Zero-centred bars (gain up, loss down) for a list of `{ label, value, title }`. */
function deviationChart(width, items, { height = 220, valueLabels = false, minGap = 46, ariaLabel }) {
  const frame = chartFrame(width, height);
  const limit = Math.max(...items.map(({ value }) => Math.abs(value)), 0.1);
  const { ticks, min, max } = axisTicks(-limit * 1.25, limit * 1.25, 4);
  const y = verticalScale(frame, min, max);
  const slot = frame.innerWidth / items.length;
  const barWidth = Math.min(36, Math.max(3, slot * 0.62));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const showValues = valueLabels || slot >= 36;
  const bars = items.map((item, index) => `<g class="dev-bar" data-direction="${direction(item.value)}"><title>${escapeHtml(item.title)}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${Math.min(y(item.value), y(0)).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(1.5, Math.abs(y(item.value) - y(0))).toFixed(1)}" rx="2"/>` +
    (showValues ? `<text class="chart-value" x="${centre(index).toFixed(1)}" y="${clamp(item.value >= 0 ? y(item.value) - 5 : y(item.value) + 13, 13, frame.height - MARGIN.bottom - 3).toFixed(1)}" text-anchor="middle">${escapeHtml(signed(item.value))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${ariaLabel}">
    ${raw(yAxis(frame, ticks, y))}<line class="chart-zero" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
    ${raw(xLabels(frame, items.map((item, index) => ({ x: centre(index), label: item.label })), minGap))}${raw(bars)}</svg>`;
}

function weekChart(width, { points }) {
  const weeks = weeklySummary(points, preferences().weekStart).filter(({ change: weekChange }) => weekChange !== null).slice(-52);
  if (weeks.length < 2) return empty(t('Needs weights from at least three weeks.', 'Braucht Gewichte aus mindestens drei Wochen.'));
  return deviationChart(width, weeks.map((week) => ({ label: shortDay(week.from), value: week.change,
    title: t('Week of ', 'Woche ab ') + formatDate(week.from) + ': Ø ' + kg(week.average) + ' (' + signed(week.change) + ' kg, ' + week.count + ')' })),
    { ariaLabel: t('Change per week', 'Veränderung pro Woche'), minGap: 56 });
}

function weekdayChart(width, { points }) {
  const days = weekdayDeviation(points).filter(({ count }) => count > 0);
  if (days.length < 3 || points.length < 14) return empty(t('Needs at least two weeks of weights.', 'Braucht mindestens zwei Wochen Gewichte.'));
  return deviationChart(width, days.map((day) => ({ label: weekdayName(day.weekday), value: day.deviation,
    title: weekdayName(day.weekday, 'long') + ': Ø ' + kg(day.average) + ' (' + day.count + ')' })),
    { height: 200, valueLabels: true, minGap: 30, ariaLabel: t('Weight by weekday', 'Gewicht nach Wochentag') });
}

/** Trainings, alcohol days and sick days per week as grouped bars. */
function activityChart(width, { marks, first, data }) {
  const shown = MARKS.filter((mark) => overlay[mark]);
  if (!marks.size || !shown.length) return empty(t('Nothing marked in this range. Mark today as trained, alcohol or sick on the Fitness page, or fill in the table below.', 'In diesem Zeitraum ist nichts markiert. Markiere heute auf der Fitness-Seite als trainiert, Alkohol oder krank, oder trage es unten in der Tabelle ein.'));
  const weekStart = preferences().weekStart;
  const weeks = [];
  for (let from = weekStartOf(first, weekStart); from <= data.today; from = addDays(from, 7)) {
    const entries = [...marks].filter(([date]) => date >= from && date < addDays(from, 7));
    weeks.push({ from, ...Object.fromEntries(MARKS.map((mark) => [mark, mark === 'trained' ? entries.reduce((sum, [, set]) => sum + set.trained, 0) : entries.filter(([, set]) => set[mark]).length])) });
  }
  const visible = weeks.slice(-52);
  const frame = chartFrame(width, 220);
  const top = Math.max(1, ...visible.flatMap((week) => shown.map((mark) => week[mark])));
  const { ticks, min, max } = axisTicks(0, top * 1.25 + 0.5, 4);
  const y = verticalScale(frame, min, max);
  const slot = frame.innerWidth / visible.length;
  const groupWidth = Math.min(48, Math.max(5, slot * 0.78));
  const barWidth = groupWidth / shown.length;
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const labels = MARK_LABELS();
  const bars = visible.map((week, index) => '<g>' + shown.map((mark, position) => {
    const x = centre(index) - groupWidth / 2 + position * barWidth;
    const value = week[mark];
    return `<rect class="activity ${mark}" x="${(x + 0.5).toFixed(1)}" y="${y(value).toFixed(1)}" width="${Math.max(1.5, barWidth - 1).toFixed(1)}" height="${Math.max(value ? 2 : 0, y(0) - y(value)).toFixed(1)}" rx="1.5"><title>${escapeHtml(t('Week of ', 'Woche ab ') + formatDate(week.from) + ': ' + labels[mark] + ' ' + value)}</title></rect>` +
      (value && slot >= 60 ? `<text class="chart-value" x="${(x + barWidth / 2).toFixed(1)}" y="${Math.max(13, y(value) - 4).toFixed(1)}" text-anchor="middle">${value}</text>` : '');
  }).join('') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Marks per week', 'Markierungen pro Woche')}">
    ${raw(yAxis(frame, ticks, y))}${raw(xLabels(frame, visible.map((week, index) => ({ x: centre(index), label: shortDay(week.from) })), 52))}${raw(bars)}</svg>
    <div class="chart-legend">${raw(shown.map((mark) => '<span><i class="swatch activity ' + mark + '"></i>' + escapeHtml(labels[mark]) + '</span>').join(''))}</div>`;
}

/** Each chart is drawn at the width of its own card, so text keeps its size in one or two columns. */
function renderCharts() {
  if (!store.data) return;
  const context = dataset();
  const cards = [
    ['main', t('Development', 'Verlauf'), t('Every weight, the average of the last 7 days, your goals, and trainings, alcohol and sick days. Point at the chart for exact values.', 'Jedes Gewicht, der Durchschnitt der letzten 7 Tage, deine Ziele sowie Trainings, Alkohol- und Krankheitstage. Fahre über das Diagramm für genaue Werte.'), mainChart],
    ['activity', t('Trainings, alcohol and sick days', 'Training, Alkohol und Krankheit'), t('How many days per week were marked.', 'Wie viele Tage pro Woche markiert waren.'), activityChart],
    ['months', t('Months', 'Monate'), t('From the lowest to the highest value of each month; the line marks the average.', 'Vom niedrigsten bis zum höchsten Wert eines Monats; die Linie zeigt den Durchschnitt.'), monthChart],
    ['weeks', t('Change per week', 'Veränderung pro Woche'), t('Average of a week compared with the week before. Green: lighter, amber: heavier.', 'Durchschnitt einer Woche gegenüber der Woche davor. Grün: leichter, gelb: schwerer.'), weekChart],
    ['weekdays', t('By weekday', 'Nach Wochentag'), t('How far the average of each weekday lies from your overall average.', 'Wie weit der Durchschnitt jedes Wochentags von deinem Gesamtdurchschnitt abweicht.'), weekdayChart]
  ];
  const labels = MARK_LABELS();
  const toolbar = html`<div class="chart-toolbar" role="group" aria-label="${t('Show in the charts', 'In den Diagrammen zeigen')}">
    <span class="chart-toolbar-title">${t('Show in the charts', 'In den Diagrammen zeigen')}</span>
    ${raw(MARKS.map((mark) => html`<button type="button" class="overlay-toggle" data-wd-overlay="${mark}" data-mark="${mark}" aria-pressed="${overlay[mark]}">${raw(icon(MARK_ICONS[mark]))}<span>${labels[mark]}</span><span class="mark-count">${context.counts[mark]}</span></button>`).join(''))}</div>`;
  charts.innerHTML = toolbar + cards.map(([key, title, description]) => html`<section class="chart-card" data-card="${key}"><h3>${title}</h3><p class="hint">${description}</p><div class="chart-slot" data-slot="${key}"></div></section>`).join('');
  for (const [key, , , draw] of cards) {
    const slot = charts.querySelector('[data-slot="' + key + '"]');
    const width = Math.max(240, Math.floor(slot.clientWidth) || 600);
    slot.innerHTML = draw(width, context);
    if (key === 'main') attachTooltip(width, context);
  }
}

/* ----- Controls ----- */

function renderControls() {
  const today = store.data.today;
  const labels = MARK_LABELS();
  controls.innerHTML = html`<div class="wd-bar">
      <div class="segmented" role="group" aria-label="${t('Range', 'Zeitraum')}">${raw(RANGES.map((days) => html`<button type="button" data-wd-range="${days}" aria-pressed="${range === days}">${rangeLabel(days)}</button>`).join(''))}</div>
      <div class="wd-tools"><button type="button" class="button ghost small" data-action="fitness-weight-import">${raw(icon('upload'))}${t('Import', 'Importieren')}</button>
        <button type="button" class="button ghost small" data-wd-export="csv" title="${t('A table for spreadsheets that Daymile can import again', 'Eine Tabelle für Tabellenkalkulationen, die Daymile wieder importieren kann')}">${raw(icon('download'))}CSV</button>
        <button type="button" class="button ghost small" data-wd-export="json" title="${t('Everything of the fitness area, including plans', 'Alles aus dem Fitness-Bereich, auch die Pläne')}">${raw(icon('download'))}JSON</button></div>
    </div>
    <details class="wd-add"><summary class="button secondary small">${raw(icon('plus'))}${t('Add or correct a day', 'Tag hinzufügen oder nachtragen')}</summary>
      <form class="wd-add-form" data-wd-form="add">
        <label class="field">${t('Date', 'Datum')}<input name="date" type="date" max="${today}" value="${today}" required></label>
        <label class="field">${t('Weight in kg', 'Gewicht in kg')} <span class="optional">${t('optional', 'optional')}</span><input name="weight" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" autocomplete="off"></label>
        <div class="wd-add-marks">${raw(markEditors({ trained: 0, alcohol: false, sick: false }))}</div>
        <button type="submit" class="button primary">${t('Save', 'Speichern')}</button>
        <p class="hint">${t('A weight on a day that already has one replaces it. Marks you tick are added; to remove marks, correct the day in the table.', 'Ein Gewicht an einem Tag, der schon eins hat, ersetzt es. Angekreuzte Markierungen werden ergänzt; zum Entfernen korrigiere den Tag in der Tabelle.')}</p>
      </form></details>`;
}

/* ----- Tables ----- */

/** Inputs for the marks of a day, in the usual order: tick boxes for alcohol and sick, the number of trainings (0 to 3). `formId` ties them to a form elsewhere. */
function markEditors(set, formId = '') {
  const labels = MARK_LABELS();
  const form = formId ? ' form="' + formId + '"' : '';
  const options = [0, 1, 2, 3].map((count) => '<option value="' + count + '"' + (set.trained === count ? ' selected' : '') + '>' + (count ? count + '×' : '–') + '</option>').join('');
  return MARK_ORDER.map((mark) => mark === 'trained' ?
    html`<label class="mark-select" data-mark="trained" title="${labels.trained}">${raw(icon(MARK_ICONS.trained))}<span class="sr-only">${labels.trained}</span><select name="trained"${raw(form)} aria-label="${labels.trained}">${raw(options)}</select></label>` :
    html`<label class="mark-toggle" data-mark="${mark}" title="${labels[mark]}"><input type="checkbox" name="${mark}"${raw(form + (set[mark] ? ' checked' : ''))}>${raw(icon(MARK_ICONS[mark]))}<span class="sr-only">${labels[mark]}</span></label>`).join('');
}

function entryRow({ date, value, set, delta, average }) {
  const isEditing = editing === date;
  const weekday = weekdayName(new Date(date + 'T00:00:00Z').getUTCDay() || 7);
  const hasWeight = value !== undefined;
  const dayLabel = html`<span class="wd-weekday">${weekday}</span> ${Number(date.slice(8)) + '.'}`;
  const deltaTone = delta === null ? 'same' : direction(delta);

  // A day being corrected takes two lines, so the table never gets wider than the screen:
  // the weight on the first, the marks and the buttons on the second.
  if (isEditing) {
    return html`<tr class="is-editing"><td colspan="6"><div class="wd-edit">
      <div class="wd-edit-line"><strong class="wd-edit-day">${raw(dayLabel)}</strong>
        <input class="wd-input" name="weight" form="wd-row-form" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="${hasWeight ? formatDecimal(value) : ''}"${raw(hasWeight ? ' required' : '')} placeholder="–" aria-label="${t('Weight in kg', 'Gewicht in kg')}"><span class="hint">kg</span>
        <span class="wd-edit-facts">${t('Change', 'Änderung')} <span data-direction="${deltaTone}">${delta === null ? '–' : signed(delta)}</span> · Ø 7 ${t('days', 'Tage')} ${average === undefined ? '–' : twoDecimals(average)}</span></div>
      <div class="wd-edit-line"><span class="wd-edit-marks">${raw(markEditors(set, 'wd-row-form'))}</span>
        <span class="wd-actions"><button type="submit" form="wd-row-form" class="icon-button solid" aria-label="${t('Save', 'Speichern')}">${raw(icon('check'))}</button><button type="button" class="icon-button" data-wd-cancel aria-label="${t('Cancel', 'Abbrechen')}">${raw(icon('close'))}</button></span></div>
    </div></td></tr>`;
  }

  const actions = html`<button type="button" class="icon-button" data-wd-edit="${date}" aria-label="${t('Correct the day ', 'Tag korrigieren: ') + formatDate(date)}" title="${t('Correct', 'Korrigieren')}">${raw(icon('edit'))}</button><button type="button" class="icon-button danger" data-wd-delete="${date}" aria-label="${t('Delete the day ', 'Tag löschen: ') + formatDate(date)}" title="${t('Delete', 'Löschen')}">${raw(icon('remove'))}</button>`;
  return html`<tr><td>${raw(dayLabel)}</td><td class="num">${raw(hasWeight ? html`<strong>${kg(value)}</strong>` : '–')}</td>
    <td class="num" data-direction="${deltaTone}">${delta === null ? '–' : signed(delta)}</td><td class="num wd-optional">${average === undefined ? '–' : kg(average, false)}</td>
    <td class="wd-marks">${raw(markSlots(set, false, true))}</td><td class="wd-actions">${raw(actions)}</td></tr>`;
}

/**
 * A month in two lines, folded or open: its name on the first; on the second one row of columns that is the same for every
 * month, so everything lines up: the average on the left, then range and count, the three marks in fixed slots
 * (alcohol, sick, trained) and the change to the month before at the far right.
 */
function monthSection(month, rows, stats, change, counts, open) {
  return html`<details class="wd-month" data-month="${month}"${raw(open ? ' open' : '')}>
    <summary><span class="wd-month-name">${monthName(month)}</span>
      <span class="wd-month-facts">
        <span class="wd-avg">${raw(stats ? 'Ø <strong>' + escapeHtml(kg(stats.average)) + '</strong>' : '')}</span>
        <span class="wd-range wd-optional">${stats ? kg(stats.min, false) + ' – ' + kg(stats.max, false) + ' kg' : ''}</span>
        <span class="wd-count wd-optional">${stats ? stats.count + ' ' + (stats.count === 1 ? t('weight', 'Gewicht') : t('weights', 'Gewichte')) : ''}</span>
        ${raw(markSlots(counts, true))}
        <span class="wd-change-slot">${raw(change === null ? '' : html`<span class="figure-delta" data-direction="${direction(change)}">${signed(change)} kg</span>`)}</span>
      </span></summary>
    <table class="wd-table"><thead><tr><th>${t('Day', 'Tag')}</th><th class="num">${t('Weight', 'Gewicht')}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num wd-optional">Ø 7 ${t('days', 'Tage')}</th><th>${t('Marks', 'Markiert')}</th><th></th></tr></thead>
      <tbody>${raw(rows.join(''))}</tbody></table></details>`;
}

function renderTables() {
  const { fitness, all, average } = dataset();
  const dates = loggedDates(fitness).filter((date) => Object.hasOwn(fitness.weights, date) || MARKS.some((mark) => marksOf(fitness, date)[mark]));
  if (!dates.length) {
    tables.innerHTML = html`<p class="hint">${t('Nothing logged yet. Add the first day above.', 'Noch nichts eingetragen. Trage oben den ersten Tag ein.')}</p>`;
    return;
  }
  // Change to the weight before, across days without one.
  const deltas = new Map();
  let previous = null;
  for (const date of dates) {
    if (Object.hasOwn(fitness.weights, date)) {
      deltas.set(date, previous === null ? null : fitness.weights[date] - previous);
      previous = fitness.weights[date];
    }
  }
  const monthStats = new Map(monthlySummary(all).map((stats) => [stats.month, stats]));
  const months = [...new Set(dates.map((date) => date.slice(0, 7)))];
  if (!latestMonthOpened) {
    openMonths.add(months.at(-1));
    latestMonthOpened = true;
  }
  let previousStats = null;
  const sections = months.map((month) => {
    const stats = monthStats.get(month) ?? null;
    // The first month has no month before it: its change then runs from its first to its last entry.
    const base = previousStats ? previousStats.last.value : stats && stats.count > 1 ? stats.first.value : null;
    const change = stats && base !== null ? stats.last.value - base : null;
    if (stats) previousStats = stats;
    const own = dates.filter((date) => date.startsWith(month));
    const sets = own.map((date) => marksOf(fitness, date));
    const counts = Object.fromEntries(MARKS.map((mark) => [mark, mark === 'trained' ? sets.reduce((sum, set) => sum + set.trained, 0) : sets.filter((set) => set[mark]).length]));
    const rows = own.map((date, index) => entryRow({ date, value: fitness.weights[date], set: sets[index], delta: deltas.get(date) ?? null, average: average.get(date) })).reverse();
    return monthSection(month, rows, stats, change, counts, openMonths.has(month));
  });
  tables.innerHTML = html`<h3>${t('Days by month', 'Tage nach Monat')}</h3><form id="wd-row-form" data-wd-form="row"></form>` + sections.reverse().join('');
}

function renderStatic() {
  renderControls();
  figures.innerHTML = figureGroup(dataset());
  renderTables();
}

/** Renders everything; keeps the scroll position. */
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

function exportFile(kind) {
  const { fitness, today } = store.data;
  if (kind === 'csv') downloadTextFile('daymile-fitness-' + today + '.csv', fitnessCsv(fitness, language() === 'de' ? ',' : '.'), 'text/csv;charset=utf-8');
  else downloadTextFile('daymile-fitness-' + today + '.json', fitnessJson(fitness, today), 'application/json');
  notify(t('Fitness data exported', 'Fitness-Daten exportiert'));
}

dialog.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { wdRange, wdEdit, wdDelete, wdOverlay, wdExport } = target.dataset;
  if (wdRange !== undefined) {
    range = Number(wdRange);
    renderAll();
  } else if (wdOverlay) {
    overlay[wdOverlay] = !overlay[wdOverlay];
    renderCharts();
  } else if (wdExport) {
    exportFile(wdExport);
  } else if (wdEdit) {
    editing = wdEdit;
    renderTables();
    body.querySelector('.wd-input')?.select();
  } else if ('wdCancel' in target.dataset) {
    editing = undefined;
    renderTables();
  } else if (wdDelete) {
    const { fitness } = store.data;
    const weight = fitness.weights[wdDelete];
    const set = marksOf(fitness, wdDelete);
    const parts = [weight === undefined ? '' : kg(weight), ...MARKS.filter((mark) => set[mark]).map((mark) => MARK_LABELS()[mark] + (mark === 'trained' && set.trained > 1 ? ' ×' + set.trained : ''))].filter(Boolean).join(', ');
    confirmAction({
      command: { action: 'deleteDay', date: wdDelete },
      title: t('Delete this day?', 'Diesen Tag löschen?'),
      text: t('Everything logged on ' + formatDate(wdDelete) + ' (' + parts + ') will be deleted. This cannot be undone.',
        'Alles, was am ' + formatDate(wdDelete) + ' eingetragen ist (' + parts + '), wird gelöscht. Das lässt sich nicht rückgängig machen.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Day deleted', 'Tag gelöscht')
    });
  }
});

dialog.addEventListener('toggle', (event) => {
  if (event.target.matches('[data-wd-stats]')) statsOpen = event.target.open;
  const { month } = event.target.dataset ?? {};
  if (month) openMonths[event.target.open ? 'add' : 'delete'](month);
}, true);

const checkedMarks = (form) => Object.fromEntries(MARKS.map((mark) => [mark, mark === 'trained' ? Number(form.elements.trained?.value || 0) : Boolean(form.elements[mark]?.checked)]));

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const weightText = form.elements.weight?.value.trim() ?? '';
    const weight = weightText ? parseDecimal(weightText) : undefined;
    if (form.dataset.wdForm === 'add') {
      const ticked = checkedMarks(form);
      if (weight === undefined && !MARKS.some((mark) => ticked[mark])) throw new Error(t('Enter a weight or tick a mark.', 'Trage ein Gewicht ein oder kreuze eine Markierung an.'));
      // Ticked marks are added to the marks the day already has.
      const existing = marksOf(store.data.fitness, form.elements.date.value);
      const marks = MARKS.some((mark) => ticked[mark]) ? Object.fromEntries(MARKS.map((mark) => [mark, ticked[mark] || existing[mark]])) : undefined;
      if (await change({ action: 'saveDay', date: form.elements.date.value, weight, marks })) {
        notify(t('Day saved', 'Tag gespeichert'));
        form.elements.weight.value = '';
      }
    } else if (await change({ action: 'saveDay', date: editing, weight, marks: checkedMarks(form) })) {
      editing = undefined;
      notify(t('Day corrected', 'Tag korrigiert'));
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
