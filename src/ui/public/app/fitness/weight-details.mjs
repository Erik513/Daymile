/**
 * Body weight in the detail view: how its values are written, its chart over time (every weight, the 7-day
 * average, goal lines and a tooltip) and its goals. Everything else is the same as for the steps (fitness-details.mjs).
 *
 * Every chart keeps its data inside its axes: the axes are padded and each position is clamped to the plot.
 */
import { dayNumber } from '../../../../model/calendar.mjs';
import { projectedDate, roundTo } from '../../../../model/fitness/weight-stats.mjs';
import { chartFrame, clamp, empty, MARGIN, paddedTicks, shortDay, shortMonth, verticalScale, xLabels, yAxis } from './chart-parts.mjs';
import { laneHeight, laneTicks, markedText, sickBands, sickLegend } from './details-marks.mjs';
import { columnDigits, DECIMAL_PATTERN, escapeHtml, fixedDecimal, formatDate, formatDecimal, html, parseDecimal, raw, signedDecimal, trendOf } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';

const kg = (value) => formatDecimal(roundTo(value, 2)) + ' kg';
const goalsOf = (data) => data.goals.filter((goal) => goal.fitnessSource?.type === 'bodyweight')
  .map((goal) => ({ title: goal.title, target: goal.currentTarget ?? goal.target, start: goal.startValue }));

/** The geometry of the main chart, kept for the tooltip. */
let mainGeometry;

/** The weight over time with the 7-day average, goal lines, extremes, and sick days / trainings / alcohol as overlays. */
function mainChart(width, { data: state, points, average, marks }) {
  if (points.length < 2) return empty(t('At least two weights are needed for a chart.', 'Für ein Diagramm braucht es mindestens zwei Körpergewichte.'));
  const allTargets = goalsOf(state);
  const frame = chartFrame(width, 300, laneHeight());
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
  const plotBottom = MARGIN.top + frame.innerHeight;

  return html`<div class="chart-wrap" data-chart="main"><svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Body weight over time', 'Körpergewicht im Verlauf')}">
    ${raw(yAxis(frame, ticks, y))}${raw(sickBands(frame, x, dayWidth, marks, points))}${raw(xLabels(frame, labels, 56))}${raw(goalLines)}${raw(notes)}
    <polyline class="chart-raw${points.length > 150 ? ' faint' : ''}" points="${line(points)}"/>${raw(dots)}
    <polyline class="chart-average" points="${line(averageLine)}"/>
    ${raw(mark(lowest, false))}${raw(highest === lowest ? '' : mark(highest, true))}${raw(last.value === lowest.value || last.value === highest.value ? '' : mark(last, true))}${raw(laneTicks(frame, x, dayWidth, marks, points))}
    <line class="chart-cursor" y1="${MARGIN.top}" y2="${plotBottom}" style="display:none"/><circle class="chart-cursor-dot" r="5" style="display:none"/>
  </svg><div class="chart-tip" hidden></div></div>
  <div class="chart-legend"><span><i class="swatch raw"></i>${t('Weight', 'Körpergewicht')}</span><span><i class="swatch average"></i>${t('7-day average', '7-Tage-Durchschnitt')}</span>${raw(targets.length ? '<span><i class="swatch target"></i>' + escapeHtml(t('Goal', 'Ziel')) + '</span>' : '')}${raw(sickLegend())}</div>`;
}

/** Tooltip and cursor for the main chart; the data is looked up by the pointer position. */
function attachTooltip(charts, width, { points, average, marks }) {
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
    const marked = set ? markedText(set) : '';
    tip.innerHTML = html`<strong>${formatDate(point.date)}</strong><span>${kg(point.value)}</span><span class="hint">Ø 7 ${t('days', 'Tage')}: ${kg(average.get(point.date))}</span>${raw(previous ? html`<span class="hint">${signedDecimal(point.value - previous.value)} kg ${t('to the entry before', 'zum Eintrag davor')}</span>` : '')}${raw(marked ? html`<span class="hint">${marked}</span>` : '')}`;
    tip.hidden = false;
    const tipWidth = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(4, x * (rect.width / width) - tipWidth / 2), rect.width - tipWidth - 4) + 'px';
    tip.style.top = Math.max(0, y(point.value) * (rect.height / frame.height) - tip.offsetHeight - 14) + 'px';
  };
  wrap.addEventListener('pointermove', show);
  wrap.addEventListener('pointerdown', show);
  wrap.addEventListener('pointerleave', hide);
}

export const weightView = {
  key: 'weight', none: null, unit: ' kg',
  name: () => t('Weight', 'Körper\u00adgewicht'), title: () => t('Body weight in detail', 'Körpergewicht im Detail'),
  noun: (count) => count === 1 ? t('weight', 'Körpergewicht') : t('weights', 'Körpergewichte'),
  values: (fitness) => fitness.weights,
  number: (value) => formatDecimal(roundTo(value, 2)),
  signed: (value) => signedDecimal(value),
  tone: (change) => trendOf(change),
  parse: (text) => parseDecimal(text),
  inputLabel: () => t('Weight in kg', 'Körpergewicht in kg'),
  addInput: () => html`<input name="weight" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" autocomplete="off">`,
  editInput: (value) => html`<input class="wd-input" name="weight" form="wd-row-form" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${value === undefined ? '' : formatDecimal(value)}"${raw(value === undefined ? '' : ' required')} placeholder="–" aria-label="${t('Weight in kg', 'Körpergewicht in kg')}"><span class="hint">kg</span>`,
  /** Decimal places of the figures in the day tables, the same in every month. */
  digits: (values) => columnDigits(Object.values(values)),
  valueCell: (value, digits) => html`<strong>${fixedDecimal(value, digits)}<span class="unit"> kg</span></strong>`,
  deltaCell: (delta, digits) => signedDecimal(delta, digits, true),
  averageCell: (average, digits) => fixedDecimal(average, digits),
  /** One figure per goal that follows the weight: how far it is and when the trend reaches it. */
  goalCells: ({ data }, { last }, trend) => goalsOf(data).map(({ title, target }) => {
    const remaining = target - last.value;
    const date = projectedDate(last, target, trend);
    return [title, remaining === 0 ? t('Reached', 'Erreicht') : (remaining > 0 ? '+' : '−') + kg(Math.abs(remaining)),
      t('to ', 'bis ') + kg(target) + (date ? ' · ' + t('at this trend ', 'bei diesem Trend ') + shortDay(date) : ''), 'goal'];
  }),
  mainHint: (alcohol) => alcohol ? t('Every weight, the average of the last 7 days, your goals, and trainings, alcohol and sick days. Point at the chart for exact values.', 'Jedes Körpergewicht, der Durchschnitt der letzten 7 Tage, deine Ziele sowie Trainings, Alkohol- und Krankheitstage. Fahre über das Diagramm für genaue Werte.') :
    t('Every weight, the average of the last 7 days, your goals, and trainings and sick days. Point at the chart for exact values.', 'Jedes Körpergewicht, der Durchschnitt der letzten 7 Tage, deine Ziele sowie Trainings und Krankheitstage. Fahre über das Diagramm für genaue Werte.'),
  weekHint: () => t('Average of a week compared with the week before. Green: lighter, amber: heavier.', 'Durchschnitt einer Woche gegenüber der Woche davor. Grün: leichter, gelb: schwerer.'),
  drawMain: mainChart,
  /** The main chart gets its tooltip. */
  drawn: (slot, width, context) => attachTooltip(slot, width, context)
};
