/**
 * Steps in detail: figures, charts and every day as tables per month, where days can be added later,
 * corrected and deleted (with a confirmation). It works like the body weight view and shares its chart parts.
 */
import { addDays, daysBetween } from '../../../model/calendar.mjs';
import { axisTicks, lastDays, loggingStreak, monthlySummary, movingAverage, summary, weeklySummary, weightSeries } from '../../../model/weight-stats.mjs';
import { chartFrame, empty, MARGIN, monthName, rangeLabel, RANGES, shortDay, shortMonth, verticalScale, xLabels, yAxis } from './chart-parts.mjs';
import { confirmAction, notify } from './dialogs.mjs';
import { fitnessData, stepsTargetOn } from './fitness.mjs';
import { escapeHtml, formatDate, formatDecimal, html, raw, signedDecimal, trendOf, weekdayOf } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { change, store } from './store.mjs';
import { remember, remembered } from './remember.mjs';

const dialog = document.querySelector('#steps-details');
const body = dialog.querySelector('#steps-details-body');
const controls = body.querySelector('.wd-controls');
const figures = body.querySelector('.wd-figures');
const charts = body.querySelector('.wd-charts');
const tables = body.querySelector('.wd-tables');

let range = remembered('stepsDetailsRange', 90);
let editing;
const openMonths = new Set(remembered('stepsDetailsMonths', []));
let latestMonthOpened = remembered('stepsDetailsMonths', null) !== null;

const count = (value) => formatDecimal(Math.round(value));

/* ----- Data for the chosen range ----- */

function dataset() {
  const data = fitnessData(store.data);
  const all = weightSeries(data.fitness.steps);
  return {
    data, all, points: lastDays(all, data.today, range),
    average: new Map(movingAverage(all, 7).map(({ date, value }) => [date, value])),
    // The target of a day is the milestone that was active then; `target` is today's.
    targetOn: (date) => stepsTargetOn(data, date),
    target: stepsTargetOn(data, data.today)
  };
}

/* ----- Figures ----- */

const cell = (label, value, note = '') =>
  html`<div class="stat-cell"><span class="stat-label">${label}</span><strong>${value}</strong>${raw(note ? '<span class="stat-note">' + escapeHtml(note) + '</span>' : '')}</div>`;

function figureGroup({ data, all, points, target, targetOn }) {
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
    if (target) cells.push(cell(t('Target reached', 'Ziel erreicht'), reached + ' / ' + stats.count, t('target now ', 'Ziel jetzt ') + count(target) + ' · ' + Math.round(reached / stats.count * 100) + ' % ' + t('(each day against its own milestone)', '(jeder Tag gegen sein damaliges Zwischenziel)')));
  }
  return html`<details class="wd-stats" open>
    <summary><span class="wd-stats-title">${raw(icon('gauge'))}${t('Figures', 'Kennzahlen')} · ${rangeLabel(range)}</span><span class="wd-stats-headline">${headline}</span></summary>
    <div class="stat-grid">${raw(cells.join(''))}</div></details>`;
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

function renderCharts() {
  if (!store.data) return;
  const context = dataset();
  const cards = [
    ['daily', t('Per day', 'Pro Tag'), t('One bar per day, the line is the average of the last 7 days. Bars below the target are paler.', 'Ein Balken pro Tag, die Linie ist der Durchschnitt der letzten 7 Tage. Balken unter dem Ziel sind heller.'), dailyChart],
    ['weeks', t('Weeks', 'Wochen'), t('The average per day in each week.', 'Der Durchschnitt pro Tag in jeder Woche.'), weekChart],
    ['months', t('Months', 'Monate'), t('The average per day in each month.', 'Der Durchschnitt pro Tag in jedem Monat.'), monthChart]
  ];
  charts.innerHTML = cards.map(([key, title, description]) => html`<section class="chart-card" data-card="${key}"><h3>${title}</h3><p class="hint">${description}</p><div class="chart-slot" data-slot="${key}"></div></section>`).join('');
  for (const [key, , , draw] of cards) {
    const slot = charts.querySelector('[data-slot="' + key + '"]');
    slot.innerHTML = draw(Math.max(240, Math.floor(slot.clientWidth) || 600), context);
  }
}

/* ----- Controls and tables ----- */

