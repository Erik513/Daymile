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
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { browserPath, launch, serve } from './helpers/browser.mjs';

const dist = mkdtempSync(join(tmpdir(), 'daymile-ui-dist-'));

/** Extreme data for the layout tests: very long titles, many categories, milestones, weights, steps and a plan with long names. */
const EXTREME_DATA = `(() => {
      const long = 'Sehr langer Titel mit vielen Wörtern die umbrechen müssen ';
      const colors = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet'];
      const categories = Array.from({ length: 10 }, (_, i) => ({ id: 'c' + i, name: i ? 'Kategorie ' + i : 'Gesundheit und Sport und Wohlbefinden', color: colors[i % 9] }));
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
      const plus = (days) => new Date(Date.parse(today + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
      const ids = (n) => categories.slice(0, n).map((c) => c.id);
      const milestones = (n, base) => Array.from({ length: n }, (_, i) => ({ target: base - i * 2, days: 3 + i, streak: 0, lastQualifiedOn: null, reachedOn: i < 2 ? plus(-5 + i) : null }));
      const tasks = Array.from({ length: 6 }, (_, i) => ({ id: 't' + i, title: i % 2 ? 'A'.repeat(70) : long.repeat(3), notes: long.repeat(3), date: plus(i - 2), start: '', startTime: '', dueTime: '18:30', completedOn: null, important: true, categoryIds: ids(8) }));
      const routines = [{ id: 'r1', title: long.repeat(2), notes: long, every: 1, unit: 'days', weekdays: null, start: plus(-30), end: '', dueTime: '07:30', lastDone: null, completedOn: null,
        measurement: { target: 10000000, step: 500000, unit: 'Schritte pro Tag insgesamt', amount: 3500000, occurrence: today }, categoryIds: ids(6) }];
      const goals = [{ id: 'g1', title: long.repeat(3), notes: long, date: plus(100), start: '', startTime: '', dueTime: '', direction: 'decrease', target: 77, progress: 99.5, step: 0.5, unit: 'Kilogramm Körpergewicht', startValue: 120, milestones: milestones(12, 110), categoryIds: ids(8) },
        { id: 'g2', title: 'Wunschgewicht', date: '', start: '', startTime: '', dueTime: '', direction: 'decrease', target: 90, progress: 99.5, step: 1, unit: 'kg', startValue: 120, milestones: milestones(5, 110), categoryIds: [], fitnessSource: { type: 'bodyweight' } }];
      const weights = {}; const days = {}; let v = 199.95;
      for (let i = 0; i < 200; i++) { const d = plus(-199 + i); if (i % 7 === 3) continue; v += Math.sin(i / 20) * 0.6 - 0.1; weights[d] = Math.round(v * 100) / 100; days[d] = { alcohol: i % 5 === 0, sick: i > 120 && i < 130, trained: i % 3 === 0 ? 2 : 1 }; for (const k of Object.keys(days[d])) if (!days[d][k]) delete days[d][k]; }
      const exercise = (n, name) => ({ id: 'e' + n, name, sets: 12, reps: 100, unit: 'reps', weight: n % 2 ? 187.5 : 0, log: { [today]: 100 } });
      const plans = [{ id: 'p1', name: 'Mein allerlängster Trainingsplan mit sehr vielen Wörtern im Namen', days: [{ id: 'd1', name: 'Oberkörper Tag mit sehr langem Namen', weekdays: [1, 2, 3, 4, 5, 6, 7], exercises: [exercise(0, 'X'.repeat(50)), exercise(1, 'Schrägbankdrücken mit der Langhantel eng')] }] }];
      const workspace = JSON.parse(localStorage.getItem('daymile-workspace'));
      const steps = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [plus(-i), i % 3 === 2 ? 200000 : 99999 - i * 7]));
      workspace.content = { ...workspace.content, categories, tasks, routines, goals, templates: [], fitness: { weights, steps, sessions: { [today]: ['d1'] }, days, plans } };
      workspace.revision += 5000;
      localStorage.setItem('daymile-workspace', JSON.stringify(workspace));
    })();`;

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

  // Progress goes to stderr right away, so a CI log shows where a run stands even when it never finishes.
  let started = 0;
  beforeEach(async (context) => {
    started = Date.now();
    process.stderr.write('[ui] start: ' + context.name + '\n');
    // A page that does not answer within seconds fails the test now instead of making every later test wait.
    let timer;
    try {
      await Promise.race([page.eval('return 1;'), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('the page does not respond')), 8000); })]);
    } finally {
      clearTimeout(timer);
    }
  });
  afterEach((context) => {
    // A page that throws while rendering is a failure, even when the test's own checks happen to pass.
    const errors = page.errors.splice(0);
    if (errors.length) throw new Error('The page threw: ' + errors.join(' | '));
    process.stderr.write('[ui] done: ' + context.name + ' (' + (Date.now() - started) + ' ms)\n');
  });

  /** Adds an entry the way a person does: the New button asks for the kind first. */
  const addEntry = async (kind) => {
    await page.eval(`document.querySelector('.hero-actions [data-action="new-choose"]').click();`);
    await page.waitFor(`document.querySelector('#new-menu').open`);
    await page.eval(`document.querySelector('#new-menu [data-action="new-kind"][data-kind="${kind}"]').click();`);
  };
  const click = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click();`);
  const text = (selector) => page.eval(`return document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, ' ').trim() ?? null;`);
  const titles = () => page.eval(`return [...document.querySelectorAll('.entry-title')].map((element) => element.textContent.trim());`);

  test('the app starts on Today with its summary', async () => {
    assert.equal(await text('#page-title'), 'Heute');
    assert.match(await text('.today-hero h2'), /Dinge für heute|Sache für heute|erledigt|nichts an/);
  });

  test('a task can be created, ticked and is counted as done', async () => {
    await addEntry('task');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'UI-Test Aufgabe'; form.requestSubmit();`);
    await page.waitFor(`[...document.querySelectorAll('.entry-title')].some((element) => element.textContent.trim() === 'UI-Test Aufgabe')`);
    await page.eval(`[...document.querySelectorAll('.row')].find((row) => row.textContent.includes('UI-Test Aufgabe')).querySelector('[data-action="toggle"]').click();`);
    await page.waitFor(`[...document.querySelectorAll('.row.is-done')].some((row) => row.textContent.includes('UI-Test Aufgabe'))`);
  });

  test('a reached amount stays in "Do today" and can go beyond the target', async () => {
    await addEntry('routine');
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
    // An exercise's values are changed inside the plans view; the form must be handled there, never sent as a page request.
    await click('[data-action="fitness-expand"]');
    await page.waitFor(`document.querySelector('#plans-view .exercise-form')`);
    await page.eval(`const form = document.querySelector('#plans-view .exercise-form'); form.elements.weight.value = '61,5'; form.requestSubmit();`);
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.plans[0].days[0].exercises[0].weight === 61.5`);
    assert.equal(await page.eval(`return location.search;`), '', 'the form did not reload the page');
    await page.eval(`const form = document.querySelector('.weight-form'); form.elements.weight.value = '82,4'; form.requestSubmit();`);
    await page.waitFor(`document.querySelector('#fitness-today .weight-form [name="weight"]').value.includes('82')`);
    await click('[data-action="fitness-goal"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor [name="fitnessSource"]')?.value.includes('bodyweight')`);
    await page.eval(`document.querySelector('#editor form').requestSubmit();`);
    await page.waitFor(`!document.querySelector('#editor').open`);
    await page.eval(`const input = document.querySelector('#fitness-today .weight-form [name="weight"]'); input.value = '81,5'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.goals.some((goal) => goal.fitnessSource?.type === 'bodyweight' && goal.progress === 81.5)`);
    // Only one open goal follows the body weight: the button is off, and the editor of another goal does not offer the weight.
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('[data-action="fitness-goal"]')?.disabled === true`);
    await page.eval(`localStorage.setItem('daymile-workspace', JSON.stringify((() => { const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.goals.push({ id: 'other-goal', title: 'Anderes Ziel', direction: 'decrease', target: 70, progress: 90, startValue: 90, step: 1, unit: 'kg', milestones: [], categoryIds: [] }); w.revision++; return w; })()));`);
    await page.reload();
    await page.eval(`location.hash = '#goals';`);
    await page.waitFor(`[...document.querySelectorAll('.goal-card')].some((card) => card.textContent.includes('Anderes Ziel'))`);
    await page.eval(`[...document.querySelectorAll('.goal-card')].find((card) => card.textContent.includes('Anderes Ziel')).querySelector('[data-action="menu"]').click();`);
    await page.waitFor(`document.querySelector('#actions').open`);
    await click('#actions [data-quick="edit"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor [name="fitnessSource"]')`);
    assert.equal(await page.eval(`return [...document.querySelector('#editor [name="fitnessSource"]').options].some((option) => option.value.includes('bodyweight'));`), false, 'the body weight is not offered twice');
    await page.eval(`document.querySelector('#editor').close();`);
    // The goal that follows the weight goes away, so the next one can be linked.
    await page.eval(`localStorage.setItem('daymile-workspace', JSON.stringify((() => { const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.goals = w.content.goals.filter((goal) => goal.fitnessSource?.type !== 'bodyweight'); w.revision++; return w; })()));`);
    await page.reload();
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
    await page.waitFor(`document.querySelector('#fitness-goals .goal-panel .goal-track') && document.querySelector('#fitness-goals .goal-station[data-state="current"], #fitness-goals .goal-station[data-state="ahead"]')`);
    // Every field has its save button; it is off while the shown value is the saved one and on once it was changed.
    assert.equal(await page.eval(`return [...document.querySelectorAll('#fitness-today .weight-form button[type="submit"]')].every((button) => button.disabled) && document.querySelectorAll('#fitness-today .weight-form button[type="submit"]').length === 2;`), true, 'both save buttons start off');
    await page.eval(`const input = document.querySelector('#fitness-today [name="steps"]'); input.value = '1234'; input.dispatchEvent(new Event('input', { bubbles: true }));`);
    assert.equal(await page.eval(`return document.querySelector('#fitness-today .steps-form button[type="submit"]').disabled;`), false, 'a changed value turns the button on');
    await page.eval(`const input = document.querySelector('#fitness-today [name="steps"]'); input.value = input.dataset.savedValue; input.dispatchEvent(new Event('input', { bubbles: true }));`);
    assert.equal(await page.eval(`return document.querySelector('#fitness-today .steps-form button[type="submit"]').disabled;`), true, 'the saved value turns it off again');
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

  test('the last days keep their columns when marks change', async () => {
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('.last-days-table')`);
    const columns = () => page.eval(`return [...document.querySelectorAll('.last-days-table tbody tr')].map((row) => [...row.children].map((cell) => Math.round(cell.getBoundingClientRect().left) + ':' + Math.round(cell.getBoundingClientRect().width)).join(' '));`);
    const before = await columns();
    assert.equal(new Set(before).size, 1, 'every row has the same columns');
    // Marks on several days, from none to all three (with two trainings).
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const days = {}; const list = [{}, { alcohol: true }, { sick: true }, { trained: 2 }, { alcohol: true, sick: true, trained: 2 }, { trained: 1, sick: true }, { alcohol: true, trained: 1 }];
      list.forEach((marks, index) => { days[new Date(Date.now() - (index + 1) * 86400000).toISOString().slice(0, 10)] = marks; });
      w.content.fitness.days = days; w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('.last-days-table')`);
    const after = await columns();
    assert.equal(new Set(after).size, 1, 'rows with different marks keep the same columns: ' + after.join(' | '));
    assert.equal(after[0], before[0], 'the columns did not move');
  });

  test('every kind of control reacts to the mouse pointer, also when it is switched on', async () => {
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('[data-action="fitness-mark"]')`);
    const look = (selector) => page.eval(`const el = document.querySelector(${JSON.stringify(selector)}); const cs = getComputedStyle(el); return [cs.backgroundColor, cs.color, cs.borderColor, cs.filter, cs.opacity, cs.textDecorationLine, cs.boxShadow].join('|');`);
    const failures = [];
    const check = async (selector) => {
      await page.hover('h1');
      const resting = await look(selector);
      await page.hover(selector);
      if (resting === await look(selector)) failures.push(selector);
    };
    for (const selector of ['[data-action="fitness-mark"][data-mark="alcohol"]', '[data-action="fitness-weight-details"]', '[data-action="fitness-plans"]', '#navigation a:not([aria-current])', '.settings-button']) await check(selector);
    // Switched on: the three marks of today.
    for (const mark of ['alcohol', 'sick', 'trained']) {
      await click(`[data-action="fitness-mark"][data-mark="${mark}"]`);
      await page.waitFor(`document.querySelector('[data-action="fitness-mark"][data-mark="${mark}"][aria-pressed="true"]')`);
      await check(`[data-action="fitness-mark"][data-mark="${mark}"]`);
    }
    // The chart toggles and the table marks inside the weight dialog.
    await click('[data-action="fitness-weight-details"]');
    await page.waitFor(`document.querySelector('#weight-details').open`);
    for (const selector of ['.overlay-toggle', '.overlay-toggle[aria-pressed="true"]', '.wd-add > summary', '.wd-month > summary', '.wd-stats > summary']) {
      if (await page.eval(`return Boolean(document.querySelector(${JSON.stringify(selector)}));`)) await check(selector);
    }
    await page.eval(`document.querySelector('#weight-details').close();`);
    // Leave today's marks as they were for the next test.
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.fitness.days = {}; w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    assert.deepEqual(failures, [], 'no visible reaction on hover');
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
    // A goal whose value changed during the week shows up in the review.
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
      w.content.goals.push({ id: 'review-goal', title: 'Review-Ziel', date: '', direction: 'increase', target: 10, progress: 5, startValue: 0, step: 1, unit: 'x', milestones: [], categoryIds: [], log: { [day(-9)]: 2, [day(0)]: 5 } });
      w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    await page.eval(`location.hash = '#today';`);
    await click('[data-action="today-mode"][data-mode="week"]');
    await page.waitFor(`document.querySelector('.week-review')?.textContent.includes('UI-Test Aufgabe')`);
    await click('[data-action="review-week"][data-offset="-1"]');
    await page.waitFor(`document.querySelector('.week-review .review-nav span').textContent.length > 0 && document.querySelector('[data-action="review-week"][data-offset="0"]')`);
    // The tomorrow tab shows only the next day.
    await click('[data-action="today-mode"][data-mode="tomorrow"]');
    await page.waitFor(`document.querySelectorAll('.week-day').length === 1 && /Tomorrow|Morgen/.test(document.querySelector('.week-day h2').textContent) && document.querySelector('[data-mode="tomorrow"][aria-pressed="true"]')`);
    await click('[data-action="today-mode"][data-mode="day"]');
    // The steps routine shows an amount chart in its history.
    await page.eval(`location.hash = '#routines';`);
    await page.waitFor(`[...document.querySelectorAll('.row')].some((row) => row.textContent.includes('Schritte'))`);
    await page.eval(`[...document.querySelectorAll('.row')].find((row) => row.textContent.includes('Schritte')).querySelector('[data-action="menu"]').click();`);
    await page.waitFor(`document.querySelector('#actions').open && document.querySelector('#actions .amount-chart')`);
    // Save it as a template and start a new routine from it.
    await click('#actions [data-quick="template"]');
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.templates?.length === 1`);
    // The one New button asks what to add.
    await click('[data-action="new-choose"]');
    await page.waitFor(`document.querySelector('#new-menu').open && document.querySelectorAll('#new-menu [data-action="new-kind"]').length === 3`);
    await click('#new-menu [data-action="new-kind"][data-kind="routine"]');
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
    await addEntry('task');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'Kopie-Test'; form.requestSubmit();`);
    await page.waitFor(`(await new Promise((resolve) => { const open = indexedDB.open('daymile-auto-backups', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('days', { keyPath: 'date' });
      open.onsuccess = () => { const request = open.result.transaction('days').objectStore('days').getAll(); request.onsuccess = () => resolve(request.result.some((copy) => copy.json.includes('Kopie-Test'))); request.onerror = () => resolve(false); };
      open.onerror = () => resolve(false); }))`, 15000);
  });

  test('tasks, routines and goals share one area; four areas fill the bottom bar', async () => {
    await page.eval(`location.hash = '#today';`);
    await page.metrics(390, 844);
    try {
      const areas = await page.eval(`return [...document.querySelectorAll('#navigation > a')].map((link) => link.getAttribute('href'));`);
      assert.deepEqual(areas, ['#today', '#tasks', '#fitness', '#trips']);
      assert.equal(await page.eval(`return document.querySelector('.nav-more');`), null, 'four areas need no More menu');
      // The switch opens the other lists; the Plan entry then leads to the list used last.
      await page.eval(`location.hash = '#tasks';`);
      await page.waitFor(`document.querySelector('.plan-switch [data-page="goals"]')`);
      await click('.plan-switch [data-page="goals"]');
      await page.waitFor(`location.hash === '#goals' && document.querySelector('.plan-switch [data-page="goals"][aria-pressed="true"]')`);
      await page.eval(`location.hash = '#fitness';`);
      await page.waitFor(`document.querySelector('#navigation a[href="#goals"][aria-current], #navigation a[href="#goals"]')`);
      assert.equal(await page.eval(`return document.querySelector('#navigation > a:nth-child(2)').getAttribute('href');`), '#goals');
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

  test('nothing runs out of the screen with extreme data on the smallest phone', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    await page.eval(EXTREME_DATA);
    await page.reload();
    await page.metrics(320, 640);
    const audit = `window.__layout = (scope) => {
      const root = document.querySelector(scope); const vw = document.documentElement.clientWidth; const issues = [];
      const visible = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && (r.width || r.height); };
      const scrollable = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll)/.test(ps.overflowX) && p.scrollWidth > p.clientWidth) return true; if (p === root) break; } return false; };
      for (const el of root.querySelectorAll('*')) {
        if ((el.closest('svg') && el.tagName !== 'svg') || el.closest('.sr-only') || !visible(el)) continue;
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (!scrollable(el) && (r.right > vw + 1 || r.left < -1) && cs.position !== 'fixed') issues.push('overflow ' + el.tagName + '.' + String(el.className?.baseVal ?? el.className).slice(0, 30) + ' ' + Math.round(r.right));
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const ps = getComputedStyle(p);
          if (/(hidden|clip)/.test(ps.overflowX) && !/(progress|svg)/i.test(p.tagName)) { const pr = p.getBoundingClientRect(); if (pr.width && (r.right > pr.right + 1.5 || r.left < pr.left - 1.5) && cs.position !== 'absolute') issues.push('cut ' + el.tagName + '.' + String(el.className?.baseVal ?? el.className).slice(0, 30) + ' in ' + String(p.className).slice(0, 30)); break; }
          if (/(auto|scroll)/.test(ps.overflowX)) break;
        }
      }
      if (document.documentElement.scrollWidth > vw + 1) issues.push('page wider ' + document.documentElement.scrollWidth);
      return [...new Set(issues)].slice(0, 8);
    };`;
    const problems = [];
    try {
      await page.eval(audit);
      for (const hash of ['today', 'tasks', 'routines', 'goals', 'fitness']) {
        await page.eval(`location.hash = '#${hash}';`);
        await new Promise((resolve) => setTimeout(resolve, 500));
        // Open the details with the amount form and chart, so they are checked too.
        await page.eval(`document.querySelectorAll('#view-content [data-action="expand"][aria-expanded="false"]').forEach((button) => button.click());`);
        await new Promise((resolve) => setTimeout(resolve, 300));
        const found = await page.eval(`return window.__layout('#view-content');`);
        if (found.length) problems.push(hash + ': ' + found.join('; '));
      }
      for (const [name, open] of [['plans view', `document.querySelector('[data-action="fitness-plans"]').click();`], ['weight details', `document.querySelector('[data-action="fitness-weight-details"]').click();`]]) {
        await page.eval(`location.hash = '#fitness';`);
        await new Promise((resolve) => setTimeout(resolve, 400));
        await page.eval(open);
        await new Promise((resolve) => setTimeout(resolve, 800));
        await page.eval(`document.querySelector('[data-wd-stats] > summary')?.click(); document.querySelectorAll('.wd-month').forEach((month, index) => { if (index < 2) month.open = true; });`);
        const found = await page.eval(`return window.__layout('dialog[open]');`);
        if (found.length) problems.push(name + ': ' + found.join('; '));
        await page.eval(`for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();`);
      }
    } finally {
      await page.metrics(1280, 900);
      await page.eval(`localStorage.setItem('daymile-workspace', ${JSON.stringify(original)}); location.hash = '#today';`);
      await page.reload();
    }
    assert.deepEqual(problems, []);
  });

  test('steps: typed in Fitness, followed by a routine, shown and changed on Today', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    try {
      await page.eval(`location.hash = '#fitness';`);
      await page.waitFor(`document.querySelector('#fitness-today .steps-form [name="steps"]')`);
      // A wrong value is refused with a reason, a good one saves by itself.
      await page.eval(`const input = document.querySelector('.steps-form [name="steps"]'); input.value = '12abc'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`document.querySelector('.steps-form [name="steps"]').getAttribute('aria-invalid') === 'true' && document.querySelector('.steps-form .save-note').dataset.saved === 'error'`);
      await page.eval(`const input = document.querySelector('.steps-form [name="steps"]'); input.value = '6400'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps?.[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })] === 6400`);
      // The daily target is a routine that follows the steps.
      await click('[data-action="fitness-steps-routine"]');
      await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor [name="followSteps"]')?.checked`);
      await page.eval(`document.querySelector('#editor form').requestSubmit();`);
      await page.waitFor(`!document.querySelector('#editor').open`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.routines.some((routine) => routine.fitnessSource?.type === 'steps' && routine.measurement.amount === 6400000)`);
      assert.equal(await page.eval(`return document.querySelectorAll('#fitness-steps-goals .goal-panel').length;`), 1, 'the daily target is shown with the step goals');
      assert.ok(await page.eval(`return document.querySelector('[data-action="fitness-steps-routine"]') === null && document.querySelector('#fitness-steps-goals [data-action="edit"]') !== null;`), 'the button turns into an edit button');
      // Weight and steps are entered in Fitness only: Today has no entry fields and no row of the steps routine.
      await page.eval(`location.hash = '#today';`);
      await page.waitFor(`document.querySelector('.today-hero')`);
      assert.equal(await page.eval(`return document.querySelector('#fitness-today') === null && document.querySelector('#fitness-link') === null;`), true, 'no entry fields and no link card by default');
      assert.equal(await page.eval(`return [...document.querySelectorAll('#view-content .row')].some((row) => /10[.,]000 (steps|Schritte)/i.test(row.textContent));`), false, 'the steps routine is not a row of the lists');
      // The setting adds a card that leads to the entry in Fitness.
      await page.eval(`const preferences = JSON.parse(localStorage.getItem('daymile-preferences') ?? '{}'); preferences.todayFitnessLink = true; localStorage.setItem('daymile-preferences', JSON.stringify(preferences));`);
      await page.reload();
      await page.waitFor(`document.querySelector('#fitness-link a[href="#fitness"]')`);
      // The routine and goals that follow the steps or the weight are not listed under Plan either.
      await page.eval(`location.hash = '#routines';`);
      await page.waitFor(`document.querySelector('.plan-switch')`);
      assert.equal(await page.eval(`return [...document.querySelectorAll('#view-content .row')].some((row) => /10[.,]000 (steps|Schritte)/i.test(row.textContent));`), false);
    } finally {
      await page.eval(`localStorage.setItem('daymile-workspace', ${JSON.stringify(original)}); location.hash = '#today';`);
      await page.reload();
    }
  });

  test('steps in detail: figures, charts, days added later, corrected and deleted', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    try {
      // Two weeks of steps to look at.
      await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const steps = {};
        for (let day = 0; day < 14; day++) steps[new Date(Date.now() - day * 86400000).toISOString().slice(0, 10)] = 4000 + day * 450;
        w.content.fitness = { ...(w.content.fitness ?? {}), steps }; w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
      await page.reload();
      await page.eval(`location.hash = '#fitness';`);
      await page.waitFor(`document.querySelector('[data-action="fitness-steps-details"]')`);
      // The last days show the steps column, and the details open with figures and three charts.
      assert.ok(await page.eval(`return document.querySelectorAll('.last-days-table tbody tr td:nth-child(4)').length === 7 && document.querySelector('.last-days .stat-chips').textContent.includes('Ø');`));
      await click('[data-action="fitness-steps-details"]');
      await page.waitFor(`document.querySelector('#steps-details').open && document.querySelectorAll('#steps-details .chart-card .chart, #steps-details .chart-card .chart-empty').length === 3`);
      assert.ok(await page.eval(`return document.querySelectorAll('#steps-details .stat-cell').length >= 5 && document.querySelectorAll('#steps-details .wd-month').length >= 1;`));
      // A day is added later, corrected and deleted (with a confirmation).
      const long = await page.eval(`return new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);`);
      await page.eval(`document.querySelector('#steps-details .wd-add').open = true; const form = document.querySelector('#steps-details [data-sd-form="add"]'); form.elements.date.value = '${long}'; form.elements.steps.value = '9100'; form.requestSubmit();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === 9100`);
      await page.eval(`document.querySelector('#steps-details [data-sd-form="add"]').elements.steps.value = 'viel'; document.querySelector('#steps-details [data-sd-form="add"]').requestSubmit();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === 9100`);
      await page.eval(`document.querySelectorAll('#steps-details .wd-month').forEach((month) => { month.open = true; }); document.querySelector('#steps-details [data-sd-edit="${long}"]').click();`);
      await page.waitFor(`document.querySelector('#steps-details .wd-input')`);
      await page.eval(`const input = document.querySelector('#steps-details .wd-input'); input.value = '9200'; input.form.requestSubmit();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === 9200`);
      await page.eval(`document.querySelectorAll('#steps-details .wd-month').forEach((month) => { month.open = true; }); document.querySelector('#steps-details [data-sd-delete="${long}"]').click();`);
      await page.waitFor(`document.querySelector('#confirmation').open`);
      await click('#confirm-action');
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === undefined`);
    } finally {
      await page.eval(`document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()); localStorage.setItem('daymile-workspace', ${JSON.stringify(original)}); location.hash = '#today';`);
      await page.reload();
    }
  });

  test('a task that was just ticked keeps its place and is not struck through', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    try {
      await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
        const task = (id, title) => ({ id, title, notes: '', date: today, start: '', startTime: '', dueTime: '', completedOn: null, important: false, categoryIds: [] });
        w.content.tasks = [task('hold-a', 'AAA zuerst'), task('hold-b', 'BBB danach'), task('hold-c', 'CCC zuletzt')]; w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
      await page.reload();
      await page.eval(`location.hash = '#today';`);
      await page.waitFor(`[...document.querySelectorAll('.row')].some((row) => row.textContent.includes('AAA zuerst'))`);
      const order = () => page.eval(`return [...document.querySelectorAll('#view-content .row')].map((row) => row.querySelector('.entry-title').textContent.trim()).filter((title) => /^(AAA|BBB|CCC)/.test(title));`);
      assert.deepEqual(await order(), ['AAA zuerst', 'BBB danach', 'CCC zuletzt']);
      await page.eval(`[...document.querySelectorAll('#view-content .row')].find((row) => row.textContent.includes('AAA zuerst')).querySelector('[data-action="toggle"]').click();`);
      await page.waitFor(`[...document.querySelectorAll('#view-content .row.is-done')].some((row) => row.textContent.includes('AAA zuerst'))`);
      // It is done, but still on top, and nothing is struck through.
      assert.deepEqual(await order(), ['AAA zuerst', 'BBB danach', 'CCC zuletzt'], 'the ticked task did not jump');
      assert.equal(await page.eval(`return getComputedStyle([...document.querySelectorAll('#view-content .row.is-done .entry-title')][0]).textDecorationLine;`), 'none');
    } finally {
      await page.eval(`localStorage.setItem('daymile-workspace', ${JSON.stringify(original)});`);
      await page.reload();
    }
  });

  test('no page and no window gets a horizontal scrollbar, at any width', { timeout: 240000 }, async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    await page.eval(EXTREME_DATA);
    await page.reload();
    const audit = `window.__hscroll = (selector) => {
      const root = document.querySelector(selector); const vw = document.documentElement.clientWidth; const out = [];
      const describe = (el) => el.tagName + '#' + el.id + '.' + String(el.className?.baseVal ?? el.className).slice(0, 40);
      if (document.documentElement.scrollWidth > vw + 1) out.push('page ' + document.documentElement.scrollWidth + '>' + vw);
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none') continue;
        if (/(auto|scroll)/.test(cs.overflowX) && el.clientWidth && el.scrollWidth > el.clientWidth + 1) out.push('scrolls ' + describe(el) + ' ' + el.scrollWidth + '>' + el.clientWidth);
      }
      const frame = root.querySelector('iframe.trips-frame');
      if (frame?.contentDocument?.documentElement) {
        const inner = frame.contentDocument.documentElement;
        if (!frame.contentDocument.body?.children.length) out.push('trip planner has not loaded');
        if (inner.scrollWidth > inner.clientWidth + 1) out.push('trip planner ' + inner.scrollWidth + '>' + inner.clientWidth);
        for (const el of frame.contentDocument.querySelectorAll('*')) {
          const cs = frame.contentWindow.getComputedStyle(el);
          if (cs.display !== 'none' && /(auto|scroll)/.test(cs.overflowX) && el.clientWidth && el.scrollWidth > el.clientWidth + 1) out.push('trip planner scrolls ' + el.tagName + '.' + String(el.className).slice(0, 30) + ' ' + el.scrollWidth + '>' + el.clientWidth);
        }
      }
      return [...new Set(out)].slice(0, 5);
    };`;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const closeAll = `document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());`;
    const day = `document.querySelector('[data-action="today-mode"][data-mode="day"]')?.click();`;
    const pageState = (name, hash, extra = '') => [name, hash, extra, '#view-content', closeAll + day, 250];
    const dialogState = (name, hash, open, selector, wait = 300) => [name, hash, open, selector, closeAll, wait];
    const states = [
      pageState('today', '#today'),
      pageState('week', '#today', `document.querySelector('[data-action="today-mode"][data-mode="week"]').click();`),
      pageState('tomorrow', '#today', `document.querySelector('[data-action="today-mode"][data-mode="tomorrow"]').click();`),
      pageState('tasks', '#tasks', `document.querySelectorAll('#view-content [data-action="expand"]').forEach((button) => button.click());`),
      pageState('routines', '#routines', `document.querySelectorAll('#view-content [data-action="expand"]').forEach((button) => button.click());`),
      pageState('goals', '#goals', `document.querySelectorAll('#view-content [data-action="expand"]').forEach((button) => button.click());`),
      pageState('fitness', '#fitness'),
      [...pageState('trips', '#trips').slice(0, 5), 1500],
      dialogState('new menu', '#tasks', `document.querySelector('[data-action="new-choose"]').click();`, '#new-menu'),
      dialogState('new task', '#tasks', `document.querySelector('[data-action="new-choose"]').click(); document.querySelector('#new-menu [data-kind="task"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
      dialogState('new routine', '#tasks', `document.querySelector('[data-action="new-choose"]').click(); document.querySelector('#new-menu [data-kind="routine"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
      dialogState('new goal', '#tasks', `document.querySelector('[data-action="new-choose"]').click(); document.querySelector('#new-menu [data-kind="goal"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
      dialogState('edit routine', '#routines', `document.querySelector('#view-content [data-action="menu"][data-kind="routine"]').click(); document.querySelector('#actions [data-quick="edit"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
      dialogState('edit goal', '#goals', `document.querySelector('#view-content [data-action="menu"][data-kind="goal"]').click(); document.querySelector('#actions [data-quick="edit"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
      dialogState('routine menu', '#routines', `document.querySelector('#view-content [data-action="menu"][data-kind="routine"]').click();`, '#actions'),
      dialogState('task menu', '#tasks', `document.querySelector('#view-content [data-action="menu"][data-kind="task"]').click();`, '#actions'),
      dialogState('goal menu', '#goals', `document.querySelector('#view-content [data-action="menu"][data-kind="goal"]').click();`, '#actions'),
      dialogState('search', '', `document.querySelector('#search-button').click();`, '#search-dialog'),
      dialogState('plans', '#fitness', `document.querySelector('[data-action="fitness-plans"]').click();`, '#plans-view'),
      dialogState('plan editor', '#fitness', `document.querySelector('[data-action="fitness-plans"]').click(); document.querySelector('#plans-view [data-action="fitness-plan-new"]').click();`, '#plan-editor'),
      dialogState('weight details', '#fitness', `document.querySelector('[data-action="fitness-weight-details"]').click(); setTimeout(() => document.querySelectorAll('#weight-details .wd-month').forEach((month, index) => { month.open = index < 3; }), 700);`, '#weight-details', 1100),
      dialogState('steps details', '#fitness', `document.querySelector('[data-action="fitness-steps-details"]').click(); setTimeout(() => document.querySelectorAll('#steps-details .wd-month').forEach((month) => { month.open = true; }), 700);`, '#steps-details', 1100),
      dialogState('routine menu, all sections', '#routines', `document.querySelector('#view-content [data-action="menu"][data-kind="routine"]').click(); document.querySelectorAll('#actions details').forEach((d) => { d.open = true; });`, '#actions'),
      dialogState('plans, exercise opened', '#fitness', `document.querySelector('[data-action="fitness-plans"]').click(); setTimeout(() => document.querySelector('#plans-view [data-action="fitness-expand"]')?.click(), 400);`, '#plans-view', 900),
      dialogState('weight details, editing', '#fitness', `document.querySelector('[data-action="fitness-weight-details"]').click(); setTimeout(() => { document.querySelectorAll('#weight-details .wd-month').forEach((month, index) => { month.open = index < 2; }); document.querySelector('#weight-details .wd-add').open = true; document.querySelector('#weight-details [data-wd-edit]')?.click(); }, 700);`, '#weight-details', 1200),
      dialogState('steps details, editing', '#fitness', `document.querySelector('[data-action="fitness-steps-details"]').click(); setTimeout(() => { document.querySelectorAll('#steps-details .wd-month').forEach((month) => { month.open = true; }); document.querySelector('#steps-details .wd-add').open = true; document.querySelector('#steps-details [data-sd-edit]')?.click(); }, 700);`, '#steps-details', 1200),
      dialogState('install guide', '', `document.querySelector('#install-guide').showModal();`, '#install-guide'),
      dialogState('confirmation', '', `document.querySelector('#confirm-title').textContent = 'Sehr langer Titel einer Rückfrage mit vielen Wörtern'; document.querySelector('#confirm-text').textContent = 'Ein sehr langer Text '.repeat(20); document.querySelector('#confirmation').showModal();`, '#confirmation')
    ];
    const settingsPanels = Number(await page.eval(`document.querySelector('#settings-button').click(); const count = document.querySelectorAll('#settings .settings-nav button').length; document.querySelector('#settings').close(); return count;`));
    for (let index = 0; index < settingsPanels; index++) {
      states.push(dialogState('settings panel ' + index, '', `document.querySelector('#settings-button').click(); document.querySelectorAll('#settings .settings-nav button')[${index}].click();`, '#settings'));
    }
    const problems = [];
    try {
      for (const width of [320, 360, 768, 1280]) {
        await page.metrics(width, 800);
        await page.eval(audit);
        for (const [name, hash, open, selector, close, wait] of states) {
          try {
            // A page needs time to render only when the hash changes.
            if (hash && await page.eval(`if (location.hash === '${hash}') return false; location.hash = '${hash}'; return true;`)) await sleep(350);
            if (open) await page.eval(open);
            await sleep(wait);
            const found = await page.eval(`return window.__hscroll(${JSON.stringify(selector)});`);
            if (found.length) problems.push(width + ' px, ' + name + ': ' + found.join('; '));
          } catch (error) {
            problems.push(width + ' px, ' + name + ': ' + error.message.slice(0, 120));
          }
          await page.eval(close);
        }
      }
    } finally {
      await page.metrics(1280, 900);
      await page.eval(`${closeAll} localStorage.setItem('daymile-workspace', ${JSON.stringify(original)}); location.hash = '#today';`);
      await page.reload();
    }
    assert.deepEqual(problems, []);
  });

  test('the amount form of a routine is orderly on a phone', async () => {
    await page.eval(`location.hash = '#routines';`);
    await page.waitFor(`document.querySelector('#view-content [data-action="expand"]')`);
    await page.metrics(320, 640);
    try {
      const result = await page.eval(`const original = localStorage.getItem('daymile-workspace'); const w = JSON.parse(original); const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
        w.content.routines.push({ id: 'steps', title: '6k Schritte', notes: '', every: 1, unit: 'days', weekdays: null, start: today, end: '', dueTime: '', lastDone: null, completedOn: null, measurement: { target: 6000000, step: 500000, unit: 'Schritte', amount: 6400000, occurrence: today }, log: { [today]: 6400000 }, logSince: today, categoryIds: [] });
        w.revision += 10; localStorage.setItem('daymile-workspace', JSON.stringify(w)); return original;`);
      await page.reload();
      await page.eval(`location.hash = '#routines';`);
      await page.waitFor(`[...document.querySelectorAll('li, .row')].some((row) => row.textContent.includes('6k Schritte'))`);
      await page.eval(`[...document.querySelectorAll('li, .row')].find((row) => row.textContent.includes('6k Schritte')).querySelector('[data-action="expand"]').click();`);
      await page.waitFor(`document.querySelector('.progress-editor')`);
      const layout = await page.eval(`const box = (el) => el.getBoundingClientRect(); const form = document.querySelector('.progress-editor'); const [minus, plus] = form.querySelectorAll(':scope > .button.small'); const input = form.querySelector('input'); const card = form.closest('.entry-details');
        return { equal: Math.abs(box(minus).width - box(plus).width) < 1.5, inside: [...form.children].every((el) => !box(el).width || (box(el).right <= box(card).right + 1 && box(el).left >= box(card).left - 1)), inputWide: box(input).width > 150, legend: document.querySelectorAll('.entry-details .compare-bar .compare-mark').length >= 1 };`);
      assert.deepEqual(layout, { equal: true, inside: true, inputWide: true, legend: true });
      await page.eval(`localStorage.setItem('daymile-workspace', ${JSON.stringify(result)});`);
    } finally {
      await page.metrics(1280, 900);
      await page.reload();
    }
  });
});
