/**
 * UI tests in a real headless browser (Chrome or Edge). They build the app,
 * serve dist/ locally and click through the main flows. Skipped when no
 * Chromium-based browser is installed (set DAYMILE_BROWSER to point at one).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { browserPath, launch, serve } from './helpers/browser.mjs';

const dist = mkdtempSync(join(tmpdir(), 'daymile-ui-dist-'));

describe('Daymile in the browser', { skip: !browserPath() && 'no Chrome or Edge installed' }, () => {
  let server;
  let page;

  before(async () => {
    execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'pipe', env: { ...process.env, DAYMILE_OUT: dist } });
    server = await serve(dist);
    page = await launch();
    await page.goto(server.url);
    // Start in German with a fixed language so texts are predictable.
    await page.eval(`localStorage.setItem('daymile-preferences', JSON.stringify({ language: 'de' })); localStorage.setItem('daymile-last-summary', '9999-12-31');`);
    await page.reload();
  }, { timeout: 90000 });

  after(async () => {
    await page?.close();
    await server?.close();
    rmSync(dist, { recursive: true, force: true });
  }, { timeout: 30000 });

  const click = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click();`);
  const text = (selector) => page.eval(`return document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, ' ').trim() ?? null;`);
  const titles = () => page.eval(`return [...document.querySelectorAll('.entry-title')].map((element) => element.textContent.trim());`);

  test('the app starts on Today with its summary', async () => {
    assert.equal(await text('#page-title'), 'Heute');
    assert.match(await text('.today-hero h2'), /Dinge für heute|Sache für heute|erledigt|nichts an/);
  });

  test('a task can be created, ticked and is counted as done', async () => {
    await click('.hero-actions [data-kind="task"]');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'UI-Test Aufgabe'; form.requestSubmit();`);
    await page.waitFor(`[...document.querySelectorAll('.entry-title')].some((element) => element.textContent.trim() === 'UI-Test Aufgabe')`);
    await page.eval(`[...document.querySelectorAll('.row')].find((row) => row.textContent.includes('UI-Test Aufgabe')).querySelector('[data-action="toggle"]').click();`);
    await page.waitFor(`[...document.querySelectorAll('.row.is-done')].some((row) => row.textContent.includes('UI-Test Aufgabe'))`);
  });

  test('a reached amount stays in "Do today" and can go beyond the target', async () => {
    await click('.hero-actions [data-kind="routine"]');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'Schritte';
      form.elements.trackQuantity.checked = true; form.elements.trackQuantity.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.targetAmount.value = '6000';
      form.elements.stepAmount.value = '1000'; form.elements.measurementUnit.value = 'Schritte'; form.requestSubmit();`);
    await page.waitFor(`!document.querySelector('#editor').open`);
    const row = `[...document.querySelectorAll('.today-section[data-tone="now"] .row')].find((row) => row.textContent.includes('Schritte'))`;
    await page.waitFor(row);
    await page.eval(`${row}.querySelector('[data-control="check"]').click();`);
    const add = (amount) => page.eval(`const form = ${row}.querySelector('.progress-editor'); form.elements.amount.value = '${amount}';
      form.requestSubmit(form.querySelector('button[value="1"]'));`);
    await page.waitFor(`${row}?.querySelector('.progress-editor')`);
    await add(6000);
    await page.waitFor(`${row}?.classList.contains('is-done')`);
    assert.ok(await page.eval(`return Boolean(${row}.querySelector('.progress-editor'));`), 'the progress editor stays open');
    await add(500);
    await page.waitFor(`${row}?.querySelector('.mini-value').textContent.startsWith('6.500/')`);
  });

  test('deleting can be undone from the message', async () => {
    await page.eval(`location.hash = '#tasks';`);
    await click('[data-action="filter"][data-filter="all"]');
    await page.eval(`[...document.querySelectorAll('.row')].find((row) => row.textContent.includes('UI-Test Aufgabe')).querySelector('[data-action="menu"]').click();`);
    await page.waitFor(`document.querySelector('#actions').open`);
    await click('#actions [data-quick="delete"]');
    await page.waitFor(`!document.querySelector('#toast').hidden && document.querySelector('#toast .toast-action')`);
    assert.equal((await titles()).includes('UI-Test Aufgabe'), false);
    await click('#toast .toast-action');
    await page.waitFor(`[...document.querySelectorAll('.entry-title')].some((element) => element.textContent.trim() === 'UI-Test Aufgabe')`);
  });

  test('typing in settings survives an update from another tab', async () => {
    await click('#settings-button');
    await click('[data-section="categories"]');
    await page.eval(`const input = document.querySelector('#category-form [name="name"]'); input.focus(); input.value = 'Einkau';`);
    // Another tab saves: bump the revision and fire the storage event.
    await page.eval(`const workspace = JSON.parse(localStorage.getItem('daymile-workspace')); workspace.revision++;
      localStorage.setItem('daymile-workspace', JSON.stringify(workspace)); dispatchEvent(new StorageEvent('storage', { key: 'daymile-workspace' }));`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const state = await page.eval(`const input = document.querySelector('#category-form [name="name"]'); return { value: input.value, focused: document.activeElement === input };`);
    assert.deepEqual(state, { value: 'Einkau', focused: true });
    await page.eval(`document.querySelector('#settings').close();`);
  });

  test('switching the language translates the interface', async () => {
    await click('#settings-button');
    await click('[data-section="general"]');
    await page.eval(`const select = document.querySelector('#pref-language'); select.value = 'en'; select.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.eval(`document.querySelector('#settings').close(); location.hash = '#today';`);
    await page.waitFor(`document.querySelector('#page-title')?.textContent === 'Today'`);
  });

  test('the trip planner opens as an area and keeps its data', async () => {
    // A trip saved by the former stand-alone planner on the same site is picked up.
    await page.eval(`localStorage.setItem('trip-planner-v1', JSON.stringify({ trip: { dest: 'Lissabon' } }));`);
    await page.eval(`location.hash = '#trips';`);
    await page.waitFor(`document.querySelector('.trips-frame')?.contentDocument?.readyState === 'complete' && document.querySelector('.trips-frame').contentDocument.body.children.length > 0`, 8000);
    const frame = await page.eval(`const doc = document.querySelector('.trips-frame').contentDocument;
      return { embedded: doc.documentElement.classList.contains('embedded'), lang: localStorage.getItem('trip-planner-lang'), hasTripUi: doc.body.textContent.length > 200 };`);
    assert.deepEqual(frame, { embedded: true, lang: 'en', hasTripUi: true });
    assert.equal(await text('#page-title'), 'Trips');
    // It uses Daymile's design and reports its progress to the header ring.
    const look = await page.eval(`const doc = document.querySelector('.trips-frame').contentDocument;
      const style = (name) => getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
      return { accent: style('--accent') === getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
        theme: doc.documentElement.dataset.theme === document.documentElement.dataset.theme };`);
    assert.deepEqual(look, { accent: true, theme: true });
    await page.waitFor(`document.querySelector('.header-progress-text')?.textContent === 'Nothing planned yet'`);
  });

  const workspace = () => page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content;`);

  test('Fitness: a plan from a template, body weight and a goal that follows it', async () => {
    await page.eval(`location.hash = '#fitness';`);
    // The training plans have their own view, opened from the page.
    await page.waitFor(`document.querySelector('[data-action="fitness-plans"]')`);
    assert.equal(await page.eval(`return document.querySelectorAll('#view-content .training-day').length;`), 0, 'no plans on the page itself');
    await click('[data-action="fitness-plans"]');
    await page.waitFor(`document.querySelector('#plans-view').open && document.querySelector('[data-action="fitness-preset"]')`);
    await click('[data-action="fitness-preset"][data-preset="0"]');
    await page.waitFor(`document.querySelectorAll('.training-day').length === 3`);
    await page.eval(`const form = document.querySelector('.weight-form'); form.elements.weight.value = '82,4'; form.requestSubmit();`);
    await page.waitFor(`document.querySelector('#fitness-today .weight-form [name="weight"]').value.includes('82')`);
    await click('[data-action="fitness-goal"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor [name="fitnessSource"]')?.value.includes('bodyweight')`);
    await page.eval(`document.querySelector('#editor form').requestSubmit();`);
    await page.waitFor(`!document.querySelector('#editor').open`);
    await page.eval(`const input = document.querySelector('#fitness-today .weight-form [name="weight"]'); input.value = '81,5'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.goals.some((goal) => goal.fitnessSource?.type === 'bodyweight' && goal.progress === 81.5)`);
    // An existing goal can be linked to the body weight afterwards and then takes the latest weight.
    await page.eval(`localStorage.setItem('daymile-workspace', JSON.stringify((() => { const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.goals.push({ id: 'plain-goal', title: 'Plain Ziel', direction: 'decrease', target: 77, progress: 90, startValue: 90, step: 1, unit: 'kg', milestones: [{ target: 80, days: 1, streak: 0, lastQualifiedOn: null, reachedOn: null }] }); w.revision++; return w; })()));`);
    await page.reload();
    await page.eval(`location.hash = '#goals';`);
    await page.waitFor(`[...document.querySelectorAll('.goal-card')].some((card) => card.textContent.includes('Plain Ziel'))`);
    await page.eval(`[...document.querySelectorAll('.goal-card')].find((card) => card.textContent.includes('Plain Ziel')).querySelector('[data-action="menu"]').click();`);
    await page.waitFor(`document.querySelector('#actions').open`);
    await click('#actions [data-quick="edit"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor [name="fitnessSource"]')`);
    await page.eval(`const form = document.querySelector('#editor form'); const select = form.elements.fitnessSource;
      select.value = [...select.options].find((option) => option.value.includes('bodyweight')).value; select.dispatchEvent(new Event('change', { bubbles: true })); form.requestSubmit();`);
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.goals.some((goal) => goal.title === 'Plain Ziel' && goal.fitnessSource?.type === 'bodyweight' && goal.progress === 81.5)`);
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('.weight-form')`);
    // The goal shows its progress and milestones right in the weight goals.
    await page.waitFor(`document.querySelector('#fitness-goals .goal-line .goal-bar') && document.querySelector('#fitness-goals .milestone-chip')`);
    assert.equal(await page.eval(`return document.querySelector('#fitness-today .weight-form button[type="submit"]') === null;`), true, 'the weight has no save button');
    // A routine from an exercise starts the editor with its sets and repetitions.
    await click('[data-action="fitness-plans"]');
    await page.waitFor(`document.querySelector('#plans-view').open && document.querySelector('[data-action="fitness-exercise-routine"]')`);
    await click('[data-action="fitness-exercise-routine"]');
    await page.waitFor(`document.querySelector('#editor').open`);
    const routine = await page.eval(`const form = document.querySelector('#editor form');
      return { track: form.elements.trackQuantity.checked, target: form.elements.targetAmount.value, step: form.elements.stepAmount.value };`);
    assert.deepEqual(routine, { track: true, target: '30', step: '10' });
    await page.eval(`document.querySelector('#editor').close();`);
    // A trained day is ticked and counted for the week.
    await click('[data-action="fitness-session"]');
    await page.waitFor(`document.querySelector('#plans-view .training-day.is-done')`);
    assert.equal(Object.values((await workspace()).fitness.sessions).flat().length, 1);
    await page.eval(`document.querySelector('#plans-view').close();`);
  });

  test('body weight in detail: figures, charts, tables, corrections and a confirmed delete', async () => {
    // Weeks of entries to look at.
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const weights = {};
      for (let day = 0; day < 70; day++) weights[new Date(Date.now() - (69 - day) * 86400000).toISOString().slice(0, 10)] = Math.round((84 - day * 0.05 + Math.sin(day) * 0.3) * 100) / 100;
      w.content.fitness.weights = weights; w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('[data-action="fitness-weight-details"]')`);
    // Today's entries come first; below them the last seven days are shown read-only.
    const layout = await page.eval(`const today = document.querySelector('#fitness-today');
      return { weight: Boolean(today.querySelector('.weight-form [name="weight"]')), marks: today.querySelectorAll('[data-action="fitness-mark"]').length,
        before: Boolean(today.compareDocumentPosition(document.querySelector('.last-days')) & Node.DOCUMENT_POSITION_FOLLOWING),
        rows: document.querySelectorAll('.last-days-table tbody tr').length, buttons: document.querySelectorAll('.last-days-table button').length };`);
    assert.deepEqual(layout, { weight: true, marks: 3, before: true, rows: 7, buttons: 0 });
    // Today's marks are toggled in the main view; goals that follow the weight can be edited there.
    await click('[data-action="fitness-mark"][data-mark="alcohol"]');
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.days?.[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })]?.alcohol === true`);
    assert.ok(await page.eval(`return document.querySelectorAll('.weight-list.goals [data-action="edit"]').length > 0 && document.querySelectorAll('.weight-list.goals [data-action="menu"]').length > 0;`), 'goals following the weight have edit and menu buttons');
    await click('[data-action="fitness-weight-details"]');
    await page.waitFor(`document.querySelector('#weight-details').open && document.querySelectorAll('.chart-card .chart, .chart-card .chart-empty').length === 5`);
    const content = await page.eval(`return { figures: document.querySelectorAll('.stat-cell').length, months: document.querySelectorAll('.wd-month').length,
      svgs: [...document.querySelectorAll('.chart')].every((svg) => Number(svg.getAttribute('width')) > 200), labels: document.querySelectorAll('.chart-label').length > 10 };`);
    assert.ok(content.figures >= 7 && content.months >= 2 && content.svgs && content.labels, JSON.stringify(content));
    // Marks show in the figures, the table and the export; the table edits them.
    assert.ok(await page.eval(`return document.querySelector('.stat-cell[data-tone="mark-alcohol"] strong').textContent === '1' && document.querySelectorAll('.wd-month[open] .mark-badge').length > 0;`));
    await page.eval(`document.querySelector('.wd-month[open] [data-wd-edit]').click();`);
    await page.waitFor(`document.querySelector('.wd-edit select[name="trained"]')`);
    await page.eval(`const form = document.querySelector('#wd-row-form'); form.elements.trained.value = '2'; form.elements.sick.checked = true; form.requestSubmit();`);
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.days?.[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })]?.sick === true && JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.days[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })].trained === 2`);
    // Correct the newest entry.
    await page.eval(`document.querySelector('.wd-month[open] [data-wd-edit]').click();`);
    await page.waitFor(`document.querySelector('.wd-input')`);
    await page.eval(`const input = document.querySelector('.wd-input'); input.value = '99,9'; input.form.requestSubmit();`);
    await page.waitFor(`Object.values(JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.weights).includes(99.9)`);
    // Deleting asks first.
    await page.waitFor(`document.querySelector('.wd-month[open] [data-wd-delete]')`);
    await page.eval(`document.querySelector('.wd-month[open] [data-wd-delete]').click();`);
    await page.waitFor(`document.querySelector('#confirmation').open`);
    assert.ok(Object.values((await workspace()).fitness.weights).includes(99.9), 'nothing is deleted before the confirmation');
    await click('#confirm-action');
    await page.waitFor(`!Object.values(JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.weights).includes(99.9)`);
    await page.eval(`document.querySelector('#weight-details').close();`);
  });

  test('the weekly review, the amount chart, templates and the search work together', async () => {
    await page.eval(`location.hash = '#today';`);
    await click('[data-action="today-mode"][data-mode="week"]');
    await page.waitFor(`document.querySelector('.week-review')?.textContent.includes('UI-Test Aufgabe')`);
    await click('[data-action="review-week"][data-offset="-1"]');
    await page.waitFor(`document.querySelector('.week-review .review-nav span').textContent.length > 0 && document.querySelector('[data-action="review-week"][data-offset="0"]')`);
    await click('[data-action="today-mode"][data-mode="day"]');
    // The steps routine shows an amount chart in its history.
    await page.eval(`location.hash = '#routines';`);
    await page.waitFor(`[...document.querySelectorAll('.row')].some((row) => row.textContent.includes('Schritte'))`);
    await page.eval(`[...document.querySelectorAll('.row')].find((row) => row.textContent.includes('Schritte')).querySelector('[data-action="menu"]').click();`);
    await page.waitFor(`document.querySelector('#actions').open && document.querySelector('#actions .amount-chart')`);
    // Save it as a template and start a new routine from it.
    await click('#actions [data-quick="template"]');
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.templates?.length === 1`);
    await click('[data-action="new"][data-kind="routine"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#template-picker')`);
    await page.eval(`const picker = document.querySelector('#template-picker'); picker.value = picker.options[1].value; picker.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`document.querySelector('#editor form').elements.title.value === 'Schritte' && document.querySelector('#editor form').elements.trackQuantity.checked`);
    await page.eval(`document.querySelector('#editor').close();`);
    // Search across everything.
    await click('#search-button');
    await page.waitFor(`document.querySelector('#search-dialog').open`);
    await page.eval(`const input = document.querySelector('#global-search'); input.value = 'ui-test'; input.dispatchEvent(new Event('input', { bubbles: true }));`);
    await page.waitFor(`[...document.querySelectorAll('.search-hit')].some((hit) => hit.textContent.includes('UI-Test Aufgabe'))`);
    await page.eval(`document.querySelector('#search-dialog').close();`);
  });

  test('a trip that starts soon is announced on Today, and safety copies are kept', async () => {
    const original = await page.eval(`return localStorage.getItem('trip-planner-v1');`);
    await page.eval(`const start = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
      localStorage.setItem('trip-planner-v1', JSON.stringify({ info: { destination: 'Lissabon', outDate: start }, todos: [{ t: 'Pass', d: true }, { t: 'Tickets', d: false }], cats: [] }));
      location.hash = '#today';`);
    await page.reload();
    try {
      await page.waitFor(`document.querySelector('.trip-reminder')?.textContent.includes('Lissabon')`);
      assert.match(await text('.trip-reminder'), /1 of 2 items still open/);
    } finally {
      await page.eval(`${original === null ? "localStorage.removeItem('trip-planner-v1')" : `localStorage.setItem('trip-planner-v1', ${JSON.stringify(original)})`};`);
    }
    // The copy of the day appears in the browser database a few seconds after a change.
    await page.eval(`document.querySelector('.hero-actions [data-kind="task"]').click();`);
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'Kopie-Test'; form.requestSubmit();`);
    await page.waitFor(`(await new Promise((resolve) => { const open = indexedDB.open('daymile-auto-backups', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('days', { keyPath: 'date' });
      open.onsuccess = () => { const request = open.result.transaction('days').objectStore('days').getAll(); request.onsuccess = () => resolve(request.result.some((copy) => copy.json.includes('Kopie-Test'))); request.onerror = () => resolve(false); };
      open.onerror = () => resolve(false); }))`, 15000);
  });

  test('phones show a "More" menu for the further areas', async () => {
    await page.eval(`location.hash = '#today';`);
    await page.metrics(390, 844);
    try {
      await page.waitFor(`getComputedStyle(document.querySelector('.nav-more')).display !== 'none'`);
      await click('.nav-more');
      await page.waitFor(`document.querySelector('#more-menu').open`);
      const links = await page.eval(`return [...document.querySelectorAll('#more-menu a')].map((link) => link.getAttribute('href'));`);
      assert.deepEqual(links, ['#goals', '#fitness', '#trips']);
      await page.eval(`document.querySelector('#more-menu a[href="#goals"]').click();`);
      await page.waitFor(`!document.querySelector('#more-menu').open && location.hash === '#goals'`);
    } finally {
      await page.metrics(1280, 900);
    }
  });

  test('the installed service worker opens the app offline', async () => {
    await page.waitFor(`navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true)`, 8000);
    await page.reload();
    await page.waitFor(`navigator.serviceWorker.controller`, 8000);
    const title = await text('#page-title');
    await page.offline(true);
    try {
      await page.reload();
      assert.equal(await text('#page-title'), title);
    } finally {
      await page.offline(false);
    }
  });
});
