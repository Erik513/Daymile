/** Pieces shared by the detail views of the body weight and the steps: formatting, ranges and the frame, axes and labels of a chart. */
import { axisTicks, monthlySummary, roundTo, weekdayDeviation, weeklySummary } from '../../../../model/fitness/weight-stats.mjs';
import { flag, escapeHtml, formatDate, formatDecimal, html, raw, signedDecimal, trendOf, weekdayName, weekdayOf } from '../core/format.mjs';
import { icon } from '../core/icons.mjs';
import { locale, t } from '../core/i18n.mjs';
import { preferences } from '../core/preferences.mjs';

const dateFormat = (options) => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', ...options });
export const monthName = (month) => dateFormat({ month: 'long', year: 'numeric' }).format(new Date(month + '-01T00:00:00Z'));
export const shortMonth = (month) => dateFormat({ month: 'short', year: '2-digit' }).format(new Date(month + '-01T00:00:00Z'));
export const shortDay = (date) => dateFormat({ day: 'numeric', month: 'short' }).format(new Date(date + 'T00:00:00Z'));
export const rangeLabel = (days) => ({ 30: t('1 month', '1 Monat'), 90: t('3 months', '3 Monate'), 180: t('6 months', '6 Monate'), 365: t('1 year', '1 Jahr'), 0: t('All', 'Alles') })[days];
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export const RANGES = [30, 90, 180, 365, 0];

export const MARGIN = { left: 50, right: 14, top: 26, bottom: 28 };

/** Axis ticks with some room above and below, so bars, points and their value labels never reach the frame. */
export function paddedTicks(low, high, count = 5) {
  const span = high - low || 1;
  return axisTicks(low - span * 0.06, high + span * 0.16, count);
}

/** `extra` is additional height below the plot (lanes for marks). */
export function chartFrame(width, height, extra = 0) {
  return { width, height: height + extra, innerWidth: width - MARGIN.left - MARGIN.right, innerHeight: height - MARGIN.top - MARGIN.bottom };
}

/** Horizontal grid lines and value labels on the left. */
export function yAxis(frame, ticks, scale, number = formatDecimal) {
  return ticks.map((tick) => `<line class="chart-grid" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${scale(tick).toFixed(1)}" y2="${scale(tick).toFixed(1)}"/>` +
    `<text class="chart-label" x="${MARGIN.left - 7}" y="${(scale(tick) + 3.5).toFixed(1)}" text-anchor="end">${escapeHtml(number(roundTo(tick, 2)))}</text>`).join('');
}

/** Labels along the bottom, thinned so they never touch. */
export function xLabels(frame, items, minGap = 52) {
  const every = Math.max(1, Math.ceil(minGap / (frame.innerWidth / Math.max(1, items.length))));
  return items.filter((_, index) => index % every === 0)
    .map(({ x, label }) => `<text class="chart-label" x="${clamp(x, MARGIN.left + 14, frame.width - 22).toFixed(1)}" y="${frame.height - 8}" text-anchor="middle">${escapeHtml(label)}</text>`).join('');
}

/** Maps a value to a vertical position inside the plot. */
export const verticalScale = (frame, min, max) => (value) => clamp(MARGIN.top + (1 - (value - min) / (max - min)) * frame.innerHeight, MARGIN.top, MARGIN.top + frame.innerHeight);

export const empty = (message) => html`<p class="hint chart-empty">${message}</p>`;

