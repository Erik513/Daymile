/**
 * Body weight and steps in detail, one view with a switch between the two: figures, charts and every day as
 * tables per month, where days can be added later, corrected and deleted (with a confirmation).
 * What differs between the two is in weight-details.mjs and steps-details.mjs.
 */
import { fitnessJson } from '../../../model/fitness-export.mjs';
import { downloadTextFile } from './backup.mjs';
import { monthName, rangeLabel, RANGES } from './chart-parts.mjs';
import { confirmAction, notify } from './dialogs.mjs';
import { fitnessData } from './fitness.mjs';
import { flag, html, raw } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { remember, remembered } from './remember.mjs';
import { stepsView } from './steps-details.mjs';
import { change, store } from './store.mjs';
import { weightView } from './weight-details.mjs';

const dialog = document.querySelector('#fitness-details');
const heading = dialog.querySelector('#fitness-details-title');
const body = dialog.querySelector('#fitness-details-body');
const controls = body.querySelector('.wd-controls');
const figures = body.querySelector('.wd-figures');
const charts = body.querySelector('.wd-charts');
const tables = body.querySelector('.wd-tables');

const VIEWS = [weightView, stepsView];
const MONTH_KEYS = { weight: 'weightDetailsMonths', steps: 'stepsDetailsMonths' };

let view = VIEWS.find(({ key }) => key === remembered('detailsView', 'weight')) ?? weightView;
let range = remembered('detailsRange', 180);
/** Whether the group of figures is unfolded (it starts folded so the charts come first). */
let statsOpen = remembered('detailsFigures', false);
let editing;

const dataset = () => view.dataset(range);

/** The unfolded months of the shown view; the newest one is unfolded the first time. */
function openMonths(newest) {
  const stored = remembered(MONTH_KEYS[view.key], null);
  if (stored || !newest) return new Set(stored ?? []);
  remember(MONTH_KEYS[view.key], [newest]);
  return new Set([newest]);
}

function renderControls() {
  const today = fitnessData(store.data).today;
  controls.innerHTML = html`<div class="segmented wd-switch" role="group" aria-label="${t('Show', 'Anzeigen')}">${raw(VIEWS.map((each) => html`<button type="button" data-wd-view="${each.key}" aria-pressed="${each === view}">${each.name()}</button>`).join(''))}</div>
    <div class="wd-bar">
      <div class="segmented" role="group" aria-label="${t('Range', 'Zeitraum')}">${raw(RANGES.map((days) => html`<button type="button" data-wd-range="${days}" aria-pressed="${range === days}">${rangeLabel(days)}</button>`).join(''))}</div>
      <div class="wd-tools">${raw(view.tools())}<button type="button" class="button ghost small" data-wd-export="json" title="${t('Everything of the fitness area, including plans', 'Alles aus dem Fitness-Bereich, auch die Pläne')}">${raw(icon('download'))}JSON</button></div>
    </div>
    <details class="wd-add"${raw(view.hasEntries() ? '' : ' open')}><summary class="button secondary small">${raw(icon('plus'))}${t('Add or correct a day', 'Tag hinzufügen oder nachtragen')}</summary>
      <form autocomplete="off" class="wd-add-form" data-wd-form="add">
        <label class="field">${t('Date', 'Datum')}<input name="date" type="date" max="${today}" value="${today}" required></label>
        ${raw(view.addFields())}
      </form></details>`;
}

function renderFigures() {
  const { headline, cells } = view.figures(dataset());
  figures.innerHTML = html`<details class="wd-stats" data-wd-stats${flag('open', statsOpen)}>
    <summary><span class="wd-stats-title">${raw(icon('gauge'))}${t('Figures', 'Kennzahlen')} · ${rangeLabel(range)}</span><span class="wd-stats-headline">${headline}</span></summary>
    <div class="stat-grid">${raw(cells.join(''))}</div></details>`;
}

/** Each chart is drawn at the width of its own card, so text keeps its size in one or two columns. */
function renderCharts() {
  if (!store.data) return;
  const context = dataset();
  const cards = view.charts();
  charts.innerHTML = view.toolbar(context) + cards.map(([key, title, description]) => html`<section class="chart-card" data-card="${key}"><h3>${title}</h3><p class="hint">${description}</p><div class="chart-slot" data-slot="${key}"></div></section>`).join('');
  for (const [key, , , draw] of cards) {
    const slot = charts.querySelector('[data-slot="' + key + '"]');
    const width = Math.max(240, Math.floor(slot.clientWidth) || 600);
    slot.innerHTML = draw(width, context);
    view.drawn(key, width, context, charts);
  }
}

/**
 * A month in two lines, folded or open: its name on the first; on the second one row of columns that is the same for every
 * month, so everything lines up: the average on the left, then range or total and count, for the weight the marks in
 * fixed slots, and the change to the month before at the far right.
 */
function monthSection({ month, average, range: spread, count, marks, change: difference, rows }, open) {
  return html`<details class="wd-month" data-month="${month}"${flag('open', open)}>
    <summary><span class="wd-month-name">${monthName(month)}</span>
      <span class="wd-month-facts ${view.factsClass ?? ''}">
        <span class="wd-avg">${raw(average ? html`Ø <strong>${average}</strong>` : '')}</span>
        <span class="wd-range wd-optional">${spread}</span>
        <span class="wd-count wd-optional">${count}</span>
        ${raw(marks)}
        <span class="wd-change-slot">${raw(difference)}</span>
      </span></summary>
    <table class="wd-table ${view.tableClass ?? ''}"><thead><tr>${raw(view.columns())}</tr></thead>
      <tbody>${raw(rows.join(''))}</tbody></table></details>`;
}

function renderTables() {
  const months = view.months(dataset(), editing);
  if (!months.length) {
    tables.innerHTML = html`<p class="hint">${t('Nothing logged yet. Add the first day above.', 'Noch nichts eingetragen. Trage oben den ersten Tag ein.')}</p>`;
    return;
  }
  const open = openMonths(months.at(-1).month);
  tables.innerHTML = html`<h3>${t('Days by month', 'Tage nach Monat')}</h3><form autocomplete="off" id="wd-row-form" data-wd-form="row"></form>` + months.map((month) => monthSection(month, open.has(month.month))).reverse().join('');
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

function exportFile(kind) {
  if (kind === 'csv') return view.exportCsv();
  const { fitness, today } = fitnessData(store.data);
  downloadTextFile('daymile-fitness-' + today + '.json', fitnessJson(fitness, today), 'application/json');
  notify(t('Fitness data exported', 'Fitness-Daten exportiert'));
}

dialog.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { wdView, wdRange, wdEdit, wdDelete, wdExport } = target.dataset;
  if (wdView) {
    view = VIEWS.find(({ key }) => key === wdView);
    editing = undefined;
    remember('detailsView', wdView);
    renderAll();
  } else if (wdRange !== undefined) {
    range = Number(wdRange);
    remember('detailsRange', range);
    renderAll();
  } else if (view.click(target.dataset)) {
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
    confirmAction({ ...view.deletion(wdDelete), title: t('Delete this day?', 'Diesen Tag löschen?'), confirmLabel: t('Delete', 'Löschen'), done: t('Day deleted', 'Tag gelöscht') });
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
    if (await change(view.save(form, adding ? form.elements.date.value : editing, adding))) {
      if (adding) view.clearAdded(form);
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
