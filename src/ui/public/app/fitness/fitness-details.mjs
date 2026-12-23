/**
 * Body weight and steps in detail, one view with a switch between the two. Both have the same layout: figures,
 * charts and every day as tables per month, where days can be added later, corrected and deleted (with a
 * confirmation), plus import and export. What differs (formats and the chart over time) is in weight-details.mjs
 * and steps-details.mjs.
 */
import { fitnessCsv, fitnessJson } from '../../../../model/fitness/export.mjs';
import { marksOf } from '../../../../model/fitness/fitness.mjs';
import { calendarPeriod, detailsDataset, figureStats, everyDate, listedDates as modelListedDates } from '../../../../model/fitness/details.mjs';
import { monthlySummary } from '../../../../model/fitness/weight-stats.mjs';
import { addDays, addMonths } from '../../../../model/shared/calendar.mjs';
import { dateFields } from '../ui/date-dialog.mjs';
import { downloadTextFile } from '../ui/download.mjs';
import { changeChart, dayActions, dayLabel, editActions, monthChart, monthName, rangeLabel, RANGES, shortDay, weekdayChart } from './chart-parts.mjs';
import { activityCard, checkedMarks, markCounts, markEditors, markedText, marksIn, markToolbar, toggleOverlay } from './details-marks.mjs';
import { confirmAction, notify } from '../ui/dialogs.mjs';
import { fitnessData, MARK_LABELS, markOrder, markSlots } from './fitness.mjs';
import { escapeHtml, flag, formatDate, formatDecimal, html, raw } from '../core/format.mjs';
import { language, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { stepsView } from './steps-details.mjs';
import { change, store } from '../core/store.mjs';
import { weightView } from './weight-details.mjs';
import { enter } from '../ui/motion.mjs';
import { dateInput } from '../ui/date-dialog.mjs';

const dialog = document.querySelector('#fitness-details');
const heading = dialog.querySelector('#fitness-details-title');
const viewSwitch = dialog.querySelector('[data-details="views"]');
const rangeSwitch = dialog.querySelector('[data-details="ranges"]');
const body = dialog.querySelector('#fitness-details-body');
const controls = body.querySelector('.wd-controls');
const figures = body.querySelector('.wd-figures');
const mainChart = body.querySelector('.wd-main');
const menu = dialog.querySelector('.wd-menu');
menu.querySelector('summary').innerHTML = icon('more');
const charts = body.querySelector('.wd-charts');
const tables = body.querySelector('.wd-tables');

const VIEWS = [weightView, stepsView];
const MONTH_KEYS = { weight: 'weightDetailsMonths', steps: 'stepsDetailsMonths' };

let view = VIEWS.find(({ key }) => key === remembered('detailsView', 'weight')) ?? weightView;
/** A number of days (0 = all), 'month', 'year' or 'custom'. */
let range = remembered('detailsRange', 180);
/** For a chosen calendar month or year: which one (the current one until stepped). */
const chosen = {};
let custom = remembered('detailsPeriod', null);
/** The chosen two days; the last 30 until they are changed in the calendar. */
const customPeriod = (today) => custom ?? { from: addDays(today, -29), to: today };
/** Whether the group of figures is unfolded (it starts folded so the charts come first). */
let statsOpen = remembered('detailsFigures', false);
let editing;

/* ----- Data for the chosen range ----- */

const listedDates = (fitness) => modelListedDates(fitness, view.values(fitness), markOrder());

const keyLength = { month: 7, year: 4 };
/** The shown month or year, between that of the first entry and today's. */
function periodKey(kind) {
  const { fitness, today } = fitnessData(store.data);
  const length = keyLength[kind];
  const latest = today.slice(0, length);
  const earliest = (listedDates(fitness)[0] ?? today).slice(0, length);
  const key = chosen[kind] ?? latest;
  return { key: key > latest ? latest : key < earliest ? earliest : key, earliest, latest };
}

/** The first and last day to show, or null for the last so many days (`range` is then their number). */
function period(today) {
  if (keyLength[range]) return calendarPeriod(periodKey(range).key, today);
  return range === 'custom' ? customPeriod(today) : null;
}

function periodLabel() {
  if (range === 'month') return monthName(periodKey(range).key);
  if (range === 'year') return periodKey(range).key;
  if (range !== 'custom') return rangeLabel(range);
  const { from, to } = customPeriod(fitnessData(store.data).today);
  return shortDay(from) + ' – ' + shortDay(to);
}

/** The data of the shown view for the chosen days (see model/fitness/details.mjs). */
function dataset() {
  const data = fitnessData(store.data);
  return detailsDataset({ data, values: view.values(data.fitness), range: Number(range) || 0, period: period(data.today), order: markOrder() });
}

/* ----- Figures ----- */

function cell(label, value, note = '', tone = '') {
  return html`<div class="stat-cell"${raw(tone ? ' data-tone="' + tone + '"' : '')}><span class="stat-label">${label}</span><strong>${value}</strong>${raw(note ? '<span class="stat-note">' + escapeHtml(note) + '</span>' : '')}</div>`;
}

/** The figures as compact cells; the headline carries the essentials. */
function figureCells(context) {
  const { points, counts, trainedDays, span } = context;
  const { number, signed, unit } = view;
  const { stats, trend, overallChange, streak, shares, trainedPerWeek } = figureStats(context);
  const cells = [];
  let headline = t('no entries in this range', 'keine Einträge in diesem Zeitraum');
  if (stats) {
    const days = range ? periodLabel() : t('all entries', 'alle Einträge');
    const perWeek = trend === null ? '' : signed(trend) + unit + ' / ' + t('week', 'Woche');
    headline = [number(stats.last.value) + unit, signed(stats.change) + unit, perWeek].filter(Boolean).join(' · ');
    cells.push(
      cell(context.last === context.data.today ? t('Current', 'Aktuell') : t('Last', 'Zuletzt'), number(stats.last.value) + unit, formatDate(stats.last.date)),
      cell(t('Change', 'Veränderung'), signed(stats.change) + unit, t('since ', 'seit ') + shortDay(stats.first.date) + ' (' + days + ') · ' + t('overall ', 'gesamt ') + signed(overallChange) + unit, view.tone(stats.change)),
      cell(t('Average', 'Durchschnitt'), number(stats.average) + unit, t('median ', 'Median ') + number(stats.median) + ' · ± ' + number(stats.deviation)),
      cell(t('Range', 'Spanne'), number(stats.min.value) + ' – ' + number(stats.max.value) + unit, t('low ', 'tief ') + shortDay(stats.min.date) + ' · ' + t('high ', 'hoch ') + shortDay(stats.max.date)),
      cell(t('Trend', 'Trend'), perWeek || '–', trend === null ? t('needs 5 entries in 4 weeks', 'braucht 5 Einträge in 4 Wochen') : context.last === context.data.today ? t('last 4 weeks', 'letzte 4 Wochen') : t('4 weeks to ', '4 Wochen bis ') + shortDay(context.last), trend === null ? '' : view.tone(trend)),
      cell(t('Logged', 'Eingetragen'), String(stats.count), Math.round(stats.coverage * 100) + ' % ' + t('of ', 'von ') + stats.span + ' ' + t('days', 'Tagen') + (streak === null ? '' : ' · ' + t('streak ', 'Serie ') + streak))
    );
    for (const [label, value, note, tone] of view.goalCells(context, stats, trend)) cells.push(cell(label, value, note, tone));
  }
  const labels = MARK_LABELS();
  const share = (kind) => shares[kind] + ' % ' + t('of ', 'von ') + span + ' ' + t('days', 'Tagen');
  if (preferences().fitnessAlcohol) cells.push(cell(labels.alcohol, String(counts.alcohol), share('alcohol'), 'mark-alcohol'));
  cells.push(
    cell(labels.sick, String(counts.sick), share('sick'), 'mark-sick'),
    cell(labels.trained, String(counts.trained), trainedDays + ' ' + t('days', 'Tage') + ' · ' + formatDecimal(trainedPerWeek) + ' ' + t('per week', 'pro Woche'), 'mark-trained')
  );
  return { headline, cells };
}

function renderFigures() {
  const { headline, cells } = figureCells(dataset());
  figures.innerHTML = html`<details class="wd-stats" data-wd-stats${flag('open', statsOpen)}>
    <summary><span class="wd-stats-title">${raw(icon('gauge'))}${t('Figures', 'Kennzahlen')} · ${periodLabel()}</span><span class="wd-stats-headline">${headline}</span></summary>
    <div class="stat-grid">${raw(cells.join(''))}</div></details>`;
}

/* ----- Charts ----- */

/** The cards in the same order for both: over time, months, weeks, weekdays and the marks. */
const chartCards = () => [
  ['main', t('Development', 'Verlauf'), view.mainHint(preferences().fitnessAlcohol), view.drawMain],
  ['months', t('Months', 'Monate'), t('From the lowest to the highest value of each month; the line marks the average.', 'Vom niedrigsten bis zum höchsten Wert eines Monats; die Linie zeigt den Durchschnitt.'), (width, context) => monthChart(width, context.points, view)],
  ['weeks', t('Change per week', 'Veränderung pro Woche'), view.weekHint(), (width, context) => changeChart(width, context.points, view)],
  ['weekdays', t('By weekday', 'Nach Wochentag'), t('How far the average of each weekday lies from your overall average.', 'Wie weit der Durchschnitt jedes Wochentags von deinem Gesamtdurchschnitt abweicht.'), (width, context) => weekdayChart(width, context.points, view)],
  activityCard()
];

/** Each chart is drawn at the width of its own card, so text keeps its size in one or two columns. */
function renderCharts() {
  if (!store.data) return;
  const context = dataset();
  const cards = chartCards();
  const card = ([key, title, description]) => html`<section class="chart-card" data-card="${key}"><h3>${title}</h3><p class="hint">${description}</p><div class="chart-slot" data-slot="${key}"></div></section>`;
  // The chart over time comes first, above the figures; the others follow below.
  mainChart.innerHTML = card(cards[0]) + markToolbar(context.counts);
  charts.innerHTML = cards.slice(1).map(card).join('');
  for (const [key, , , draw] of cards) {
    const slot = body.querySelector('[data-slot="' + key + '"]');
    const width = Math.max(240, Math.floor(slot.clientWidth) || 600);
    slot.innerHTML = draw(width, context);
    if (key === 'main') view.drawn(slot, width, context);
  }
}

/* ----- Tables ----- */

function entryRow({ date, value, set, delta, average, digits, data }) {
  const day = dayLabel(date);
  const hasValue = value !== undefined;
  const tone = delta === null ? 'same' : view.tone(delta);

  // A day being corrected takes two lines, so the table never gets wider than the screen:
  // the value on the first, the marks and the buttons on the second.
  if (editing === date) {
    return html`<tr class="is-editing"><td colspan="6"><div class="wd-edit">
      <div class="wd-edit-line"><strong class="wd-edit-day">${raw(day)}</strong>
        ${raw(view.editInput(value, date))}
        <span class="wd-edit-facts">${t('Change', 'Änderung')} <span data-direction="${tone}">${delta === null ? '–' : view.signed(delta)}</span> · Ø 7 ${t('days', 'Tage')} ${average === undefined ? '–' : view.number(average)}</span></div>
      <div class="wd-edit-line"><span class="wd-edit-marks">${raw(markEditors(set, 'wd-row-form'))}</span>
        ${raw(editActions())}</div>
    </div></td></tr>`;
  }

  return html`<tr><td>${raw(day)}</td><td class="num">${raw(hasValue ? view.valueCell(value, digits, date, data) : view.emptyCell ?? '–')}</td>
    <td class="num" data-direction="${tone}">${delta === null ? '–' : view.deltaCell(delta, digits)}</td><td class="num wd-optional">${average === undefined ? '–' : view.averageCell(average, digits)}</td>
    <td class="wd-marks">${raw(markSlots(set, false, true))}</td><td class="wd-actions">${raw(dayActions(date, hasValue || markOrder().some((mark) => set[mark])))}</td></tr>`;
}

/**
 * A month in two lines, folded or open: its name on the first; on the second one row of columns that is the same for every
 * month, so everything lines up: the average on the left, then range and count, the three marks in fixed slots
 * (alcohol, sick, trained) and the change to the month before at the far right.
 */
function monthSection(month, rows, stats, difference, counts, open) {
  const { number, signed, unit } = view;
  return html`<details class="wd-month" data-month="${month}"${flag('open', open)}>
    <summary><span class="wd-month-name">${monthName(month)}</span>
      <span class="wd-month-facts">
        <span class="wd-avg">${raw(stats ? 'Ø <strong>' + escapeHtml(number(stats.average) + unit) + '</strong>' : '')}</span>
        <span class="wd-range wd-optional">${stats ? number(stats.min) + ' – ' + number(stats.max) + unit : ''}</span>
        <span class="wd-count wd-optional">${stats ? stats.count + ' ' + view.noun(stats.count) : ''}</span>
        ${raw(markSlots(counts, true))}
        <span class="wd-change-slot">${raw(difference === null ? '' : html`<span class="figure-delta" data-direction="${view.tone(difference)}">${signed(difference)}${unit}</span>`)}</span>
      </span></summary>
    <table class="wd-table"><thead><tr><th>${t('Day', 'Tag')}</th><th class="num">${view.name()}</th><th class="num">${t('Change', 'Änderung')}</th><th class="num wd-optional">Ø 7 ${t('days', 'Tage')}</th><th>${t('Marks', 'Markiert')}</th><th></th></tr></thead>
      <tbody>${raw(rows.join(''))}</tbody></table></details>`;
}

/** The unfolded months of the shown view; the newest one is unfolded the first time. */
function openMonths(newest) {
  const stored = remembered(MONTH_KEYS[view.key], null);
  if (stored || !newest) return new Set(stored ?? []);
  remember(MONTH_KEYS[view.key], [newest]);
  return new Set([newest]);
}

function renderTables() {
  const { data, fitness, values, all, average } = dataset();
  const dates = everyDate(fitness, values, markOrder(), data.today);
  if (!dates.length) {
    tables.innerHTML = html`<p class="hint">${t('Nothing logged yet. Add the first day above.', 'Noch nichts eingetragen. Trage oben den ersten Tag ein.')}</p>`;
    return;
  }
  const digits = view.digits(values);
  // Change to the value before, across days without one.
  const deltas = new Map(all.map(({ date, value }, index) => [date, index ? value - all[index - 1].value : null]));
  const monthStats = new Map(monthlySummary(all).map((stats) => [stats.month, stats]));
  const months = [...new Set(dates.map((date) => date.slice(0, 7)))];
  const open = openMonths(months.at(-1));
  let before = null;
  const sections = months.map((month) => {
    const stats = monthStats.get(month) ?? null;
    // The first month has no month before it: its change then runs from its first to its last entry.
    const base = before ? before.last.value : stats && stats.count > 1 ? stats.first.value : null;
    const difference = stats && base !== null ? stats.last.value - base : null;
    if (stats) before = stats;
    const own = dates.filter((date) => date.startsWith(month));
    const sets = own.map((date) => marksOf(fitness, date));
    const rows = own.map((date, index) => entryRow({ date, value: values[date], set: sets[index], delta: deltas.get(date) ?? null, average: average.get(date), digits, data })).reverse();
    return monthSection(month, rows, stats, difference, markCounts(sets), open.has(month));
  });
  tables.innerHTML = html`<h3>${t('Days by month', 'Tage nach Monat')}</h3><form autocomplete="off" id="wd-row-form" data-wd-form="row"></form>` + sections.reverse().join('');
}

/* ----- Switches, tools and the form for a new day ----- */

/** Which days the figures and charts show: the last so many, a month, a year, or from a day to a day. */
function rangeControls(today) {
  const option = (value, label) => html`<option value="${value}"${flag('selected', String(range) === String(value))}>${label}</option>`;
  const options = RANGES.map((days) => option(days, days ? t('Last ', 'Letzte: ') + rangeLabel(days) : rangeLabel(days))).join('') +
    option('month', t('One month', 'Ein Monat')) + option('year', t('One year', 'Ein Jahr')) + option('custom', t('From – to', 'Von – bis'));
  let more = '';
  if (keyLength[range]) {
    const { key, earliest, latest } = periodKey(range);
    const step = (by, label, off) => html`<button type="button" class="icon-button" data-period-step="${by}" aria-label="${label}"${flag('disabled', off)}>${raw(icon('chevron'))}</button>`;
    more = html`<div class="period-step">${raw(step(-1, t('Earlier', 'Früher'), key <= earliest))}<strong>${periodLabel()}</strong>${raw(step(1, t('Later', 'Später'), key >= latest))}</div>`;
  } else if (range === 'custom') {
    const side = (label) => ({ label, required: true, empty: t('Choose', 'Wählen') });
    const { from, to } = customPeriod(today);
    more = dateFields({ title: t('Period', 'Zeitraum'), names: ['periodFrom', 'periodTo'], start: from, end: to,
      sides: [side(t('From', 'Von')), side(t('To', 'Bis'))] });
  }
  return html`<select name="detailsRange" aria-label="${t('Range', 'Zeitraum')}">${raw(options)}</select>${raw(more)}`;
}

function renderControls() {
  const { fitness, today } = fitnessData(store.data);
  viewSwitch.innerHTML = VIEWS.map((each) => html`<button type="button" data-wd-view="${each.key}" aria-pressed="${each === view}">${each.name()}</button>`).join('');
  rangeSwitch.innerHTML = rangeControls(today);
  menu.querySelector('.wd-menu-list').innerHTML = html`<button type="button" class="action-row" data-action="fitness-weight-import">${raw(icon('upload'))}${t('Import', 'Importieren')}</button>
    <button type="button" class="action-row" data-wd-export="csv" title="${t('A table for spreadsheets that Daymile can import again', 'Eine Tabelle für Tabellenkalkulationen, die Daymile wieder importieren kann')}">${raw(icon('download'))}${t('Export as CSV', 'Als CSV exportieren')}</button>
    <button type="button" class="action-row" data-wd-export="json" title="${t('Everything of the fitness area, including plans', 'Alles aus dem Fitness-Bereich, auch die Pläne')}">${raw(icon('download'))}${t('Export as JSON', 'Als JSON exportieren')}</button>`;
  // With nothing logged yet, adding the first day comes first.
  body.classList.toggle('is-empty', !listedDates(fitness).length);
  controls.innerHTML = html`<details class="wd-add"${raw(listedDates(fitness).length ? '' : ' open')}><summary><span class="wd-stats-title">${raw(icon('plus'))}${t('Add or correct a day', 'Tag hinzufügen oder nachtragen')}</span></summary>
      <form autocomplete="off" class="wd-add-form" data-wd-form="add">
        <div class="field"><span>${t('Date', 'Datum')}</span>${raw(dateInput({ name: 'date', value: today, max: today, label: t('Date', 'Datum'), required: true }))}</div>
        <label class="field">${view.inputLabel()} <span class="optional">${t('optional', 'optional')}</span>${raw(view.addInput())}</label>
        <div class="wd-add-marks">${raw(markEditors({ trained: 0, alcohol: false, sick: false }, '', true))}</div>
        <button type="submit" class="button primary">${t('Save', 'Speichern')}</button>
        <p class="hint">${t('A value on a day that already has one replaces it. Marks you tick are added; to remove marks, correct the day in the table.', 'Ein Wert an einem Tag, der schon einen hat, ersetzt ihn. Angekreuzte Markierungen werden ergänzt; zum Entfernen korrigiere den Tag in der Tabelle.')}</p>
      </form></details>`;
}

/** Renders everything; keeps the scroll position. */
function renderAll() {
  const scrollTop = body.scrollTop;
  heading.textContent = view.title();
  renderControls();
  renderFigures();
  renderTables();
  renderCharts();
  body.scrollTop = scrollTop;
}

export function openFitnessDetails() {
  if (!store.data) return;
  editing = undefined;
  menu.open = false;
  if (!dialog.open) dialog.showModal();
  renderAll();
}

/** Called after every change: refresh unless a value is being typed. */
export function renderFitnessDetails() {
  if (!dialog.open || !store.data) return;
  if (body.contains(document.activeElement) && document.activeElement.matches('input')) return;
  renderAll();
}

/* ----- Input ----- */

export function exportFitness(kind) {
  const { fitness, today } = fitnessData(store.data);
  if (kind === 'csv') downloadTextFile('daymile-fitness-' + today + '.csv', fitnessCsv(fitness, language() === 'de' ? ',' : '.'), 'text/csv;charset=utf-8');
  else downloadTextFile('daymile-fitness-' + today + '.json', fitnessJson(fitness, today), 'application/json');
  notify(t('Fitness data exported', 'Fitness-Daten exportiert'));
}

/** The command that saves the form of a new day (`adding`) or of the day being corrected. */
function saveCommand(form, date, adding) {
  const text = form.elements[view.key]?.value.trim() ?? '';
  const value = text ? view.parse(text) : undefined;
  const ticked = checkedMarks(form);
  if (!adding) return { action: 'saveDay', date, [view.key]: value, marks: ticked };
  const marked = markOrder().some((mark) => ticked[mark]);
  if (value === undefined && !marked) throw new Error(t('Enter a value or tick a mark.', 'Trage einen Wert ein oder kreuze eine Markierung an.'));
  // Ticked marks are added to the marks the day already has.
  const existing = marksOf(store.data.fitness, date);
  const marks = marked ? Object.fromEntries(markOrder().map((mark) => [mark, ticked[mark] || existing[mark]])) : undefined;
  return { action: 'saveDay', date, [view.key]: value, marks };
}

/** Deleting takes the day's value of this view; its marks stay when the other view still has a value there. */
function deleteDay(date) {
  const { fitness } = store.data;
  const value = view.values(fitness)[date];
  const other = VIEWS.find((each) => each !== view);
  const withMarks = value === undefined || other.values(fitness)[date] === undefined;
  const parts = [value === undefined ? '' : view.number(value) + (view.unit || ' ' + view.name()), withMarks ? markedText(marksOf(fitness, date)) : ''].filter(Boolean).join(', ');
  confirmAction({
    command: { action: 'saveDay', date, [view.key]: view.none, marks: withMarks ? {} : undefined },
    title: t('Delete this day?', 'Diesen Tag löschen?'),
    text: t('This will be deleted for ' + formatDate(date) + ': ' + parts + '. This cannot be undone.',
      'Für den ' + formatDate(date) + ' wird gelöscht: ' + parts + '. Das lässt sich nicht rückgängig machen.'),
    confirmLabel: t('Delete', 'Löschen'),
    done: t('Day deleted', 'Tag gelöscht')
  });
}

dialog.addEventListener('click', (event) => {
  // The menu closes with any tap, on one of its entries or beside it.
  if (!event.target.closest('.wd-menu > summary')) menu.open = false;
  const target = event.target.closest('button');
  if (!target) return;
  const { wdView, periodStep, wdOverlay, wdEdit, wdDelete, wdExport } = target.dataset;
  if (wdView) {
    const before = VIEWS.indexOf(view);
    view = VIEWS.find(({ key }) => key === wdView);
    editing = undefined;
    remember('detailsView', wdView);
    renderAll();
    // The other statistics start at their top.
    if (VIEWS.indexOf(view) !== before) body.scrollTop = 0;
    if (VIEWS.indexOf(view) !== before) enter(body, Math.sign(VIEWS.indexOf(view) - before));
  } else if (periodStep) {
    const { key } = periodKey(range);
    chosen[range] = addMonths(key + (range === 'year' ? '-01-01' : '-01'), Number(periodStep) * (range === 'year' ? 12 : 1)).slice(0, keyLength[range]);
    renderAll();
  } else if (wdOverlay) {
    toggleOverlay(wdOverlay);
    renderCharts();
  } else if (wdExport) {
    exportFitness(wdExport);
  } else if (wdEdit) {
    editing = wdEdit;
    renderTables();
    body.querySelector('.wd-input')?.select();
  } else if ('wdCancel' in target.dataset) {
    editing = undefined;
    renderTables();
  } else if (wdDelete) {
    deleteDay(wdDelete);
  }
});

dialog.addEventListener('change', (event) => {
  const { name } = event.target;
  if (name === 'detailsRange') {
    const { value } = event.target;
    range = Number.isNaN(Number(value)) ? value : Number(value);
    remember('detailsRange', range);
    renderAll();
  } else if (name === 'periodFrom' || name === 'periodTo') {
    // The calendar fills both fields one after the other; read them once it is done.
    const fields = event.target.closest('[data-date-fields]');
    queueMicrotask(() => {
      custom = { from: fields.querySelector('[name="periodFrom"]').value, to: fields.querySelector('[name="periodTo"]').value };
      remember('detailsPeriod', custom);
      renderAll();
    });
  }
});

dialog.addEventListener('toggle', (event) => {
  // A section that was just replaced (for example by the other view) does not count.
  if (!event.target.isConnected) return;
  if (event.target.matches('[data-wd-stats]')) {
    statsOpen = event.target.open;
    remember('detailsFigures', statsOpen);
  }
  const { month } = event.target.dataset ?? {};
  if (month) {
    const open = openMonths();
    open[event.target.open ? 'add' : 'delete'](month);
    remember(MONTH_KEYS[view.key], [...open]);
  }
}, true);

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = event.submitter;
  const adding = form.dataset.wdForm === 'add';
  if (button) button.disabled = true;
  try {
    if (await change(saveCommand(form, adding ? form.elements.date.value : editing, adding))) {
      if (adding) form.elements[view.key].value = '';
      else editing = undefined;
      notify(adding ? t('Day saved', 'Tag gespeichert') : t('Day corrected', 'Tag korrigiert'));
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
