/** Tasks, routines and goals, clicked through in a real browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addEntry, addTask, click, describeApp, page, tab, titles, workspace } from '../helpers/app.mjs';

describeApp('Planning in the browser', () => {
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

  test('a new task gets its day with one tap; the calendar opens only on request', async () => {
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('.today-hero')`);
    await addEntry('task');
    await page.waitFor(`document.querySelector('#editor').open && document.querySelector('#editor .date-quick')`);
    assert.equal(await page.eval(`return document.querySelector('#editor .date-body').hidden;`), true);
    await click('#editor [data-quick-date="tomorrow"]');
    const [chosen, days] = await page.eval(`return [document.querySelector('#editor [name="date"]').value,
      (new Date(document.querySelector('#editor [name="date"]').value) - new Date(document.querySelector('#editor [data-day].is-today').dataset.day)) / 86400000];`);
    assert.ok(chosen);
    assert.equal(days, 1);
    await click('#editor [data-quick-date="none"]');
    assert.equal(await page.eval(`return document.querySelector('#editor [name="date"]').value;`), '');
    await click('#editor [data-date-calendar]');
    assert.equal(await page.eval(`return document.querySelector('#editor .date-body').hidden;`), false);
    await page.eval(`document.querySelector('#editor').close();`);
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

  test('the weekly review, the amount chart, templates and the search work together', async () => {
    await addTask('UI-Test erledigt', true);
    // A goal whose value changed during the week shows up in the review.
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
      w.content.goals.push({ id: 'review-goal', title: 'Review-Ziel', date: '', direction: 'increase', target: 10, progress: 5, startValue: 0, step: 1, unit: 'x', milestones: [], categoryIds: [], log: { [day(-9)]: 2, [day(0)]: 5 } });
      w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('[data-action="today-mode"][data-mode="week"]')`);
    const titles = (scope) => page.eval(`return [...document.querySelectorAll('${scope} .entry-title')].map((title) => title.textContent).join('|');`);
    await click('[data-action="today-mode"][data-mode="day"]');
    await page.waitFor(`document.querySelector('.today-section[data-tone="now"]')`);
    const dayOrder = await titles('.today-section[data-tone="now"]');
    await click('[data-action="today-mode"][data-mode="week"]');
    await page.waitFor(`document.querySelector('.week-day.is-today')`);
    assert.ok((await titles('.week-day.is-today')).includes(dayOrder), 'today in the week holds the same entries in the same order as the day');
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

  test('tasks, routines and goals share one area; with six areas the last two are under More', async () => {
    await page.eval(`location.hash = '#today';`);
    await page.metrics(390, 844);
    try {
      const areas = await page.eval(`return [...document.querySelectorAll('#navigation > a')].map((link) => link.getAttribute('href'));`);
      // The Plan entry leads to the list used last (remembered across reloads).
      assert.deepEqual([areas[0], areas[2], areas[3], areas[4], areas[5]], ['#today', '#shopping', '#notes', '#fitness', '#trips']);
      assert.match(areas[1], /^#(tasks|routines|goals)$/);
      const shown = await page.eval(`return [...document.querySelectorAll('#navigation > *')].filter((element) => element.offsetWidth).length;`);
      assert.equal(shown, 5, 'four areas and More fill the bar');
      assert.deepEqual(await page.eval(`return [...document.querySelectorAll('#more-menu .more-links a')].map((link) => link.getAttribute('href'));`), ['#fitness', '#trips']);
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
  test('a routine gets a window of the day in the editor, and an event repeats every second week until a last day', async () => {
    await addEntry('routine');
    await page.waitFor(`document.querySelector('#editor').open`);
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'UI-Test Vitamin D3 + K2';
      form.elements.startTime.value = '00:01'; form.elements.dueTime.value = '23:59'; form.requestSubmit();`);
    await page.waitFor(`!document.querySelector('#editor').open`);
    const routine = (await workspace()).routines.find(({ title }) => title === 'UI-Test Vitamin D3 + K2');
    assert.deepEqual([routine.startTime, routine.dueTime], ['00:01', '23:59']);
    await page.waitFor(`[...document.querySelectorAll('#view-content .row')].some((row) => /UI-Test Vitamin/.test(row.textContent) && /00:01–23:59/.test(row.textContent))`);
    await addEntry('event');
    await page.waitFor(`document.querySelector('#editor').open`);
    const hidden = await page.eval(`return document.querySelector('#event-repeat').hidden;`);
    assert.equal(hidden, true, 'the interval is only shown for a repeating event');
    await page.eval(`const form = document.querySelector('#editor form'); form.elements.title.value = 'UI-Test Müll';
      form.elements.recurrence.value = 'weekly'; form.elements.recurrence.dispatchEvent(new Event('change', { bubbles: true }));
      form.elements.every.value = '2'; form.elements.until.value = '2999-01-01'; form.requestSubmit();`);
    await page.waitFor(`!document.querySelector('#editor').open`);
    const event = (await workspace()).events.find(({ title }) => title === 'UI-Test Müll');
    assert.deepEqual([event.recurrence, event.every, event.until], ['weekly', 2, '2999-01-01']);
  });
});
