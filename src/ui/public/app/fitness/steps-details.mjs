/**
 * Steps in the detail view: how their values are written, their chart over time (a dot per day, the 7-day
 * average and the target) and the target figures. Everything else is the same as for the body weight (fitness-details.mjs).
 */
import { addDays, daysBetween } from '../../../../model/calendar.mjs';
import { axisTicks } from '../../../../model/fitness/weight-stats.mjs';
import { chartFrame, empty, MARGIN, shortDay, verticalScale, xLabels, yAxis } from './chart-parts.mjs';
import { laneHeight, laneTicks, sickBands, sickLegend } from './details-marks.mjs';
import { stepsTargetOn } from '../../../../model/fitness/last-days.mjs';
import { escapeHtml, formatDate, formatDecimal, html, raw, signedDecimal, trendOf } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';

const count = (value) => formatDecimal(Math.round(value));

/** Ticks from zero up to a little above the highest value or target. */
const stepTicks = (high) => axisTicks(0, Math.max(high, 1) * 1.12);

/** One dot per day with the 7-day average as a line and the target as a dashed line. */
function dailyChart(width, { data: state, points, average, marks }) {
  if (points.length < 2) return empty(t('Needs steps from at least two days.', 'Braucht Schritte von mindestens zwei Tagen.'));
  // The target of a day is the milestone that was active then; `target` is today's.
  const targetOn = (date) => stepsTargetOn(state, date);
  const target = targetOn(state.today);
  const frame = chartFrame(width, 300, laneHeight());
  const { ticks, min, max } = stepTicks(Math.max(target, ...points.map(({ value }) => value)));
  const y = verticalScale(frame, min, max);
  const first = points[0].date;
  const span = daysBetween(first, points.at(-1).date) + 1;
  const slot = frame.innerWidth / span;
  const x = (date) => MARGIN.left + slot * (daysBetween(first, date) + 0.5);
  const radius = Math.min(4, Math.max(1.6, slot * 0.35));
  const dots = points.map(({ date, value }) => `<g class="day-dot" data-reached="${value >= targetOn(date)}"><title>${escapeHtml(formatDate(date) + ': ' + count(value) + (targetOn(date) ? ' (' + Math.round(value / targetOn(date) * 100) + ' % ' + t('of ', 'von ') + count(targetOn(date)) + ')' : ''))}</title>` +
    `<circle cx="${x(date).toFixed(1)}" cy="${y(value).toFixed(1)}" r="${radius.toFixed(1)}"/></g>`).join('');
  const line = points.map(({ date }) => x(date).toFixed(1) + ',' + y(average.get(date)).toFixed(1)).join(' ');
  const levels = Array.from({ length: span }, (_, index) => [MARGIN.left + slot * index, MARGIN.left + slot * (index + 1), y(targetOn(addDays(first, index)))]);
  // The line starts where the target did.
  const targetSteps = target && targetOn(points.at(-1).date) ? `<polyline class="target-line" points="${levels.filter((_, index) => targetOn(addDays(first, index))).map(([from, to, level]) => from.toFixed(1) + ',' + level.toFixed(1) + ' ' + to.toFixed(1) + ',' + level.toFixed(1)).join(' ')}"/>` +
    `<text class="chart-label target-label" x="${frame.width - MARGIN.right}" y="${(levels.at(-1)[2] - 4).toFixed(1)}" text-anchor="end">${escapeHtml(t('Target ', 'Ziel ') + count(target))}</text>` : '';
  const labels = points.filter((_, index) => index % Math.max(1, Math.round(points.length / 8)) === 0).map(({ date }) => ({ x: x(date), label: shortDay(date) }));
  return html`<svg class="chart" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" role="img" aria-label="${t('Steps per day', 'Schritte pro Tag')}">
    ${raw(yAxis(frame, ticks, y))}${raw(sickBands(frame, x, Math.max(1.5, slot), marks, points))}${raw(xLabels(frame, labels, 56))}${raw(dots)}<polyline class="avg-line" points="${line}"/>${raw(targetSteps)}${raw(laneTicks(frame, x, Math.max(1.5, slot), marks, points))}</svg>
    <div class="chart-legend"><span><i class="swatch day-dots"></i>${t('Steps', 'Schritte')}</span><span><i class="swatch day-average"></i>${t('7-day average', '7-Tage-Durchschnitt')}</span>${raw(target ? '<span><i class="swatch target"></i>' + escapeHtml(t('Goal', 'Ziel')) + '</span>' : '')}${raw(sickLegend())}</div>`;
}

