/** The marks of a day (training, alcohol, sick) in the detail view; the same for body weight and steps. */
import { addDays } from '../../../../model/calendar.mjs';
import { loggedDates, marksOf, weekStartOf } from '../../../../model/fitness/fitness.mjs';
import { axisTicks } from '../../../../model/fitness/weight-stats.mjs';
import { chartFrame, clamp, empty, MARGIN, shortDay, verticalScale, xLabels, yAxis } from './chart-parts.mjs';
import { MARK_ICONS, MARK_LABELS, markOrder } from './fitness.mjs';
import { escapeHtml, formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';

/** Which marks the charts show. */
const overlay = { trained: true, alcohol: true, sick: true };
const LANE = 12;

export function toggleOverlay(mark) {
  overlay[mark] = !overlay[mark];
}

/** How often each mark was set in these days; training counts every session. */
export const markCounts = (sets) => Object.fromEntries(markOrder().map((mark) => [mark, mark === 'trained' ? sets.reduce((sum, set) => sum + set.trained, 0) : sets.filter((set) => set[mark]).length]));

/** The marked days from `first` to `today`, with how often each mark was set. */
export function marksIn(fitness, first, today) {
  const marks = new Map(loggedDates(fitness).filter((date) => date >= first && date <= today).map((date) => [date, marksOf(fitness, date)])
    .filter(([, set]) => markOrder().some((mark) => set[mark])));
  // Trainings are counted per session (xx = 2); alcohol and sick days per day.
  return { marks, counts: markCounts([...marks.values()]), trainedDays: [...marks.values()].filter((set) => set.trained).length };
}

/** "Sick · Trained ×2" for the marks of a day. */
export const markedText = (set) => markOrder().filter((mark) => set[mark]).map((mark) => MARK_LABELS()[mark] + (mark === 'trained' && set.trained > 1 ? ' ×' + set.trained : '')).join(' · ');

/* ----- In the chart over time: sick days as bands behind the data, trainings and alcohol as ticks below it ----- */

const lanes = () => ['trained', 'alcohol'].filter((mark) => overlay[mark] && markOrder().includes(mark));

/** Additional height a chart needs for the lanes. */
export const laneHeight = () => lanes().length * LANE;

const within = (marks, points) => [...marks].filter(([date]) => date >= points[0].date && date <= points.at(-1).date);

export function sickBands(frame, x, dayWidth, marks, points) {
  if (!overlay.sick) return '';
  return within(marks, points).filter(([, set]) => set.sick).map(([date]) => {
    const left = clamp(x(date) - dayWidth / 2, MARGIN.left, MARGIN.left + frame.innerWidth - dayWidth);
    return `<rect class="chart-sick" x="${left.toFixed(1)}" y="${MARGIN.top}" width="${dayWidth.toFixed(1)}" height="${frame.innerHeight}"><title>${escapeHtml(formatDate(date) + ' · ' + MARK_LABELS().sick)}</title></rect>`;
  }).join('');
}

export function laneTicks(frame, x, dayWidth, marks, points) {
  const entries = within(marks, points);
  return lanes().map((key, lane) => {
    const top = MARGIN.top + frame.innerHeight + 6 + lane * LANE;
    const ticks = entries.filter(([, set]) => set[key]).map(([date, set]) => {
      const left = clamp(x(date) - dayWidth * 0.35, MARGIN.left, MARGIN.left + frame.innerWidth - dayWidth * 0.7);
      return `<rect class="chart-lane ${key}${key === 'trained' && set.trained > 1 ? ' two' : ''}" x="${left.toFixed(1)}" y="${top}" width="${Math.max(1.5, dayWidth * 0.7).toFixed(1)}" height="8" rx="1"><title>${escapeHtml(formatDate(date) + ' · ' + MARK_LABELS()[key] + (key === 'trained' && set.trained > 1 ? ' ×' + set.trained : ''))}</title></rect>`;
    }).join('');
    return `<text class="chart-label" x="${MARGIN.left - 7}" y="${top + 7}" text-anchor="end">${escapeHtml(MARK_LABELS()[key])}</text>${ticks}`;
  }).join('');
}

export const sickLegend = () => overlay.sick ? '<span><i class="swatch sick"></i>' + escapeHtml(MARK_LABELS().sick) + '</span>' : '';

/* ----- Switches, the weekly chart of the marks and the inputs ----- */

/** Switches for the marks the charts show, with how often each was set in the range. */
export function markToolbar(counts) {
  const labels = MARK_LABELS();
  return html`<div class="chart-toolbar" role="group" aria-label="${t('Show in the charts', 'In den Diagrammen zeigen')}">
    <span class="chart-toolbar-title">${t('Show in the charts', 'In den Diagrammen zeigen')}</span>
    ${raw(markOrder().map((mark) => html`<button type="button" class="overlay-toggle" data-wd-overlay="${mark}" data-mark="${mark}" aria-pressed="${overlay[mark]}"><span class="overlay-name">${raw(icon(MARK_ICONS[mark]))}${labels[mark]}</span><span class="mark-count">${counts[mark]}</span></button>`).join(''))}</div>`;
}

/** Trainings, alcohol days and sick days per week as grouped bars. */
function activityChart(width, { marks, first, data }) {
  const shown = markOrder().filter((mark) => overlay[mark]);
  if (!marks.size || !shown.length) return empty(t('Nothing marked in this range. Mark today on the Fitness page, or fill in the table below.', 'In diesem Zeitraum ist nichts markiert. Markiere heute auf der Fitness-Seite, oder trage es unten in der Tabelle ein.'));
  const weekStart = preferences().weekStart;
  const weeks = [];
  for (let from = weekStartOf(first, weekStart); from <= data.today; from = addDays(from, 7)) {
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

/** The chart card of the marks, as `[key, title, description, draw]`. */
export const activityCard = () => ['activity', preferences().fitnessAlcohol ? t('Trainings, alcohol and sick days', 'Training, Alkohol und Krankheit') : t('Trainings and sick days', 'Training und Krankheit'),
  t('How many days per week were marked.', 'Wie viele Tage pro Woche markiert waren.'), activityChart];

/** Inputs for the marks of a day, in the usual order: tick boxes for alcohol and sick, the number of trainings (0 to 3). `formId` ties them to a form elsewhere. */
export function markEditors(set, formId = '') {
  const labels = MARK_LABELS();
  const form = formId ? ' form="' + formId + '"' : '';
  const options = [0, 1, 2, 3].map((count) => '<option value="' + count + '"' + (set.trained === count ? ' selected' : '') + '>' + (count ? count + '×' : '–') + '</option>').join('');
  return markOrder().map((mark) => mark === 'trained' ?
    html`<label class="mark-select" data-mark="trained" title="${labels.trained}">${raw(icon(MARK_ICONS.trained))}<span class="sr-only">${labels.trained}</span><select name="trained"${raw(form)} aria-label="${labels.trained}">${raw(options)}</select></label>` :
    html`<label class="mark-toggle" data-mark="${mark}" title="${labels[mark]}"><input type="checkbox" name="${mark}"${raw(form + (set[mark] ? ' checked' : ''))}>${raw(icon(MARK_ICONS[mark]))}<span class="sr-only">${labels[mark]}</span></label>`).join('');
}

export const checkedMarks = (form) => Object.fromEntries(markOrder().map((mark) => [mark, mark === 'trained' ? Number(form.elements.trained?.value || 0) : Boolean(form.elements[mark]?.checked)]));
