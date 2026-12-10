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

/** Starts the household page `hash` with an empty household (a new one comes with examples). */
async function emptyHousehold(page, hash) {
  await page.eval(`localStorage.removeItem('daymile-household'); location.hash = '${hash}';`);
  await page.reload();
  await page.waitFor(`localStorage.getItem('daymile-household')`);
  await page.eval(`const stored = JSON.parse(localStorage.getItem('daymile-household'));
    stored.content.articles = []; stored.content.shopping = []; stored.revision += 1;
    localStorage.setItem('daymile-household', JSON.stringify(stored));`);
  await page.reload();
}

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
  /** Creates a task through the editor (ticked if `done`) and waits until it is listed. */
  const addTask = async (title, done = false) => {
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('.hero-actions [data-action="new-choose"]')`);
    await addEntry('task');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = ${JSON.stringify(title)}; form.requestSubmit();`);
    const row = `[...document.querySelectorAll('.row')].find((row) => row.querySelector('.entry-title')?.textContent.trim() === ${JSON.stringify(title)})`;
    await page.waitFor(`${row}`);
    if (done) {
      await page.eval(`${row}.querySelector('[data-action="toggle"]').click();`);
      await page.waitFor(`${row}?.classList.contains('is-done')`);
    }
  };
  const click = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click();`);
  // Fitness has three parts (today with the last 7 days, goals); the tests switch to the one they need.
  const tab = async (name) => {
    await page.waitFor(`document.querySelector('[data-action="fitness-tab"][data-tab="${name}"]')`);
    await page.eval(`document.querySelector('[data-action="fitness-tab"][data-tab="${name}"]').click();`);
  };
  const text = (selector) => page.eval(`return document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, ' ').trim() ?? null;`);
  const titles = () => page.eval(`return [...document.querySelectorAll('.entry-title')].map((element) => element.textContent.trim());`);

  test('a task with steps: added right in the editor, ticked one by one, the task itself ticked last', async () => {
    await addEntry('task');
    await page.waitFor(`document.querySelector('#editor').open`);
    // The steps are visible below the date, not folded away.
    assert.equal(await page.eval(`return Boolean(document.querySelector('#editor .steps-field [data-add-checklist]')?.offsetParent);`), true);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'UI-Test Wäsche aufhängen';
      for (const step of ['Trockene Wäsche zusammenlegen', 'Waschmaschine anmachen']) {
        form.querySelector('[data-add-checklist]').click();
        [...form.querySelectorAll('[name="checklistTitle"]')].at(-1).value = step;
      }`);
    // Steps can be put in order: the first cannot go up, the last not down.
    const moves = () => page.eval(`return [...document.querySelectorAll('#editor .checklist-row')].map((row) => [...row.querySelectorAll('[data-move-checklist]')].map((button) => button.disabled));`);
    assert.deepEqual(await moves(), [[true, false], [false, true]]);
    await page.eval(`[...document.querySelectorAll('#editor .checklist-row')][1].querySelector('[data-move-checklist="-1"]').click();`);
    assert.deepEqual(await page.eval(`return [...document.querySelectorAll('#editor [name="checklistTitle"]')].map((input) => input.value);`),
      ['Waschmaschine anmachen', 'Trockene Wäsche zusammenlegen']);
    assert.deepEqual(await moves(), [[true, false], [false, true]]);
    assert.equal(await page.eval(`return document.activeElement.dataset.moveChecklist ?? document.activeElement.name;`), '1',
      'sorting does not put the cursor into a step');
    await page.eval(`document.querySelector('#editor form').requestSubmit();`);
    const row = `[...document.querySelectorAll('#view-content .row')].find((row) => row.textContent.includes('UI-Test Wäsche aufhängen'))`;
    await page.waitFor(`${row}?.querySelector('.mini-value')?.textContent.includes('0/2')`);
    // The row's tick is the task itself; the title folds the steps out.
    assert.equal(await page.eval(`return ${row}.querySelector('[data-control="check"]').dataset.action;`), 'toggle');
    await page.eval(`${row}.querySelector('.entry-title.expandable').click();`);
    await page.waitFor(`${row}?.querySelectorAll('.checklist [data-action="check-item"]').length === 2`);
    assert.deepEqual(await page.eval(`return [...${row}.querySelectorAll('.checklist-title')].map((title) => title.textContent);`),
      ['Waschmaschine anmachen', 'Trockene Wäsche zusammenlegen'], 'saved in the new order');
    await page.eval(`${row}.querySelector('.checklist [data-action="check-item"]').click();`);
    await page.waitFor(`${row}?.querySelector('.mini-value')?.textContent.includes('1/2')`);
    assert.equal(await page.eval(`return ${row}.classList.contains('is-done');`), false);
    // While a step is open the task cannot be ticked: it says so and stays open.
    await page.eval(`${row}.querySelector('[data-control="check"]').click();`);
    await page.waitFor(`document.querySelector('.toast')?.textContent.match(/Teilschritt|step/i)`);
    assert.equal(await page.eval(`return ${row}.classList.contains('is-done');`), false, 'not done with an open step');
    await page.eval(`${row}.querySelectorAll('.checklist [data-action="check-item"]')[1].click();`);
    await page.waitFor(`${row}?.querySelector('.mini-value')?.textContent.includes('2/2')`);
    await page.eval(`${row}.querySelector('[data-control="check"]').click();`);
    await page.waitFor(`${row}?.classList.contains('is-done')`);
    await page.eval(`const id = ${row}.querySelector('[data-control="check"]').dataset.id; const w = JSON.parse(localStorage.getItem('daymile-workspace'));
      w.content.tasks = w.content.tasks.filter((task) => task.id !== id); w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    // Routines have the same steps, right below their dates.
    await addEntry('routine');
    await page.waitFor(`document.querySelector('#editor').open`);
    assert.equal(await page.eval(`return Boolean(document.querySelector('#editor .steps-field [data-add-checklist]')?.offsetParent);`), true);
    await page.eval(`document.querySelector('#editor').close();`);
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
    await addTask('UI-Test Aufgabe', true);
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
    await click('[data-section="planner"]');
    await page.eval(`document.querySelector('[data-group="planner/categories"]').open = true;
      const input = document.querySelector('#category-form [name="name"]'); input.focus(); input.value = 'Einkau';`);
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

  test('trips: the trip of the former planner is taken over; the route, the lists and the header follow', async () => {
    await page.eval(`localStorage.removeItem('daymile-trips');
      localStorage.setItem('trip-planner-v1', JSON.stringify({ info: { destination: 'Lissabon', outLegs: [{ from: 'Köln', to: 'Frankfurt', mode: 'Bahn', time: '08:00', dur: '1:30' }] }, todos: [{ t: 'Pass', d: true }] }));
      location.hash = '#trips';`);
    await page.reload();
    try {
      await page.waitFor(`document.querySelector('[data-action="trips-menu"]')?.textContent.includes('Lissabon')`);
      assert.equal(await text('#page-title'), 'Trips');
      assert.equal(await text('[id^="trip-summary-outbound"]'), '08:00 – about 09:30 (1 h 30 min)');
      // A field saves when it is left; the times are calculated again at once, the focus stays in the next field.
      await page.eval(`const field = document.querySelector('[data-trip-input="leg"][data-name="duration"]'); const next = document.querySelector('[data-trip-input="leg"][data-name="mode"]');
        field.focus(); field.value = '200'; next.focus(); field.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`document.querySelector('[id^="trip-summary-outbound"]')?.textContent.includes('about 10:00')`);
      assert.equal(await page.eval(`return document.activeElement.dataset.name;`), 'mode');
      // The lists: add, tick; the header counts what is ticked.
      await page.eval(`location.hash = '#trip-lists';`);
      await page.waitFor(`document.querySelector('#trip-add-todos')`);
      await page.eval(`const input = document.querySelector('#trip-add-todos'); input.value = 'Tickets'; input.form.requestSubmit();`);
      await page.waitFor(`document.querySelector('.trip-list')?.textContent.includes('Tickets') && document.activeElement?.id === 'trip-add-todos'`);
      await page.waitFor(`document.querySelector('.header-progress-text')?.textContent === '1 of 2 done'`);
      assert.equal(await text('[data-action="plan-page"][aria-pressed="true"]'), 'Lists');
    } finally {
      await page.eval(`localStorage.removeItem('trip-planner-v1');`);
    }
  });

  test('trips: a trip is shared as a link with a QR code, and opening the link offers to add it', async () => {
    const saved = await page.eval(`return localStorage.getItem('daymile-trips');`);
    try {
      await page.eval(`location.hash = '#trips';`);
      await page.waitFor(`document.querySelector('[data-action="trips-menu"]')`);
      await page.eval(`document.querySelector('[data-action="trips-menu"]').click();`);
      await page.waitFor(`document.querySelector('[data-trip-share]')`);
      await page.eval(`document.querySelector('[data-trip-share]').click();`);
      await page.waitFor(`document.querySelector('#trip-share-link')`);
      const link = await page.eval(`return document.querySelector('#trip-share-link').value;`);
      assert.match(link, /#trip=TRIP2:/);
      assert.equal(await page.eval(`return Boolean(document.querySelector('.qr-box svg'));`), true);
      const before = await page.eval(`return JSON.parse(localStorage.getItem('daymile-trips')).content.trips.length;`);
      await page.goto(link);
      await page.reload();
      await page.waitFor(`document.querySelector('#confirm-title')?.textContent === 'Add this trip?' && document.querySelector('#confirmation')?.open`);
      await page.eval(`document.querySelector('#confirm-action').click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-trips')).content.trips.length === ${before} + 1`);
      assert.equal(await page.eval(`return location.hash;`), '#trips');
    } finally {
      await page.eval(`localStorage.${saved === null ? 'removeItem("daymile-trips")' : 'setItem("daymile-trips", ' + JSON.stringify(saved) + ')'}; location.hash = '#today';`);
      await page.reload();
    }
  });

  const workspace = () => page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content;`);

  test('Fitness: a plan from a template, body weight and a goal that follows it', async () => {
    await page.eval(`location.hash = '#fitness';`);
    await tab('today');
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
    await tab('goals');
    await click('[data-action="fitness-goal"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor [name="fitnessSource"]')?.value.includes('bodyweight')`);
    await page.eval(`document.querySelector('#editor form').requestSubmit();`);
    await page.waitFor(`!document.querySelector('#editor').open`);
    await tab('today');
    await page.eval(`const input = document.querySelector('#fitness-today .weight-form [name="weight"]'); input.value = '81,5'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.goals.some((goal) => goal.fitnessSource?.type === 'bodyweight' && goal.progress === 81.5)`);
    // Only one open goal follows the body weight: the button is off, and the editor of another goal does not offer the weight.
    await page.eval(`location.hash = '#fitness';`);
    await tab('today');
    await tab('goals');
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
    await tab('today');
    await page.waitFor(`document.querySelector('.weight-form')`);
    await tab('goals');
    // The goal shows its progress and milestones right in the weight goals.
    await page.waitFor(`document.querySelector('#fitness-goals .goal-panel .goal-track') && document.querySelector('#fitness-goals .goal-station[data-state="current"], #fitness-goals .goal-station[data-state="ahead"]')`);
    await tab('today');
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

  test('alcohol is hidden until it is switched on in the settings', async () => {
    await page.eval(`location.hash = '#fitness';`);
    await tab('today');
    await page.waitFor(`document.querySelector('[data-action="fitness-mark"]')`);
    const shown = async () => {
      await tab('today');
      const marks = await page.eval(`return [...document.querySelectorAll('[data-action="fitness-mark"]')].map((chip) => chip.dataset.mark).join(',');`);
      await tab('today');
      return marks + '|' + await page.eval(`return [...document.querySelectorAll('.last-days .stat-chip')].some((chip) => /Alkohol|Alcohol/.test(chip.textContent));`);
    };
    assert.equal(await shown(), 'sick,trained|false', 'off by default: no alcohol mark and no figure');
    await click('#settings-button');
    await click('[data-section="fitness"]');
    await page.eval(`const box = document.querySelector('#pref-fitnessAlcohol'); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#settings').close();`);
    await tab('today');
    await page.waitFor(`document.querySelector('[data-action="fitness-mark"][data-mark="alcohol"]')`);
    assert.equal(await shown(), 'alcohol,sick,trained|true', 'switched on: the mark and its figure in the usual order');
  });

  test('levels: one tap raises a daily amount to the next level and back', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    try {
      await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const level = (target) => ({ target, days: 0, streak: 0, lastQualifiedOn: null, reachedOn: null });
        w.content.routines.push({ id: 'levels', title: 'Stufen-Routine', notes: '', start: '2026-01-01', every: 1, unit: 'days', lastDone: null,
          measurement: { target: 10000000, step: 500000, unit: 'Schritte', amount: 0 }, milestones: [level(6000), level(8000)] });
        w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w)); location.hash = '#today';`);
      await page.reload();
      const level = `document.querySelector('[data-action="shift-level"][data-id="levels"]')?.closest('.level-switch')?.querySelector('strong')?.textContent`;
      await page.waitFor(`/^(Stufe|Level) 1 (von|of) 3$/.test(${level})`);
      assert.ok(await page.eval(`return document.querySelector('[data-action="shift-level"][data-id="levels"][data-direction="down"]').disabled;`), 'nothing below the first level');
      await click('[data-action="shift-level"][data-id="levels"][data-direction="up"]');
      await page.waitFor(`/^(Stufe|Level) 2 (von|of) 3$/.test(${level})`);
      assert.equal(await page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content.routines.find(({ id }) => id === 'levels').milestones.filter(({ reachedOn }) => reachedOn).length;`), 1);
      await click('[data-action="shift-level"][data-id="levels"][data-direction="down"]');
      await page.waitFor(`/^(Stufe|Level) 1 (von|of) 3$/.test(${level})`);
    } finally {
      await page.eval(`localStorage.setItem('daymile-workspace', ${JSON.stringify(original)});`);
      await page.reload();
    }
  });

  test('the last days keep their columns when marks change', async () => {
    await page.eval(`location.hash = '#fitness';`);
    await tab('today');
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
    await tab('today');
    await page.waitFor(`document.querySelector('.last-days-table')`);
    const after = await columns();
    assert.equal(new Set(after).size, 1, 'rows with different marks keep the same columns: ' + after.join(' | '));
    assert.equal(after[0], before[0], 'the columns did not move');
  });

  test('every kind of control reacts to the mouse pointer, also when it is switched on', async () => {
    await page.eval(`location.hash = '#fitness';`);
    await tab('today');
    await page.waitFor(`document.querySelector('[data-action="fitness-mark"]')`);
    const look = (selector) => page.eval(`const el = document.querySelector(${JSON.stringify(selector)}); const cs = getComputedStyle(el); return [cs.backgroundColor, cs.color, cs.borderColor, cs.filter, cs.opacity, cs.textDecorationLine, cs.boxShadow].join('|');`);
    const failures = [];
    const check = async (selector) => {
      if (/fitness-/.test(selector)) await tab('today');
      await page.hover('h1');
      const resting = await look(selector);
      await page.hover(selector);
      if (resting === await look(selector)) failures.push(selector);
    };
    for (const selector of ['[data-action="fitness-mark"][data-mark="alcohol"]', '[data-action="fitness-details"]', '[data-action="fitness-plans"]', '#navigation a:not([aria-current])', '.settings-button']) await check(selector);
    // Switched on: the three marks of today.
    for (const mark of ['alcohol', 'sick', 'trained']) {
      await tab('today');
      await click(`[data-action="fitness-mark"][data-mark="${mark}"]`);
      await page.waitFor(`document.querySelector('[data-action="fitness-mark"][data-mark="${mark}"][aria-pressed="true"]')`);
      await check(`[data-action="fitness-mark"][data-mark="${mark}"]`);
    }
    // The chart toggles and the table marks inside the weight dialog.
    await tab('today');
    await click('[data-action="fitness-details"]');
    // Wait until the dialog has finished opening: while it moves, the pointer can miss the control (slow CI machines).
    await page.waitFor(`document.querySelector('#fitness-details').open && document.getAnimations().every((animation) => animation.playState !== 'running')`);
    for (const selector of ['.overlay-toggle', '.overlay-toggle[aria-pressed="true"]', '.wd-add > summary', '.wd-month > summary', '.wd-stats > summary']) {
      if (await page.eval(`return Boolean(document.querySelector(${JSON.stringify(selector)}));`)) await check(selector);
    }
    await page.eval(`document.querySelector('#fitness-details').close();`);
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
    await tab('today');
    await page.waitFor(`document.querySelector('#fitness-today .weight-form')`);
    // Today's entries are on their own part; the last seven days are shown read-only in the next one.
    const todayPart = await page.eval(`const today = document.querySelector('#fitness-today');
      return { weight: Boolean(today.querySelector('.weight-form [name="weight"]')), marks: today.querySelectorAll('[data-action="fitness-mark"]').length };`);
    await tab('today');
    const weekPart = await page.eval(`return { rows: document.querySelectorAll('.last-days-table tbody tr').length, buttons: document.querySelectorAll('.last-days-table button').length };`);
    assert.deepEqual({ ...todayPart, ...weekPart }, { weight: true, marks: 3, rows: 7, buttons: 0 });
    // Today's marks are toggled in the main view; goals that follow the weight can be edited there.
    await tab('today');
    await click('[data-action="fitness-mark"][data-mark="alcohol"]');
    await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.days?.[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })]?.alcohol === true`);
    await tab('goals');
    assert.ok(await page.eval(`return document.querySelectorAll('.weight-list.goals [data-action="edit"]').length > 0 && document.querySelectorAll('.weight-list.goals [data-action="menu"]').length > 0;`), 'goals following the weight have edit and menu buttons');
    await tab('today');
    await click('[data-action="fitness-details"]');
    await page.waitFor(`document.querySelector('#fitness-details').open && document.querySelectorAll('.chart-card .chart, .chart-card .chart-empty').length === 5`);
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
    await page.eval(`document.querySelector('#fitness-details').close();`);
  });

  test('the weekly review, the amount chart, templates and the search work together', async () => {
    await addTask('UI-Test erledigt', true);
    // A goal whose value changed during the week shows up in the review.
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
      w.content.goals.push({ id: 'review-goal', title: 'Review-Ziel', date: '', direction: 'increase', target: 10, progress: 5, startValue: 0, step: 1, unit: 'x', milestones: [], categoryIds: [], log: { [day(-9)]: 2, [day(0)]: 5 } });
      w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('[data-action="today-mode"][data-mode="week"]')`);
    await click('[data-action="today-mode"][data-mode="week"]');
    await page.waitFor(`document.querySelector('.week-review')?.textContent.includes('UI-Test erledigt')`);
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
    // On the routines page "+ New" adds a routine straight away.
    await click('.toolbar [data-action="new"][data-kind="routine"]');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#template-picker')`);
    await page.eval(`const picker = document.querySelector('#template-picker'); picker.value = picker.options[1].value; picker.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`document.querySelector('#editor form').elements.title.value === 'Schritte' && document.querySelector('#editor form').elements.trackQuantity.checked`);
    await page.eval(`document.querySelector('#editor').close();`);
    // Search across everything.
    await click('#search-button');
    await page.waitFor(`document.querySelector('#search-dialog').open`);
    await page.eval(`const input = document.querySelector('#global-search'); input.value = 'ui-test'; input.dispatchEvent(new Event('input', { bubbles: true }));`);
    await page.waitFor(`[...document.querySelectorAll('.search-hit')].some((hit) => hit.textContent.includes('UI-Test erledigt'))`);
    await page.eval(`document.querySelector('#search-dialog').close();`);
  });

  test('a trip that starts soon is announced on Today, and safety copies are kept', async () => {
    await page.eval(`location.hash = '#trips';`);
    await page.waitFor(`document.querySelector('[data-trip-input="journey-date"][data-journey="outbound"]')`);
    await page.eval(`const field = document.querySelector('[data-trip-input="journey-date"][data-journey="outbound"]');
      field.value = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10); field.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`document.querySelector('#trip-countdown')?.textContent.startsWith('In ')`);
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('.trip-reminder')?.textContent.includes('Lissabon')`);
    assert.match(await text('.trip-reminder'), /1 of 2 items still open/);
    // The copy of the day appears in the browser database a few seconds after a change.
    await addEntry('task');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'Kopie-Test'; form.requestSubmit();`);
    await page.waitFor(`(await new Promise((resolve) => { const open = indexedDB.open('daymile-auto-backups', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('days', { keyPath: 'date' });
      open.onsuccess = () => { const request = open.result.transaction('days').objectStore('days').getAll(); request.onsuccess = () => resolve(request.result.some((copy) => copy.json.includes('Kopie-Test'))); request.onerror = () => resolve(false); };
      open.onerror = () => resolve(false); }))`, 15000);
  });

  test('tasks, routines and goals share one area; five areas fill the bottom bar', async () => {
    await page.eval(`location.hash = '#today';`);
    await page.metrics(390, 844);
    try {
      const areas = await page.eval(`return [...document.querySelectorAll('#navigation > a')].map((link) => link.getAttribute('href'));`);
      // The Plan entry leads to the list used last (remembered across reloads).
      assert.deepEqual([areas[0], areas[2], areas[3], areas[4]], ['#today', '#shopping', '#fitness', '#trips']);
      assert.match(areas[1], /^#(tasks|routines|goals)$/);
      assert.equal(await page.eval(`return document.querySelector('.nav-more');`), null, 'five areas need no More menu');
      // The switch opens the other lists; the Plan entry then leads to the list used last.
      await page.eval(`location.hash = '#tasks';`);
      await page.waitFor(`document.querySelector('.plan-switch [data-page="goals"]')`);
      await click('.plan-switch [data-page="goals"]');
      await page.waitFor(`location.hash === '#goals' && document.querySelector('.plan-switch [data-page="goals"][aria-pressed="true"]')`);
      await page.eval(`location.hash = '#fitness';`);
    await tab('today');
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

  test('steps: typed in Fitness, followed by a routine, shown and changed on Today', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-workspace');`);
    try {
      await page.eval(`location.hash = '#fitness';`);
    await tab('today');
      await page.waitFor(`document.querySelector('#fitness-today .steps-form [name="steps"]')`);
      // A wrong value is refused with a reason, a good one saves by itself.
      await page.eval(`const input = document.querySelector('.steps-form [name="steps"]'); input.value = '12abc'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`document.querySelector('.steps-form [name="steps"]').getAttribute('aria-invalid') === 'true' && document.querySelector('.steps-form .save-note').dataset.saved === 'error'`);
      await page.eval(`const input = document.querySelector('.steps-form [name="steps"]'); input.value = '6400'; input.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps?.[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })] === 6400`);
      // The number on Fitness counts what is still missing today: now only the weight (unless it is in already).
      const fitnessCount = `document.querySelector('#navigation a[href="#fitness"] .nav-count')?.textContent ?? ''`;
      const weightIn = await page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.weights?.[new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })] !== undefined;`);
      await page.waitFor(`(${fitnessCount}) === '${weightIn ? '' : '1'}'`);
      // Settings › Fitness: the weight is not required, so nothing is missing.
      await click('#settings-button');
      await click('[data-section="fitness"]');
      await page.eval(`const box = document.querySelector('#pref-fitnessNeedWeight'); box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#settings').close();`);
      await page.waitFor(`(${fitnessCount}) === ''`);
      // The daily target is a routine that follows the steps.
      await tab('goals');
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
      assert.equal(await page.eval(`return document.querySelector('#fitness-today') === null && document.querySelector('#fitness-link') === null;`), true, 'no entry fields and no link card');
      assert.equal(await page.eval(`return [...document.querySelectorAll('#view-content .row')].some((row) => /10[.,]000 (steps|Schritte)/i.test(row.textContent));`), false, 'the steps routine is not a row of the lists');
      // The routine and goals that follow the steps or the weight are not listed under Plan either.
      await page.eval(`location.hash = '#routines';`);
      await page.waitFor(`document.querySelector('.plan-switch')`);
      assert.equal(await page.eval(`return [...document.querySelectorAll('#view-content .row')].some((row) => /10[.,]000 (steps|Schritte)/i.test(row.textContent));`), false);
    } finally {
      await page.eval(`const preferences = JSON.parse(localStorage.getItem('daymile-preferences') ?? '{}'); delete preferences.fitnessNeedWeight;
        localStorage.setItem('daymile-preferences', JSON.stringify(preferences));
        localStorage.setItem('daymile-workspace', ${JSON.stringify(original)}); location.hash = '#today';`);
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
    await tab('today');
      await page.waitFor(`document.querySelector('[data-action="fitness-details"]')`);
      // The last days show the steps column, and the details open with figures and the same five charts as the weight.
      assert.ok(await page.eval(`return document.querySelectorAll('.last-days-table tbody tr td:nth-child(4)').length === 7 && document.querySelector('.last-days .stat-chips').textContent.includes('Ø');`));
      await tab('today');
      await click('[data-action="fitness-details"]');
      // One view for both, switched at the top.
      await click('#fitness-details [data-wd-view="steps"]');
      await page.waitFor(`document.querySelector('#fitness-details').open && document.querySelectorAll('#fitness-details .chart-card .chart, #fitness-details .chart-card .chart-empty').length === 5`);
      assert.ok(await page.eval(`return document.querySelectorAll('#fitness-details .stat-cell').length >= 5 && document.querySelectorAll('#fitness-details .wd-month').length >= 1;`));
      // A day is added later, corrected and deleted (with a confirmation).
      const long = await page.eval(`return new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);`);
      await page.eval(`document.querySelector('#fitness-details .wd-add').open = true; const form = document.querySelector('#fitness-details [data-wd-form="add"]'); form.elements.date.value = '${long}'; form.elements.steps.value = '9100'; form.requestSubmit();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === 9100`);
      await page.eval(`document.querySelector('#fitness-details [data-wd-form="add"]').elements.steps.value = 'viel'; document.querySelector('#fitness-details [data-wd-form="add"]').requestSubmit();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === 9100`);
      await page.eval(`document.querySelectorAll('#fitness-details .wd-month').forEach((month) => { month.open = true; }); document.querySelector('#fitness-details [data-wd-edit="${long}"]').click();`);
      await page.waitFor(`document.querySelector('#fitness-details .wd-input')`);
      await page.eval(`const input = document.querySelector('#fitness-details .wd-input'); input.value = '9200'; input.form.requestSubmit();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-workspace')).content.fitness.steps['${long}'] === 9200`);
      await page.eval(`document.querySelectorAll('#fitness-details .wd-month').forEach((month) => { month.open = true; }); document.querySelector('#fitness-details [data-wd-delete="${long}"]').click();`);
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

  test('the shopping list: quick input, ticked entries keep their place, finish with undo', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-household');`);
    try {
      await emptyHousehold(page, '#shopping');
      await page.waitFor(`document.querySelector('#shopping-input')`);
      const add = (text) => page.eval(`const input = document.querySelector('#shopping-input'); input.value = ${JSON.stringify(text)}; input.form.requestSubmit();`);
      await add('2 Milch');
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 1`);
      await add('500 g Hack');
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 2`);
      await add('1 Milch');
      await page.waitFor(`[...document.querySelectorAll('.shopping-amount')].some((cell) => cell.textContent.includes('3'))`);
      assert.equal(await page.eval(`return document.querySelectorAll('.shopping-row').length;`), 2, 'the same article adds up');
      assert.equal(await page.eval(`return document.activeElement?.id;`), 'shopping-input', 'the field stays ready for the next entry');
      // All rows are the same height, with or without an amount.
      await add('Brot');
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 3`);
      const heights = await page.eval(`return [...document.querySelectorAll('.shopping-row')].map((row) => Math.round(row.getBoundingClientRect().height - parseFloat(getComputedStyle(row).borderTopWidth)));`);
      assert.equal(new Set(heights).size, 1, 'rows of equal height: ' + heights);
      // Ticked: it stays where it was for now, but counts as in the cart and can be finished.
      const order = () => page.eval(`return [...document.querySelectorAll('.shopping-list .entry-title')].map((title) => title.textContent);`);
      const before = await order();
      await page.eval(`document.querySelector('.shopping-list [data-action="shopping-check"]').click();`);
      await page.waitFor(`document.querySelector('.shopping-cart [data-action="shopping-finish"]')`);
      assert.deepEqual(await order(), before, 'the ticked entry did not jump');
      // A moment later it is in the cart, without a reload.
      await page.waitFor(`document.querySelector('.shopping-cart .shopping-row')`, 6000);
      await page.eval(`document.querySelector('[data-action="shopping-finish"]').click();`);
      await page.waitFor(`!document.querySelector('.shopping-cart') && document.querySelectorAll('.shopping-row').length === 2`);
      await page.eval(`document.querySelector('#toast .toast-action').click();`);
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 3 && document.querySelector('.shopping-cart')`);
    } finally {
      await page.eval(`const original = ${JSON.stringify(original)};
        if (original === null) localStorage.removeItem('daymile-household'); else localStorage.setItem('daymile-household', original);
        location.hash = '#today';`);
      await page.reload();
    }
  });

  test('the stock: an article below its minimum goes on the list, buying it fills the stock', async () => {
    const original = await page.eval(`return [localStorage.getItem('daymile-household'), localStorage.getItem('daymile-view')];`);
    try {
      await emptyHousehold(page, '#stock');
      await page.waitFor(`document.querySelector('[data-action="stock-new"]')`);
      assert.equal(await page.eval(`return document.querySelector('.stock-list .card-head [data-action="stock-new"]') !== null;`), true, '"+ New" sits in the head of the stock card');
      // "+ New" opens the article editor; it starts by level. Milk is counted in litres: four steps of 0.5 l make 2 l.
      const newArticle = (name, mode, unit) => page.eval(`document.querySelector('[data-action="stock-new"]').click();
        const form = document.querySelector('#household-article form');
        form.elements.name.value = '${name}';
        [...form.elements.stockMode].find((radio) => radio.value === '${mode}').click();
        ${unit ? `form.elements.unit.value = '${unit}';` : ''}
        form.requestSubmit();`);
      assert.equal(await page.eval(`document.querySelector('[data-action="stock-new"]').click();
        const value = document.querySelector('#household-article form').elements.stockMode.value;
        document.querySelector('#household-article').close(); return value;`), 'level');
      await newArticle('Milch', 'amount', 'l');
      await page.waitFor(`document.querySelector('.stock-row [data-action="stock-adjust"][data-direction="1"]')`);
      for (let step = 1; step <= 4; step++) {
        await page.eval(`document.querySelector('.stock-row [data-action="stock-adjust"][data-direction="1"]').click();`);
        await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.articles[0].stock === ${step * 500}`);
      }
      // Then "set targets": four steps of 0.5 l, so it should be 2 l.
      await page.waitFor(`document.querySelector('.stock-row .stock-value')?.textContent.includes('2')`);
      await page.eval(`document.querySelector('[data-action="stock-mode"][data-mode="should"]').click();`);
      await page.waitFor(`document.querySelector('[data-action="target-adjust"]')`);
      assert.equal(await page.eval(`return document.querySelectorAll('.stock-list input').length;`), 0, 'nothing to type: have and should have change in steps');
      for (let step = 1; step <= 4; step++) {
        await page.eval(`document.querySelector('[data-action="target-adjust"][data-direction="1"]').click();`);
        await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.articles[0].minStock === ${step * 500}`);
      }
      await page.eval(`document.querySelector('[data-action="stock-mode"][data-mode="have"]').click();`);
      // Salt is kept by level, the default of a new article.
      await newArticle('Salz', 'level');
      await page.waitFor(`document.querySelector('.stock-levels')`);
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 2`);
      const shopping = () => page.eval(`return JSON.parse(localStorage.getItem('daymile-household')).content.shopping.length;`);
      assert.equal(await shopping(), 0, 'nothing is low yet');
      const milkLess = () => page.eval(`[...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes('Milch')).querySelector('[data-direction="-1"]').click();`);
      // One step less: 1.5 of 2 l, more than half, shown below the name as "1,5/2 l" in yellow; not low yet.
      await milkLess();
      await page.waitFor(`document.querySelector('.stock-row .stock-state[data-state="mid"]')?.textContent.includes('/2')`);
      assert.equal(await page.eval(`return [...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes('Milch')).querySelector('.stock-value').textContent.includes('/');`), false, 'the − / + shows only what you have');
      assert.equal(await shopping(), 0, 'more than half is still enough');
      // One more: 1 of 2 l, half, so it goes on the shopping list by itself.
      await milkLess();
      await page.waitFor(`document.querySelector('.stock-row .stock-state[data-state="low"]')`);
      assert.equal(await shopping(), 1);
      await page.eval(`[...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes('Salz')).querySelector('[data-level="empty"]').click();`);
      await page.waitFor(`document.querySelector('[data-level="empty"][aria-pressed="true"]')`);
      assert.equal(await shopping(), 2);
      // The rows are coloured like on the shopping list: the milk (half) yellow, the salt (empty) red.
      assert.deepEqual(await page.eval(`return ['Milch', 'Salz'].map((name) => [...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes(name)).dataset.stock);`), ['low', 'empty']);
      assert.equal(await page.eval(`const [milk, salt] = ['Milch', 'Salz'].map((name) => getComputedStyle([...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes(name))).backgroundColor);
        return milk !== salt && ![milk, salt].includes('rgba(0, 0, 0, 0)');`), true, 'both rows have their own background');
      // A counted article shows what is there and what should be in its editor, and both can be typed there.
      await page.eval(`[...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes('Milch')).querySelector('[data-action="stock-edit"]').click();`);
      await page.waitFor(`document.querySelector('#household-article').open`);
      assert.deepEqual(await page.eval(`const form = document.querySelector('#household-article form'); return [form.elements.stock.value, form.elements.minStock.value];`), ['1', '2']);
      await page.eval(`const form = document.querySelector('#household-article form'); form.elements.minStock.value = '1,5'; form.requestSubmit();`);
      await page.waitFor(`!document.querySelector('#household-article').open && JSON.parse(localStorage.getItem('daymile-household')).content.articles.find(({ name }) => name === 'Milch').minStock === 1500`);
      await page.eval(`[...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes('Milch')).querySelector('[data-action="stock-edit"]').click();`);
      await page.waitFor(`document.querySelector('#household-article').open`);
      await page.eval(`const form = document.querySelector('#household-article form'); form.elements.minStock.value = '2'; form.requestSubmit();`);
      await page.waitFor(`!document.querySelector('#household-article').open && JSON.parse(localStorage.getItem('daymile-household')).content.articles.find(({ name }) => name === 'Milch').minStock === 2000`);
      // Both kinds of rows are the same height and their controls the same width.
      const layout = await page.eval(`const rows = [...document.querySelectorAll('.stock-list .stock-row')];
        const spread = (values) => Math.max(...values) - Math.min(...values) < 1.5;
        return { heights: spread(rows.map((row) => row.getBoundingClientRect().height - parseFloat(getComputedStyle(row).borderTopWidth))),
          widths: spread(rows.map((row) => row.querySelector('.stock-control').getBoundingClientRect().width)) };`);
      assert.deepEqual(layout, { heights: true, widths: true });
      // Every location folds, and stays folded after a reload.
      const group = `document.querySelector('.stock-list .stock-group[data-fold=""]')`;
      assert.equal(await page.eval(`return ${group}.open;`), true, 'open at first');
      await page.eval(`${group}.querySelector('summary').click();`);
      await page.waitFor(`!${group}.open && JSON.parse(localStorage.getItem('daymile-view')).stockFolds?.[''] === false`);
      await page.reload();
      await page.waitFor(`document.querySelector('.stock-list .stock-group')`);
      assert.equal(await page.eval(`return ${group}.open;`), false, 'still folded after a reload');
      await page.eval(`${group}.querySelector('summary').click();`);
      await page.waitFor(`${group}.open`);
      // The filters: by state, and back to everything (they are kept across visits).
      const filter = (name, value) => page.eval(`const select = document.querySelector('[data-stock-filter="${name}"]'); select.value = '${value}'; select.dispatchEvent(new Event('change', { bubbles: true }));`);
      await filter('state', 'empty');
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 1 && document.querySelector('.stock-list .stock-row').textContent.includes('Salz')`);
      await filter('state', 'listed');
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 2`);
      await page.eval(`const input = document.querySelector('#stock-search'); input.value = 'mil'; input.dispatchEvent(new Event('input', { bubbles: true }));`);
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 1 && document.activeElement?.id !== 'body'`);
      await page.eval(`const input = document.querySelector('#stock-search'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));`);
      await filter('state', '');
      // Bought: the milk is back up, the salt is in stock again.
      await page.eval(`location.hash = '#shopping';`);
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 2`);
      // On the list: the milk shows how low it is, the salt that it is empty; both coloured.
      assert.deepEqual(await page.eval(`return [...document.querySelectorAll('.shopping-row')].map((row) => row.dataset.stock + ':' + row.querySelector('.badge').textContent).sort();`),
        ['empty:Empty', 'low:1/2 l']);
      await page.eval(`for (const button of document.querySelectorAll('[data-action="shopping-check"]')) button.click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.shopping.every((entry) => entry.checkedAt)`);
      await page.eval(`document.querySelector('[data-action="shopping-finish"]').click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.shopping.length === 0`);
      const articles = await page.eval(`return JSON.parse(localStorage.getItem('daymile-household')).content.articles.map(({ name, stock, level }) => name + ':' + (stock ?? level));`);
      assert.deepEqual(articles.sort(), ['Milch:2000', 'Salz:ok']);
      // "Haushalt" opens the household page used last.
      await page.eval(`location.hash = '#stock';`);
      await page.waitFor(`document.querySelector('[data-action="stock-new"]')`);
      await page.eval(`location.hash = '#today';`);
      await page.waitFor(`document.title.includes('Heute') || document.title.includes('Today')`);
      assert.ok(await page.eval(`return !!document.querySelector('nav a[href="#stock"]') && !document.querySelector('nav a[href="#shopping"]');`), 'the household link leads to the stock');
    } finally {
      await page.eval(`const [household, view] = ${JSON.stringify(original)};
        if (household === null) localStorage.removeItem('daymile-household'); else localStorage.setItem('daymile-household', household);
        if (view === null) localStorage.removeItem('daymile-view'); else localStorage.setItem('daymile-view', view);
        location.hash = '#today';`);
      await page.reload();
    }
  });

  test('the household in the navigation, in the search and in its menu', async () => {
    const original = await page.eval(`return [localStorage.getItem('daymile-household'), localStorage.getItem('daymile-workspace')];`);
    try {
      // A new household comes with the basic stock: kept by level, all in stock, nothing on the list.
      await page.eval(`localStorage.removeItem('daymile-household'); location.hash = '#stock';`);
      await page.reload();
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length > 40`);
      assert.equal(await page.eval(`return JSON.parse(localStorage.getItem('daymile-household')).content.shopping.length;`), 0);
      // Coffee runs low: one tap on "Low" puts it on the list; Today shows it.
      await page.eval(`const row = [...document.querySelectorAll('.stock-row')].find((item) => item.querySelector('.entry-title').textContent === 'Coffee');
        row.querySelector('[data-action="stock-level"][data-level="low"]').click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.shopping.length === 1`);
      // Unused basics go at once (with undo); coffee stays.
      await page.eval(`document.querySelector('[data-action="stock-mode"][data-mode="should"]').click();`);
      await page.waitFor(`document.querySelector('[data-action="stock-remove-unused"]')`);
      await page.eval(`document.querySelector('[data-action="stock-remove-unused"]').click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.articles.length === 1`);
      // No card on Today: the household link in the navigation counts what is to buy.
      await page.eval(`location.hash = '#today';`);
      await page.waitFor(`[...document.querySelectorAll('#navigation a')].find((link) => link.textContent.includes('Household'))?.querySelector('.nav-count')?.textContent === '1'`);
      assert.equal(await page.eval(`return document.querySelector('.household-reminder');`), null);
      // The search finds an article by its storage location and opens its editor.
      await page.eval(`document.querySelector('#search-button').click(); const input = document.querySelector('#global-search'); input.value = 'cupboard'; input.dispatchEvent(new Event('input'));`);
      await page.waitFor(`document.querySelector('#search-results .search-hit')`);
      assert.match(await page.eval(`return document.querySelector('#search-results').textContent;`), /Coffee/);
      await page.eval(`document.querySelector('#search-results .search-hit').click();`);
      await page.waitFor(`document.querySelector('#household-article').open && location.hash === '#stock'`);
      await page.eval(`document.querySelector('#household-article').close();`);
      // A second household from the household button: it opens, has its own stock, and can be deleted again.
      await page.eval(`document.querySelector('[data-action="household-menu"]').click();
        const form = document.querySelector('[data-household-new-form]'); form.elements.name.value = 'My room'; form.requestSubmit();`);
      await page.waitFor(`document.querySelector('.household-picker')?.textContent.includes('My room') && document.querySelectorAll('.stock-list .stock-row').length > 40`);
      // The household menu: the households, a category moved up, a private storage location.
      await page.eval(`document.querySelector('[data-action="household-menu"]').click();`);
      await page.waitFor(`document.querySelector('[data-household-delete]')`);
      await page.eval(`const group = document.querySelector('[data-group="household/categories"]'); group.open = true;
        group.querySelectorAll('[data-group-move="-1"]')[1].click();`);
      await page.waitFor(`document.querySelector('[data-group="household/categories"] .category-name')?.textContent === 'Bread & bakery'`);
      await page.eval(`document.querySelector('[data-group="household/locations"] [data-group-private="true"]').click();`);
      await page.waitFor(`document.querySelector('[data-group="household/locations"] [data-group-private="false"]')`);
      assert.equal(await page.eval(`return document.querySelector('[data-group="household/categories"]').open;`), true, 'open groups stay open');
      const key = await page.eval(`return [...document.querySelectorAll('[data-household-delete]')].at(-1).dataset.householdDelete;`);
      await page.eval(`[...document.querySelectorAll('[data-household-delete]')].at(-1).click();`);
      await page.waitFor(`document.querySelector('#confirmation').open`);
      await page.eval(`document.querySelector('#confirm-action').click();`);
      await page.waitFor(`document.querySelectorAll('[data-household-delete]').length === 1`);
      assert.equal(await page.eval(`return localStorage.getItem(${JSON.stringify(key)});`), null);
      await page.eval(`document.querySelector('#household-menu').close(); location.hash = '#stock';`);
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 1`);
    } finally {
      await page.eval(`document.querySelector('#household-menu').open && document.querySelector('#household-menu').close();
        const [household, workspace] = ${JSON.stringify(original)};
        if (household === null) localStorage.removeItem('daymile-household'); else localStorage.setItem('daymile-household', household);
        if (workspace !== null) localStorage.setItem('daymile-workspace', workspace);
        localStorage.removeItem('daymile-households');
        for (const key of Object.keys(localStorage)) if (key.startsWith('daymile-household-')) localStorage.removeItem(key);
        location.hash = '#today';`);
      await page.reload();
    }
  });
});