export const stepsView = {
  key: 'steps', none: 0, unit: '',
  name: () => t('Steps', 'Schritte'), title: () => t('Steps in detail', 'Schritte im Detail'),
  noun: (number) => number === 1 ? t('day', 'Tag') : t('days', 'Tage'),
  values: (fitness) => fitness.steps,
  number: count,
  signed: (value) => signedDecimal(value, 0),
  /** For the value on a narrow bar: thousands as "k". */
  short: (value) => Math.abs(value) < 1000 ? signedDecimal(value, 0) : signedDecimal(value / 1000, Math.abs(value) < 10000 ? 1 : 0) + 'k',
  // More steps are good: the colours of an increase and a decrease are the other way round than for the weight.
  tone: (change) => trendOf(-change),
  parse: (text) => text,
  inputLabel: () => t('Steps', 'Schritte'),
  addInput: () => html`<input name="steps" type="text" inputmode="numeric" pattern="[0-9]{1,6}" autocomplete="off">`,
  editInput: (value, date) => html`<input class="wd-input" name="steps" form="wd-row-form" type="text" inputmode="numeric" pattern="[0-9]{1,6}" value="${value ?? ''}"${raw(value === undefined ? '' : ' required')} placeholder="–" aria-label="${t('Steps on ', 'Schritte am ') + formatDate(date)}">`,
  digits: () => 0,
  valueCell(value, digits, date, data) {
    const target = stepsTargetOn(data, date);
    // The slot of the tick is there without a tick too, so the figures of the column stand below each other.
    const reached = Boolean(target && value >= target);
    return html`<strong>${count(value)}</strong><span class="steps-reached"${raw(reached ? ' title="' + t('Target reached', 'Ziel erreicht') + '"' : ' aria-hidden="true"')}>${reached ? '✓' : ''}</span>`;
  },
  /** A day without steps, with the same slot behind the dash. */
  emptyCell: '–<span class="steps-reached" aria-hidden="true"></span>',
  deltaCell: (delta) => signedDecimal(delta, 0),
  averageCell: (average) => count(average),
  /** On how many days the target was reached (each against its level then), and all steps together. */
  goalCells({ data, points }, stats) {
    const target = stepsTargetOn(data, data.today);
    const total = points.reduce((sum, { value }) => sum + value, 0);
    const cells = [[t('Total', 'Summe'), count(total), count(total / Math.max(1, stats.span) * 7) + ' ' + t('per week', 'pro Woche')]];
    if (target) {
      // Only days on which there was a target count.
      const aimed = points.filter(({ date }) => stepsTargetOn(data, date));
      const reached = aimed.filter(({ date, value }) => value >= stepsTargetOn(data, date)).length;
      cells.unshift([t('Target reached', 'Ziel erreicht'), reached + ' / ' + aimed.length, t('target now ', 'Ziel jetzt ') + count(target) + (aimed.length ? ' · ' + Math.round(reached / aimed.length * 100) + ' %' : ''), 'goal']);
    }
    return cells;
  },
  mainHint: (alcohol) => alcohol ? t('One dot per day, the average of the last 7 days, your target, and trainings, alcohol and sick days. Dots below the target are paler.', 'Ein Punkt pro Tag, der Durchschnitt der letzten 7 Tage, dein Ziel sowie Trainings, Alkohol- und Krankheitstage. Punkte unter dem Ziel sind heller.') :
    t('One dot per day, the average of the last 7 days, your target, and trainings and sick days. Dots below the target are paler.', 'Ein Punkt pro Tag, der Durchschnitt der letzten 7 Tage, dein Ziel sowie Trainings und Krankheitstage. Punkte unter dem Ziel sind heller.'),
  weekHint: () => t('Average of a week compared with the week before. Green: more steps, amber: fewer.', 'Durchschnitt einer Woche gegenüber der Woche davor. Grün: mehr Schritte, gelb: weniger.'),
  drawMain: dailyChart,
  drawn() {}
};
