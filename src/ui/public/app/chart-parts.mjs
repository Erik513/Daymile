/** Pieces shared by the detail views of the body weight and the steps: formatting, ranges and the frame, axes and labels of a chart. */
import { axisTicks, roundTo } from '../../../model/weight-stats.mjs';
import { escapeHtml, formatDate, formatDecimal, html, raw, weekdayOf } from './format.mjs';
import { icon } from './icons.mjs';
import { locale, t } from './i18n.mjs';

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
export function yAxis(frame, ticks, scale) {
  return ticks.map((tick) => `<line class="chart-grid" x1="${MARGIN.left}" x2="${frame.width - MARGIN.right}" y1="${scale(tick).toFixed(1)}" y2="${scale(tick).toFixed(1)}"/>` +
    `<text class="chart-label" x="${MARGIN.left - 7}" y="${(scale(tick) + 3.5).toFixed(1)}" text-anchor="end">${escapeHtml(formatDecimal(roundTo(tick, 2)))}</text>`).join('');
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

/* ----- Parts of the day tables of the weight and steps details ----- */

/** "Mo 5." in the first column of a day. */
export const dayLabel = (date) => html`<span class="wd-weekday">${weekdayOf(date)}</span> ${Number(date.slice(8)) + '.'}`;
/** Correct and delete for a day; `prefix` tells the two dialogs' buttons apart (wd, sd). */
export const dayActions = (prefix, date) => html`<button type="button" class="icon-button" data-${prefix}-edit="${date}" aria-label="${t('Correct the day ', 'Tag korrigieren: ') + formatDate(date)}" title="${t('Correct', 'Korrigieren')}">${raw(icon('edit'))}</button><button type="button" class="icon-button danger" data-${prefix}-delete="${date}" aria-label="${t('Delete the day ', 'Tag löschen: ') + formatDate(date)}" title="${t('Delete', 'Löschen')}">${raw(icon('remove'))}</button>`;
/** Save and cancel of a day being corrected. */
export const editActions = (prefix) => html`<span class="wd-actions"><button type="submit" form="${prefix}-row-form" class="icon-button solid" aria-label="${t('Save', 'Speichern')}">${raw(icon('check'))}</button><button type="button" class="icon-button" data-${prefix}-cancel aria-label="${t('Cancel', 'Abbrechen')}">${raw(icon('close'))}</button></span>`;