function renderControls() {
  const today = fitnessData(store.data).today;
  controls.innerHTML = html`<div class="wd-bar">
      <div class="segmented" role="group" aria-label="${t('Range', 'Zeitraum')}">${raw(RANGES.map((days) => html`<button type="button" data-sd-range="${days}" aria-pressed="${range === days}">${rangeLabel(days)}</button>`).join(''))}</div>
    </div>
    <details class="wd-add"${raw(Object.keys(store.data.fitness.steps).length ? '' : ' open')}><summary class="button secondary small">${raw(icon('plus'))}${t('Add or correct a day', 'Tag hinzufügen oder nachtragen')}</summary>
      <form autocomplete="off" class="wd-add-form" data-sd-form="add">
        <label class="field">${t('Date', 'Datum')}<input name="date" type="date" max="${today}" value="${today}" required></label>
        <label class="field">${t('Steps', 'Schritte')}<input name="steps" type="text" inputmode="numeric" pattern="[0-9]{1,6}" autocomplete="off" required></label>
        <button type="submit" class="button primary">${t('Save', 'Speichern')}</button>
        <p class="hint">${t('Steps on a day that already has some replace them.', 'Schritte an einem Tag, der schon welche hat, ersetzen sie.')}</p>
      </form></details>`;
}

function entryRow({ date, value, delta, average, target }) {
  const weekday = weekdayOf(date);
  const dayLabel = html`<span class="wd-weekday">${weekday}</span> ${Number(date.slice(8)) + '.'}`;
  // More steps are good: the colours of an increase and a decrease are the other way round than for the weight.
  const deltaTone = delta === null ? 'same' : trendOf(-delta);
  if (editing === date) {
    return html`<tr class="is-editing"><td colspan="5"><div class="wd-edit">
      <div class="wd-edit-line"><strong class="wd-edit-day">${raw(dayLabel)}</strong>
        <input class="wd-input" name="steps" form="sd-row-form" type="text" inputmode="numeric" pattern="[0-9]{1,6}" value="${value}" required aria-label="${t('Steps on ', 'Schritte am ') + formatDate(date)}">
        <span class="wd-actions"><button type="submit" form="sd-row-form" class="icon-button solid" aria-label="${t('Save', 'Speichern')}">${raw(icon('check'))}</button><button type="button" class="icon-button" data-sd-cancel aria-label="${t('Cancel', 'Abbrechen')}">${raw(icon('close'))}</button></span></div>
    </div></td></tr>`;
  }
  const actions = html`<button type="button" class="icon-button" data-sd-edit="${date}" aria-label="${t('Correct the day ', 'Tag korrigieren: ') + formatDate(date)}" title="${t('Correct', 'Korrigieren')}">${raw(icon('edit'))}</button><button type="button" class="icon-button danger" data-sd-delete="${date}" aria-label="${t('Delete the day ', 'Tag löschen: ') + formatDate(date)}" title="${t('Delete', 'Löschen')}">${raw(icon('remove'))}</button>`;
  return html`<tr><td>${raw(dayLabel)}</td><td class="num"><strong>${count(value)}</strong>${raw(target && value >= target ? ' <span class="steps-reached" title="' + t('Target reached', 'Ziel erreicht') + '">✓</span>' : '')}</td>
    <td class="num" data-direction="${deltaTone}">${delta === null ? '–' : signedDecimal(delta, 0)}</td><td class="num wd-optional">${average === undefined ? '–' : count(average)}</td><td class="wd-actions">${raw(actions)}</td></tr>`;
}

function monthSection(month, rows, stats, changeToBefore, open) {
  return html`<details class="wd-month" data-month="${month}"${raw(open ? ' open' : '')}>
    <summary><span class="wd-month-name">${monthName(month)}</span>
      <span class="wd-month-facts steps-month-facts">
        <span class="wd-avg">Ø <strong>${count(stats.average)}</strong></span>
        <span class="wd-range wd-optional">${t('total ', 'Summe ')}${count(stats.average * stats.count)}</span>
        <span class="wd-count wd-optional">${stats.count + ' ' + t('days', 'Tage')}</span>
        <span class="wd-change-slot">${raw(changeToBefore === null ? '' : html`<span class="figure-delta" data-direction="${trendOf(-changeToBefore)}">${signedDecimal(changeToBefore, 0)}</span>`)}</span>
      </span></summary>
    <table class="wd-table steps-table"><thead><tr><th>${t('Day', 'Tag')}</th><th class="num">${t('Steps', 'Schritte')}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num wd-optional">Ø 7 ${t('days', 'Tage')}</th><th></th></tr></thead>
      <tbody>${raw(rows.join(''))}</tbody></table></details>`;
}