/** Zero-centred bars (above and below) for a list of `{ label, value, title }`; `tone` colours a value, `format` writes it. */
export function deviationChart(width, items, { height = 220, valueLabels = false, minGap = 46, ariaLabel, format = signedDecimal, tone = trendOf }) {
  const frame = chartFrame(width, height);
  const limit = Math.max(...items.map(({ value }) => Math.abs(value)), 0.1);
  const { ticks, min, max } = axisTicks(-limit * 1.25, limit * 1.25, 4);
  const y = verticalScale(frame, min, max);
  const slot = frame.innerWidth / items.length;
  const barWidth = Math.min(36, Math.max(3, slot * 0.62));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  // Long numbers get smaller type where the bars are narrow, and are left to the tooltip where they would still run into each other.
  const longest = Math.max(...items.map(({ value }) => format(value).length));
  const showValues = slot >= longest * 6.4 || (valueLabels && slot >= longest * 5.2);
  const tight = longest * 6.4 > slot ? ' tight' : '';
  const bars = items.map((item, index) => `<g class="dev-bar" data-direction="${tone(item.value)}"><title>${escapeHtml(item.title)}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${Math.min(y(item.value), y(0)).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(1.5, Math.abs(y(item.value) - y(0))).toFixed(1)}" rx="2"/>` +
    (showValues ? `<text class="chart-value${tight}" x="${centre(index).toFixed(1)}" y="${clamp(item.value >= 0 ? y(item.value) - 5 : y(item.value) + 13, 13, frame.height - MARGIN.bottom - 3).toFixed(1)}" text-anchor="middle">${escapeHtml(format(item.value))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${ariaLabel}">
    ${raw(yAxis(frame, ticks, y))}<line class="chart-zero" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
    ${raw(xLabels(frame, items.map((item, index) => ({ x: centre(index), label: item.label })), minGap))}${raw(bars)}</svg>`;
}

/* The charts that body weight and steps share; `view` writes the values (`number`, `signed`, `unit`) and colours a change (`tone`). */

/** One bar per month from its lowest to its highest value, with the average marked. */
export function monthChart(width, points, { number, unit }) {
  const months = monthlySummary(points);
  if (months.length < 2) return empty(t('Needs entries from at least two months.', 'Braucht Einträge aus mindestens zwei Monaten.'));
  const frame = chartFrame(width, 240);
  const { ticks, min, max } = paddedTicks(Math.min(...months.map(({ min: low }) => low)), Math.max(...months.map(({ max: high }) => high)));
  const y = verticalScale(frame, min, max);
  const slot = frame.innerWidth / months.length;
  const barWidth = Math.min(34, Math.max(4, slot * 0.6));
  const centre = (index) => MARGIN.left + slot * (index + 0.5);
  const showValues = slot >= Math.max(40, ...months.map(({ average }) => number(average).length * 6.4));
  const bars = months.map((month, index) => `<g class="month-bar"><title>${escapeHtml(monthName(month.month) + ': Ø ' + number(month.average) + unit + ' (' + number(month.min) + ' – ' + number(month.max) + ', ' + month.count + ')')}</title>` +
    `<rect x="${(centre(index) - barWidth / 2).toFixed(1)}" y="${y(month.max).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(3, y(month.min) - y(month.max)).toFixed(1)}" rx="3"/>` +
    `<line x1="${(centre(index) - barWidth / 2 - 2).toFixed(1)}" x2="${(centre(index) + barWidth / 2 + 2).toFixed(1)}" y1="${y(month.average).toFixed(1)}" y2="${y(month.average).toFixed(1)}"/>` +
    (showValues ? `<text class="chart-value" x="${centre(index).toFixed(1)}" y="${Math.max(13, y(month.max) - 6).toFixed(1)}" text-anchor="middle">${escapeHtml(number(month.average))}</text>` : '') + '</g>').join('');
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Range per month', 'Spanne pro Monat')}">
    ${raw(yAxis(frame, ticks, y, number))}${raw(xLabels(frame, months.map((month, index) => ({ x: centre(index), label: shortMonth(month.month) })), 46))}${raw(bars)}</svg>`;
}

/** The average of each week compared with the week before. */
export function changeChart(width, points, { number, signed, short = signed, unit, tone }) {
  const weeks = weeklySummary(points, preferences().weekStart).filter(({ change }) => change !== null).slice(-52);
  if (weeks.length < 2) return empty(t('Needs entries from at least three weeks.', 'Braucht Einträge aus mindestens drei Wochen.'));
  return deviationChart(width, weeks.map((week) => ({ label: shortDay(week.from), value: week.change,
    title: t('Week of ', 'Woche ab ') + formatDate(week.from) + ': Ø ' + number(week.average) + unit + ' (' + signed(week.change) + unit + ', ' + week.count + ')' })),
    { ariaLabel: t('Change per week', 'Veränderung pro Woche'), minGap: 56, format: short, tone });
}

/** How far each weekday's average lies from the overall one. */
export function weekdayChart(width, points, { number, signed, short = signed, unit, tone }) {
  const days = weekdayDeviation(points).filter(({ count }) => count > 0);
  if (days.length < 3 || points.length < 14) return empty(t('Needs at least two weeks of entries.', 'Braucht mindestens zwei Wochen Einträge.'));
  return deviationChart(width, days.map((day) => ({ label: weekdayName(day.weekday), value: day.deviation,
    title: weekdayName(day.weekday, 'long') + ': Ø ' + number(day.average) + unit + ' (' + day.count + ')' })),
    { height: 200, valueLabels: true, minGap: 22, ariaLabel: t('By weekday', 'Nach Wochentag'), format: short, tone });
}

/* ----- Parts of the day tables of the weight and steps details ----- */

/** "Mo 5." in the first column of a day. */
export const dayLabel = (date) => html`<span class="wd-weekday">${weekdayOf(date)}</span> ${Number(date.slice(8)) + '.'}`;
/** Correct and delete for a day. */
export const dayActions = (date, deletable = true) => html`<button type="button" class="icon-button" data-wd-edit="${date}" aria-label="${t('Correct the day ', 'Tag korrigieren: ') + formatDate(date)}" title="${t('Correct', 'Korrigieren')}">${raw(icon('edit'))}</button><button type="button" class="icon-button danger" data-wd-delete="${date}"${flag('disabled', !deletable)} aria-label="${t('Delete the day ', 'Tag löschen: ') + formatDate(date)}" title="${t('Delete', 'Löschen')}">${raw(icon('remove'))}</button>`;
/** Save and cancel of a day being corrected. */
export const editActions = () => html`<span class="wd-actions"><button type="submit" form="wd-row-form" class="icon-button solid" aria-label="${t('Save', 'Speichern')}">${raw(icon('check'))}</button><button type="button" class="icon-button" data-wd-cancel aria-label="${t('Cancel', 'Abbrechen')}">${raw(icon('close'))}</button></span>`;

/**
 * Exact values of a chart: holding, tapping or pointing at it shows the entry nearest to the finger, with a line and a
 * dot. `at(index)` gives its place in the chart ({x, y}), `text(index)` what the box says.
 */
export function attachReader(wrap, { width, height, count, at, text }) {
  const svg = wrap.querySelector('svg');
  const tip = wrap.querySelector('.chart-tip');
  const cursor = svg.querySelector('.chart-cursor');
  const dot = svg.querySelector('.chart-cursor-dot');
  const hide = () => {
    tip.hidden = true;
    cursor.style.display = dot.style.display = 'none';
  };
  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    const pointer = (event.clientX - rect.left) * (width / rect.width);
    let index = 0;
    for (let candidate = 1; candidate < count; candidate++) if (Math.abs(at(candidate).x - pointer) < Math.abs(at(index).x - pointer)) index = candidate;
    const { x, y } = at(index);
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    cursor.style.display = dot.style.display = '';
    tip.innerHTML = text(index);
    tip.hidden = false;
    const tipWidth = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(4, x * (rect.width / width) - tipWidth / 2), rect.width - tipWidth - 4) + 'px';
    tip.style.top = Math.max(0, y * (rect.height / height) - tip.offsetHeight - 14) + 'px';
  };
  wrap.addEventListener('pointermove', show);
  wrap.addEventListener('pointerdown', show);
  wrap.addEventListener('pointerleave', hide);
}

/** The line and the dot that attachReader moves, inside the chart's svg. */
export const readerMarks = (frame) => `<line class="chart-cursor" y1="${MARGIN.top}" y2="${MARGIN.top + frame.innerHeight}" style="display:none"/><circle class="chart-cursor-dot" r="5" style="display:none"/>`;
