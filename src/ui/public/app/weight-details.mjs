/**
 * Body weight and daily marks as shown in the detail view: figures, charts (with axes, values and tooltips) and
 * every day per month. The view around them (range, folding, tables, input) is in fitness-details.mjs.
 *
 * Every chart keeps its data inside its axes: the axes are padded and each position is clamped to the plot.
 */
import { addDays, dayNumber, daysBetween } from '../../../model/calendar.mjs';
import { fitnessCsv, fitnessJson } from '../../../model/fitness-export.mjs';
import { loggedDates, marksOf, weekStartOf } from '../../../model/fitness.mjs';
import { axisTicks, lastDays, loggingStreak, monthlySummary, movingAverage, projectedDate, roundTo, summary, weekdayDeviation, weeklySummary, weeklyTrend, weightSeries } from '../../../model/weight-stats.mjs';
import { downloadTextFile } from './backup.mjs';
import { notify } from './dialogs.mjs';
import { fitnessData, MARK_ICONS, MARK_LABELS, markOrder, markSlots } from './fitness.mjs';
import { columnDigits, DECIMAL_PATTERN, escapeHtml, fixedDecimal, formatDate, formatDecimal, html, parseDecimal, raw, signedDecimal, trendOf, weekdayName } from './format.mjs';
import { language, locale, t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { store } from './store.mjs';
import { chartFrame, clamp, deviationChart, empty, MARGIN, monthName, paddedTicks, rangeLabel, shortDay, shortMonth, verticalScale, xLabels, yAxis, dayActions, dayLabel, editActions } from './chart-parts.mjs';

/** Which marks the charts show. */
const overlay = { trained: true, alcohol: true, sick: true };

/* ----- Formatting ----- */

const kg = (value, unit = true) => formatDecimal(roundTo(value, 2)) + (unit ? ' kg' : '');
/** Always two decimals, so a column of averages lines up. */
const twoDecimals = (value) => new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

/* ----- Data for the chosen range ----- */

/** How often each mark was set in these days; training counts every session. */
const markCounts = (sets) => Object.fromEntries(markOrder().map((mark) => [mark, mark === 'trained' ? sets.reduce((sum, set) => sum + set.trained, 0) : sets.filter((set) => set[mark]).length]));

function dataset(range) {
  const { data } = store;
  const { fitness, today } = fitnessData(data);
  const all = weightSeries(fitness.weights);
  const dates = loggedDates(fitness);
  const first = range ? addDays(today, -(range - 1)) : (dates[0] ?? today);
  const points = lastDays(all, today, range);
  const average = new Map(movingAverage(all, 7).map(({ date, value }) => [date, value]));
  const targets = data.goals.filter((goal) => goal.fitnessSource?.type === 'bodyweight')
    .map((goal) => ({ title: goal.title, target: goal.currentTarget ?? goal.target, start: goal.startValue }));
  const marks = new Map(dates.filter((date) => date >= first && date <= today).map((date) => [date, marksOf(fitness, date)])
    .filter(([, set]) => markOrder().some((mark) => set[mark])));
  // Trainings are counted per session (xx = 2); alcohol and sick days per day.
  const counts = markCounts([...marks.values()]);
  const trainedDays = [...marks.values()].filter((set) => set.trained).length;
  return { range, data, fitness, all, points, average, targets, marks, counts, trainedDays, first, span: daysBetween(first, today) + 1 };
}

/* ----- Figures ----- */

function cell(label, value, note = '', tone = '') {
  return html`<div class="stat-cell"${raw(tone ? ' data-tone="' + tone + '"' : '')}><span class="stat-label">${label}</span><strong>${value}</strong>${raw(note ? '<span class="stat-note">' + escapeHtml(note) + '</span>' : '')}</div>`;
}

/** The figures as compact cells; the headline carries the essentials. */
function figures({ range, data, all, points, targets, counts, trainedDays, span }) {
  const stats = summary(points);
  const labels = MARK_LABELS();
  const cells = [];
  let headline = '';
  if (stats) {
    const trend = weeklyTrend(all);
    const total = summary(all);
    const days = range ? rangeLabel(range) : t('all entries', 'alle Einträge');
    headline = kg(stats.last.value) + ' · ' + signedDecimal(stats.change) + ' kg · ' + (trend === null ? '' : signedDecimal(trend) + ' kg / ' + t('week', 'Woche'));
    cells.push(
      cell(t('Current', 'Aktuell'), kg(stats.last.value), formatDate(stats.last.date)),
      cell(t('Change', 'Veränderung'), signedDecimal(stats.change) + ' kg', t('since ', 'seit ') + shortDay(stats.first.date) + ' (' + days + ') · ' + t('overall ', 'gesamt ') + signedDecimal(total.change) + ' kg', trendOf(stats.change)),
      cell(t('Average', 'Durchschnitt'), kg(stats.average), t('median ', 'Median ') + kg(stats.median, false) + ' · ± ' + kg(stats.deviation, false)),
      cell(t('Range', 'Spanne'), kg(stats.min.value, false) + ' – ' + kg(stats.max.value), t('low ', 'tief ') + shortDay(stats.min.date) + ' · ' + t('high ', 'hoch ') + shortDay(stats.max.date)),
      cell(t('Trend', 'Trend'), trend === null ? '–' : signedDecimal(trend) + ' kg / ' + t('week', 'Woche'), trend === null ? t('needs 5 weights in 4 weeks', 'braucht 5 Gewichte in 4 Wochen') : t('last 4 weeks', 'letzte 4 Wochen'), trend === null ? '' : trendOf(trend)),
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
  if (preferences().fitnessAlcohol) cells.push(cell(labels.alcohol, String(counts.alcohol), share(counts.alcohol), 'mark-alcohol'));
  cells.push(
    cell(labels.sick, String(counts.sick), share(counts.sick), 'mark-sick'),
    cell(labels.trained, String(counts.trained), trainedDays + ' ' + t('days', 'Tage') + ' · ' + perWeek, 'mark-trained')
  );
  return { headline, cells };
}

/* ----- Charts ----- */

const LANE = 12;


/** The geometry of the main chart, kept for the tooltip. */
let mainGeometry;

/** The weight over time with the 7-day average, goal lines, extremes, and sick days / trainings / alcohol as overlays. */
function mainChart(width, { points, average, targets: allTargets, marks }) {
  if (points.length < 2) return empty(t('At least two weights are needed for a chart.', 'Für ein Diagramm braucht es mindestens zwei Gewichte.'));
  const lanes = ['trained', 'alcohol'].filter((mark) => overlay[mark] && markOrder().includes(mark));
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
    const marked = set ? markOrder().filter((key) => set[key]).map((key) => MARK_LABELS()[key] + (key === 'trained' && set.trained > 1 ? ' ×' + set.trained : '')).join(' · ') : '';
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

function weekChart(width, { points }) {
  const weeks = weeklySummary(points, preferences().weekStart).filter(({ change: weekChange }) => weekChange !== null).slice(-52);
  if (weeks.length < 2) return empty(t('Needs weights from at least three weeks.', 'Braucht Gewichte aus mindestens drei Wochen.'));
  return deviationChart(width, weeks.map((week) => ({ label: shortDay(week.from), value: week.change,
    title: t('Week of ', 'Woche ab ') + formatDate(week.from) + ': Ø ' + kg(week.average) + ' (' + signedDecimal(week.change) + ' kg, ' + week.count + ')' })),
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
  const shown = markOrder().filter((mark) => overlay[mark]);
  if (!marks.size || !shown.length) return empty(t('Nothing marked in this range. Mark today on the Fitness page, or fill in the table below.', 'In diesem Zeitraum ist nichts markiert. Markiere heute auf der Fitness-Seite, oder trage es unten in der Tabelle ein.'));
  const weekStart = preferences().weekStart;
  const weeks = [];
  for (let from = weekStartOf(first, weekStart); from <= fitnessData(data).today; from = addDays(from, 7)) {
    const entries = [...marks].filter(([date]) => date >= from && date < addDays(from, 7));
    weeks.push({ from, ...markCounts(entries.map(([, set]) => set)) });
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

function charts() {
  const alcohol = preferences().fitnessAlcohol;
  return [
    ['main', t('Development', 'Verlauf'), alcohol ? t('Every weight, the average of the last 7 days, your goals, and trainings, alcohol and sick days. Point at the chart for exact values.', 'Jedes Gewicht, der Durchschnitt der letzten 7 Tage, deine Ziele sowie Trainings, Alkohol- und Krankheitstage. Fahre über das Diagramm für genaue Werte.') :
      t('Every weight, the average of the last 7 days, your goals, and trainings and sick days. Point at the chart for exact values.', 'Jedes Gewicht, der Durchschnitt der letzten 7 Tage, deine Ziele sowie Trainings und Krankheitstage. Fahre über das Diagramm für genaue Werte.'), mainChart],
    ['months', t('Months', 'Monate'), t('From the lowest to the highest value of each month; the line marks the average.', 'Vom niedrigsten bis zum höchsten Wert eines Monats; die Linie zeigt den Durchschnitt.'), monthChart],
    ['weeks', t('Change per week', 'Veränderung pro Woche'), t('Average of a week compared with the week before. Green: lighter, amber: heavier.', 'Durchschnitt einer Woche gegenüber der Woche davor. Grün: leichter, gelb: schwerer.'), weekChart],
    ['weekdays', t('By weekday', 'Nach Wochentag'), t('How far the average of each weekday lies from your overall average.', 'Wie weit der Durchschnitt jedes Wochentags von deinem Gesamtdurchschnitt abweicht.'), weekdayChart],
    ['activity', alcohol ? t('Trainings, alcohol and sick days', 'Training, Alkohol und Krankheit') : t('Trainings and sick days', 'Training und Krankheit'), t('How many days per week were marked.', 'Wie viele Tage pro Woche markiert waren.'), activityChart]
  ];
}

/** Switches for the marks the charts show, with how often each was set in the range. */
function toolbar({ counts }) {
  const labels = MARK_LABELS();
  return html`<div class="chart-toolbar" role="group" aria-label="${t('Show in the charts', 'In den Diagrammen zeigen')}">
    <span class="chart-toolbar-title">${t('Show in the charts', 'In den Diagrammen zeigen')}</span>
    ${raw(markOrder().map((mark) => html`<button type="button" class="overlay-toggle" data-wd-overlay="${mark}" data-mark="${mark}" aria-pressed="${overlay[mark]}"><span class="overlay-name">${raw(icon(MARK_ICONS[mark]))}${labels[mark]}</span><span class="mark-count">${counts[mark]}</span></button>`).join(''))}</div>`;
}

/* ----- Input ----- */

/** The fields to add a day, with the note under them. */
function addFields() {
  return html`<label class="field">${t('Weight in kg', 'Gewicht in kg')} <span class="optional">${t('optional', 'optional')}</span><input name="weight" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" autocomplete="off"></label>
        <div class="wd-add-marks">${raw(markEditors({ trained: 0, alcohol: false, sick: false }))}</div>
        <button type="submit" class="button primary">${t('Save', 'Speichern')}</button>
        <p class="hint">${t('A weight on a day that already has one replaces it. Marks you tick are added; to remove marks, correct the day in the table.', 'Ein Gewicht an einem Tag, der schon eins hat, ersetzt es. Angekreuzte Markierungen werden ergänzt; zum Entfernen korrigiere den Tag in der Tabelle.')}</p>`;
}

const tools = () => html`<button type="button" class="button ghost small" data-action="fitness-weight-import">${raw(icon('upload'))}${t('Import', 'Importieren')}</button>
        <button type="button" class="button ghost small" data-wd-export="csv" title="${t('A table for spreadsheets that Daymile can import again', 'Eine Tabelle für Tabellenkalkulationen, die Daymile wieder importieren kann')}">${raw(icon('download'))}CSV</button>`;

/* ----- Tables ----- */

/** Inputs for the marks of a day, in the usual order: tick boxes for alcohol and sick, the number of trainings (0 to 3). `formId` ties them to a form elsewhere. */
function markEditors(set, formId = '') {
  const labels = MARK_LABELS();
  const form = formId ? ' form="' + formId + '"' : '';
  const options = [0, 1, 2, 3].map((count) => '<option value="' + count + '"' + (set.trained === count ? ' selected' : '') + '>' + (count ? count + '×' : '–') + '</option>').join('');
  return markOrder().map((mark) => mark === 'trained' ?
    html`<label class="mark-select" data-mark="trained" title="${labels.trained}">${raw(icon(MARK_ICONS.trained))}<span class="sr-only">${labels.trained}</span><select name="trained"${raw(form)} aria-label="${labels.trained}">${raw(options)}</select></label>` :
    html`<label class="mark-toggle" data-mark="${mark}" title="${labels[mark]}"><input type="checkbox" name="${mark}"${raw(form + (set[mark] ? ' checked' : ''))}>${raw(icon(MARK_ICONS[mark]))}<span class="sr-only">${labels[mark]}</span></label>`).join('');
}

/** Decimal places of the figures in the day tables, the same in every month. */
let digits = 1;

function entryRow({ date, value, set, delta, average, editing }) {
  const isEditing = editing === date;
  const hasWeight = value !== undefined;
  const day = dayLabel(date);
  const deltaTone = delta === null ? 'same' : trendOf(delta);

  // A day being corrected takes two lines, so the table never gets wider than the screen:
  // the weight on the first, the marks and the buttons on the second.
  if (isEditing) {
    return html`<tr class="is-editing"><td colspan="6"><div class="wd-edit">
      <div class="wd-edit-line"><strong class="wd-edit-day">${raw(day)}</strong>
        <input class="wd-input" name="weight" form="wd-row-form" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${hasWeight ? formatDecimal(value) : ''}"${raw(hasWeight ? ' required' : '')} placeholder="–" aria-label="${t('Weight in kg', 'Gewicht in kg')}"><span class="hint">kg</span>
        <span class="wd-edit-facts">${t('Change', 'Änderung')} <span data-direction="${deltaTone}">${delta === null ? '–' : signedDecimal(delta)}</span> · Ø 7 ${t('days', 'Tage')} ${average === undefined ? '–' : twoDecimals(average)}</span></div>
      <div class="wd-edit-line"><span class="wd-edit-marks">${raw(markEditors(set, 'wd-row-form'))}</span>
        ${raw(editActions())}</div>
    </div></td></tr>`;
  }

  return html`<tr><td>${raw(day)}</td><td class="num">${raw(hasWeight ? html`<strong>${fixedDecimal(value, digits)}<span class="unit"> kg</span></strong>` : '–')}</td>
    <td class="num" data-direction="${deltaTone}">${delta === null ? '–' : signedDecimal(delta, digits, true)}</td><td class="num wd-optional">${average === undefined ? '–' : fixedDecimal(average, digits)}</td>
    <td class="wd-marks">${raw(markSlots(set, false, true))}</td><td class="wd-actions">${raw(dayActions(date))}</td></tr>`;
}

/** The months with their facts and rows, the oldest first. */
function months({ fitness, all, average }, editing) {
  const dates = loggedDates(fitness).filter((date) => Object.hasOwn(fitness.weights, date) || markOrder().some((mark) => marksOf(fitness, date)[mark]));
  if (!dates.length) return [];
  digits = columnDigits(Object.values(fitness.weights));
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
  const listed = [...new Set(dates.map((date) => date.slice(0, 7)))];
  let previousStats = null;
  return listed.map((month) => {
    const stats = monthStats.get(month) ?? null;
    // The first month has no month before it: its change then runs from its first to its last entry.
    const base = previousStats ? previousStats.last.value : stats && stats.count > 1 ? stats.first.value : null;
    const change = stats && base !== null ? stats.last.value - base : null;
    if (stats) previousStats = stats;
    const own = dates.filter((date) => date.startsWith(month));
    const sets = own.map((date) => marksOf(fitness, date));
    const counts = markCounts(sets);
    const rows = own.map((date, index) => entryRow({ date, value: fitness.weights[date], set: sets[index], delta: deltas.get(date) ?? null, average: average.get(date), editing })).reverse();
    return {
      month, rows,
      average: stats ? kg(stats.average) : '',
      range: stats ? kg(stats.min, false) + ' – ' + kg(stats.max, false) + ' kg' : '',
      count: stats ? stats.count + ' ' + (stats.count === 1 ? t('weight', 'Gewicht') : t('weights', 'Gewichte')) : '',
      marks: markSlots(counts, true),
      change: change === null ? '' : html`<span class="figure-delta" data-direction="${trendOf(change)}">${signedDecimal(change)} kg</span>`
    };
  });
}

const columns = () => html`<th>${t('Day', 'Tag')}</th><th class="num">${t('Weight', 'Gewicht')}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num wd-optional">Ø 7 ${t('days', 'Tage')}</th><th>${t('Marks', 'Markiert')}</th><th></th>`;

function exportCsv() {
  const { fitness, today } = fitnessData(store.data);
  downloadTextFile('daymile-fitness-' + today + '.csv', fitnessCsv(fitness, language() === 'de' ? ',' : '.'), 'text/csv;charset=utf-8');
  notify(t('Fitness data exported', 'Fitness-Daten exportiert'));
}

const checkedMarks = (form) => Object.fromEntries(markOrder().map((mark) => [mark, mark === 'trained' ? Number(form.elements.trained?.value || 0) : Boolean(form.elements[mark]?.checked)]));

/** The command that saves the form of a new day (`adding`) or of the day being corrected. */
function save(form, date, adding) {
  const weightText = form.elements.weight?.value.trim() ?? '';
  const weight = weightText ? parseDecimal(weightText) : undefined;
  if (!adding) return { action: 'saveDay', date, weight, marks: checkedMarks(form) };
  const ticked = checkedMarks(form);
  if (weight === undefined && !markOrder().some((mark) => ticked[mark])) throw new Error(t('Enter a weight or tick a mark.', 'Trage ein Gewicht ein oder kreuze eine Markierung an.'));
  // Ticked marks are added to the marks the day already has.
  const existing = marksOf(store.data.fitness, date);
  const marks = markOrder().some((mark) => ticked[mark]) ? Object.fromEntries(markOrder().map((mark) => [mark, ticked[mark] || existing[mark]])) : undefined;
  return { action: 'saveDay', date, weight, marks };
}

/** The command and question to delete a day. */
function deletion(date) {
  const { fitness } = store.data;
  const weight = fitness.weights[date];
  const set = marksOf(fitness, date);
  const parts = [weight === undefined ? '' : kg(weight), ...markOrder().filter((mark) => set[mark]).map((mark) => MARK_LABELS()[mark] + (mark === 'trained' && set.trained > 1 ? ' ×' + set.trained : ''))].filter(Boolean).join(', ');
  return {
    command: { action: 'deleteDay', date },
    text: t('Everything logged on ' + formatDate(date) + ' (' + parts + ') will be deleted. This cannot be undone.',
      'Alles, was am ' + formatDate(date) + ' eingetragen ist (' + parts + '), wird gelöscht. Das lässt sich nicht rückgängig machen.')
  };
}

export const weightView = {
  key: 'weight', name: () => t('Weight', 'Gewicht'), title: () => t('Body weight in detail', 'Körpergewicht im Detail'),
  dataset, figures, charts, toolbar, tools, addFields, columns, months, save, deletion, exportCsv,
  /** A chart is drawn; the main one gets its tooltip. */
  drawn(key, width, context, container) { if (key === 'main') attachTooltip(container, width, context); },
  /** Returns whether the click changed the charts. */
  click({ wdOverlay }) {
    if (wdOverlay) overlay[wdOverlay] = !overlay[wdOverlay];
    return Boolean(wdOverlay);
  },
  clearAdded(form) { form.elements.weight.value = ''; },
  hasEntries: () => loggedDates(fitnessData(store.data).fitness).length > 0
};
