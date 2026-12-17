/** Fitness, clicked through in a real browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { click, describeApp, page, tab, workspace } from '../helpers/app.mjs';

describeApp('Fitness in the browser', () => {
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

  test('body weight in detail: figures, charts, tables, corrections and a confirmed delete', async () => {
    // Weeks of entries to look at.
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); const weights = {};
      for (let day = 0; day < 70; day++) weights[new Date(Date.now() - (69 - day) * 86400000).toISOString().slice(0, 10)] = Math.round((84 - day * 0.05 + Math.sin(day) * 0.3) * 100) / 100;
      w.content.fitness.weights = weights; w.content.fitness.days = {}; w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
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

  test('tapping Trained counts up to three trainings and then starts over', async () => {
    const chip = '[data-action="fitness-mark"][data-mark="trained"]';
    await page.eval(`location.hash = '#fitness';`);
    await page.waitFor(`document.querySelector('${chip}')`);
    const shown = () => page.eval(`const button = document.querySelector('${chip}'); return (button.getAttribute('aria-pressed') === 'true') + ' ' + (button.querySelector('.mark-count')?.textContent ?? '');`);
    // Start from a day without marks, whatever the tests before left.
    await page.eval(`const workspace = JSON.parse(localStorage.getItem('daymile-workspace')); workspace.content.fitness.days = {}; delete workspace.content.fitness.sessions; workspace.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(workspace));`);
    await page.reload();
    await page.waitFor(`document.querySelector('${chip}')`);
    const before = await shown();
    assert.equal(before, 'false ', 'not trained yet');
    for (const expected of ['true ', 'true ×2', 'true ×3', 'false ']) {
      await click(chip);
      await page.waitFor(`((document.querySelector('${chip}').getAttribute('aria-pressed') === 'true') + ' ' + (document.querySelector('${chip} .mark-count')?.textContent ?? '')) === '${expected}'`);
    }
  });
}, { language: 'en' });