function renderTables() {
  const { all, average, targetOn } = dataset();
  if (!all.length) {
    tables.innerHTML = html`<p class="hint">${t('Nothing logged yet. Add the first day above.', 'Noch nichts eingetragen. Trage oben den ersten Tag ein.')}</p>`;
    return;
  }
  const deltas = new Map(all.map(({ date, value }, index) => [date, index ? value - all[index - 1].value : null]));
  const stats = new Map(monthlySummary(all).map((month) => [month.month, month]));
  const months = [...stats.keys()];
  if (!latestMonthOpened) {
    openMonths.add(months.at(-1));
    latestMonthOpened = true;
  }
  let before = null;
  const sections = months.map((month) => {
    const own = stats.get(month);
    const changeToBefore = before ? own.average - before.average : null;
    before = own;
    const rows = all.filter(({ date }) => date.startsWith(month)).map(({ date, value }) => entryRow({ date, value, delta: deltas.get(date), average: average.get(date), target: targetOn(date) })).reverse();
    return monthSection(month, rows, own, changeToBefore, openMonths.has(month));
  });
  tables.innerHTML = html`<h3>${t('Days by month', 'Tage nach Monat')}</h3><form autocomplete="off" id="sd-row-form" data-sd-form="row"></form>` + sections.reverse().join('');
}

function renderAll() {
  const scrollTop = body.scrollTop;
  renderControls();
  figures.innerHTML = figureGroup(dataset());
  renderTables();
  renderCharts();
  body.scrollTop = scrollTop;
}

export function openStepsDetails() {
  if (!store.data) return;
  editing = undefined;
  if (!dialog.open) dialog.showModal();
  renderAll();
}

/** Called after every change: refresh unless a value is being typed. */
export function renderStepsDetails() {
  if (!dialog.open || !store.data) return;
  if (body.contains(document.activeElement) && document.activeElement.matches('input')) return;
  renderAll();
}

/* ----- Input ----- */

dialog.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { sdRange, sdEdit, sdDelete } = target.dataset;
  if (sdRange !== undefined) {
    range = Number(sdRange);
    remember('stepsDetailsRange', range);
    renderAll();
  } else if (sdEdit) {
    editing = sdEdit;
    renderTables();
    body.querySelector('.wd-input')?.select();
  } else if ('sdCancel' in target.dataset) {
    editing = undefined;
    renderTables();
  } else if (sdDelete) {
    confirmAction({
      command: { action: 'logSteps', date: sdDelete, steps: 0 },
      title: t('Delete this day?', 'Diesen Tag löschen?'),
      text: t('The steps of ' + formatDate(sdDelete) + ' (' + count(store.data.fitness.steps[sdDelete]) + ') will be deleted. This cannot be undone.',
        'Die Schritte vom ' + formatDate(sdDelete) + ' (' + count(store.data.fitness.steps[sdDelete]) + ') werden gelöscht. Das lässt sich nicht rückgängig machen.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Day deleted', 'Tag gelöscht')
    });
  }
});

dialog.addEventListener('toggle', (event) => {
  const { month } = event.target.dataset ?? {};
  if (month) {
    openMonths[event.target.open ? 'add' : 'delete'](month);
    remember('stepsDetailsMonths', [...openMonths]);
  }
}, true);

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const date = form.dataset.sdForm === 'add' ? form.elements.date.value : editing;
    const steps = form.elements.steps?.value.trim() ?? body.querySelector('[name="steps"][form="sd-row-form"]').value.trim();
    if (await change({ action: 'logSteps', date, steps })) {
      if (form.dataset.sdForm === 'add') {
        form.elements.steps.value = '';
        notify(t('Day saved', 'Tag gespeichert'));
      } else {
        editing = undefined;
        notify(t('Day corrected', 'Tag korrigiert'));
      }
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
