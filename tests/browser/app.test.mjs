/** What belongs to the whole app: settings, language, pointer and offline use, clicked through in a real browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { click, describeApp, page, tab, text } from '../helpers/app.mjs';

describeApp('The app in the browser', () => {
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

  test('a view that is opened comes in and its switch slides over, unless motion is reduced', async () => {
    const moving = () => page.eval(`document.querySelector('[data-action="today-mode"][data-mode="tomorrow"]').click();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const names = document.getAnimations().map((animation) => animation.animationName);
      document.querySelector('[data-action="today-mode"][data-mode="day"]').click();
      return ['enter', 'glide'].filter((name) => names.includes(name));`);
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('[data-action="today-mode"]')`);
    assert.deepEqual(await moving(), [], 'nothing moves with reduced motion');
    await page.motion(true);
    assert.deepEqual(await moving(), ['enter', 'glide']);
    await page.motion(false);
  });

  test('choices and switches show their words in full on a small phone', async () => {
    await page.metrics(360, 780);
    await page.eval(`location.hash = '#tasks';`);
    await page.waitFor(`document.querySelector('.sort-mode')`);
    await page.eval(`document.querySelector('[data-filters]').click();`);
    const cut = await page.eval(`const canvas = document.createElement('canvas').getContext('2d');
      return [...document.querySelectorAll('.toolbar select')].filter((select) => { const style = getComputedStyle(select);
        canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        return canvas.measureText(select.selectedOptions[0].textContent).width > select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 2;
      }).map((select) => select.selectedOptions[0].textContent);`);
    assert.deepEqual(cut, []);
    await page.eval(`location.hash = '#stock';`);
    // A new household is empty: with the basic stock the switch of what to show appears.
    await page.waitFor(`document.querySelector('.stock-show button, .stock-start button')`);
    await page.eval(`document.querySelector('.stock-start button')?.click();`);
    await page.waitFor(`document.querySelector('.stock-show button')`);
    const heights = await page.eval(`return [...document.querySelectorAll('.stock-show button')].map((button) => Math.round(button.getBoundingClientRect().height));`);
    assert.ok(heights.every((height) => height < 40), 'a switch label broke onto two lines: ' + heights);
    await page.metrics(1280, 900);
  });

  test('a message lies in front of open windows and its button can be used there', async () => {
    // True when the toast (and its button) is what a tap at its place would hit.
    const reachable = () => page.eval(`const target = document.querySelector('#toast .toast-action'); const box = target.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === target;`);
    await page.eval(`location.hash = '#tasks';`);
    await page.waitFor(`document.querySelector('[data-action="menu"]')`);
    await click('[data-action="menu"]');
    await page.waitFor(`document.querySelector('#actions').open`);
    await click('[data-quick="delete"]');
    await page.waitFor(`!document.querySelector('#actions').open && document.querySelector('#toast .toast-action')`);
    // A window opened after the message must not cover it.
    await click('#settings-button');
    await page.waitFor(`document.querySelector('#settings').contains(document.querySelector('#toast'))`);
    assert.equal(await reachable(), true, 'hidden behind the window');
    await click('#toast .toast-action');
    await page.waitFor(`/Wiederhergestellt|Restored/.test(document.querySelector('#toast').textContent)`);
    await page.eval(`document.querySelector('#settings').close();`);
    // Closing the window keeps the message on the page.
    await page.waitFor(`document.querySelector('#toast').parentElement === document.body && document.querySelector('#toast').getBoundingClientRect().height > 0`);
  });

  test('a window closes by a click beside it, not when marking text ends there', async () => {
    await click('#settings-button');
    const press = (from, to) => page.eval(`const dialog = document.querySelector('#settings'); const inside = dialog.querySelector('h2'); const at = { dialog, inside };
      at.${from}.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); at.${to}.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      dialog.click(); return dialog.open;`);
    assert.equal(await press('inside', 'dialog'), true);
    assert.equal(await press('dialog', 'inside'), true);
    assert.equal(await press('dialog', 'dialog'), false);
  });

  test('restoring a backup asks first and says in the window why a file does not work', async () => {
    await click('#settings-button');
    await click('[data-section="data"]');
    await page.eval(`const files = new DataTransfer(); files.items.add(new File(['{'], 'kaputt.json', { type: 'application/json' }));
      const input = document.querySelector('#restore-file'); input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`document.querySelector('#confirmation').open && document.querySelector('#confirm-text').textContent.includes('kaputt.json')`);
    await click('#confirm-action');
    await page.waitFor(`!document.querySelector('#confirm-error').hidden && document.querySelector('#confirm-error').textContent.length > 0`);
    await page.eval(`document.querySelector('#confirmation').close(); document.querySelector('#settings').close();`);
  });

  test('the text of a note shows its formatting while typing, lists grow the box and unfold on the card', async () => {
    await page.eval(`location.hash = '#notes';`);
    await click('[data-action="note-new"]');
    const height = () => page.eval(`return document.querySelector('#note-editor-text').offsetHeight;`);
    const before = await height();
    // Typed like a person does it: words, then the buttons for a list, bold and a heading.
    await page.eval(`const box = document.querySelector('#note-editor-text'); box.focus(); document.getSelection().selectAllChildren(box);
      document.execCommand('insertText', false, 'Erster Punkt'); document.querySelector('[data-note-format="bullets"]').click();
      document.getSelection().selectAllChildren(box.querySelector('li:last-child')); document.getSelection().collapseToEnd();`);
    assert.equal(await page.eval(`return document.querySelectorAll('#note-editor-text ul li').length;`), 1);
    await page.waitFor(`document.querySelector('[data-note-format="bullets"]').getAttribute('aria-pressed') === 'true'`);
    await page.eval(`const box = document.querySelector('#note-editor-text'); for (let i = 1; i < 12; i++) { document.execCommand('insertParagraph'); document.execCommand('insertText', false, 'Punkt ' + i); }
      const lastText = box.querySelector('li:last-child'); document.getSelection().selectAllChildren(lastText);
      document.querySelector('[data-note-format="bold"]').click();`);
    assert.ok(await page.eval(`return Boolean(document.querySelector('#note-editor-text li:last-child b, #note-editor-text li:last-child strong'));`), 'the words are bold right in the box');
    assert.ok(await height() > before);
    await page.eval(`document.querySelector('#note-editor [name="title"]').value = 'Lange Liste';`);
    await click('#note-editor [type="submit"]');
    const card = `[...document.querySelectorAll('.note-card')].find((each) => each.textContent.includes('Lange Liste'))`;
    await page.waitFor(`!document.querySelector('#note-editor').open && ${card}?.classList.contains('is-clipped')`);
    assert.equal(await page.eval(`return ${card}.querySelectorAll('.note-text li').length;`), 12);
    assert.equal(await page.eval(`return ${card}.querySelectorAll('.note-text li strong').length;`), 1);
    assert.equal(await page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content.notes.find((note) => note.title === 'Lange Liste').text.split('\\n').at(-1);`), '• **Punkt 11**');
    await page.eval(`${card}.querySelector('.note-more').click();`);
    await page.waitFor(`${card}.classList.contains('is-open') && ${card}.querySelector('.note-body').scrollHeight <= ${card}.querySelector('.note-body').clientHeight + 1`);
  });

  test('notes can be archived, found in the archive and put back; the order can be chosen', async () => {
    const card = `[...document.querySelectorAll('.note-card')].find((each) => each.textContent.includes('Lange Liste'))`;
    await click(`[data-action="note-archive"][data-id="${await page.eval(`return ${card}.querySelector('.note-open').dataset.id;`)}"]`);
    await page.waitFor(`!${card}`);
    await page.eval(`const select = document.querySelector('#note-show'); select.value = 'archive'; select.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`${card} && !${card}.querySelector('.note-pin')`);
    await click('[data-action="note-archive"]');
    await page.waitFor(`document.querySelector('.list-toolbar + .card .empty')?.textContent.includes('Archiv')`);
    await page.eval(`const show = document.querySelector('#note-show'); show.value = 'all'; show.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`${card}`);
    await page.eval(`const sort = document.querySelector('#note-sort'); sort.value = 'title'; sort.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`document.querySelector('#note-sort').value === 'title'`);
    const titles = await page.eval(`return [...document.querySelectorAll('.note-card .note-open')].map((each) => each.textContent.trim());`);
    assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })));
    await page.eval(`const sort = document.querySelector('#note-sort'); sort.value = 'changed'; sort.dispatchEvent(new Event('change', { bubbles: true }));`);
  });

  test('a note can be copied, ticked points fold on the card and can be removed in the editor', async () => {
    await page.eval(`location.hash = '#notes';`);
    await click('[data-action="note-new"]');
    await page.eval(`const form = document.querySelector('#note-editor form'); form.elements.title.value = 'Packen';
      document.querySelector('[data-note-add-item]').click(); document.querySelector('[data-note-add-item]').click();
      const rows = document.querySelectorAll('.note-editor-item'); rows[0].querySelector('input[type="text"]').value = 'Pass'; rows[1].querySelector('input[type="text"]').value = 'Hut';`);
    assert.equal(await page.eval(`return document.querySelector('[data-note-clear-done]').hidden;`), true);
    await page.eval(`const box = document.querySelector('.note-editor-item input[type="checkbox"]'); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));`);
    assert.equal(await page.eval(`return document.querySelector('[data-note-clear-done]').hidden;`), false);
    // Removing the ticked point by hand hides the button again.
    assert.equal(await page.eval(`document.querySelector('[data-note-add-item]').click(); const row = document.querySelector('.note-editor-item:last-child');
      row.querySelector('input[type="checkbox"]').click(); const shown = !document.querySelector('[data-note-clear-done]').hidden;
      document.querySelector('.note-editor-item input:checked').checked = false; row.querySelector('input[type="checkbox"]').dispatchEvent(new Event('change', { bubbles: true }));
      row.querySelector('[data-note-remove-item]').click(); return shown && document.querySelector('[data-note-clear-done]').hidden;`), true);
    await page.eval(`const box = document.querySelector('.note-editor-item input[type="checkbox"]'); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));`);
    await click('#note-editor [type="submit"]');
    const card = `[...document.querySelectorAll('.note-card')].find((each) => each.textContent.includes('Packen'))`;
    await page.waitFor(`${card} && ${card}.querySelectorAll('.note-items li').length === 2 && ${card}.querySelector('.note-done-count')`);
    assert.equal(await page.eval(`return ${card}.querySelectorAll('.note-items .check').length;`), 1);
    await click(`${'[data-action="note-open"][data-id="'}${await page.eval(`return ${card}.querySelector('.note-open').dataset.id;`)}"]`);
    await click('[data-note-clear-done]');
    assert.equal(await page.eval(`return document.querySelectorAll('.note-editor-item').length;`), 1);
    await click('#note-editor [type="submit"]');
    await page.waitFor(`!document.querySelector('#note-editor').open`);
    await click(`[data-action="note-open"][data-id="${await page.eval(`return ${card}.querySelector('.note-open').dataset.id;`)}"]`);
    await click('#note-copy');
    await page.waitFor(`document.querySelector('#note-editor').open && document.querySelector('#note-editor [name="title"]').value.includes('Kopie')`);
    await page.eval(`document.querySelector('#note-editor').close();`);
    await page.waitFor(`[...document.querySelectorAll('.note-card')].filter((each) => each.textContent.includes('Packen')).length === 2`);
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.notes = w.content.notes.filter((note) => !note.title.startsWith('Packen')); w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
  });

  test('a note with a reminder shows on Today until it is done', async () => {
    await page.eval(`location.hash = '#notes';`);
    await click('[data-action="note-new"]');
    await page.eval(`const form = document.querySelector('#note-editor form'); form.elements.title.value = 'Anrufen';
      form.querySelector('input[name="color"][value="green"]').click();
      form.elements.remindOn.value = new Date(Date.now() - 86400000).toISOString().slice(0, 10);`);
    await click('#note-editor [type="submit"]');
    await page.waitFor(`document.querySelector('.note-card[data-color="green"] .note-remind.is-due')`);
    await page.eval(`location.hash = '#today';`);
    await page.waitFor(`document.querySelector('.note-reminders')?.textContent.includes('Anrufen')`);
    await click('[data-action="note-remind-done"]');
    await page.waitFor(`!document.querySelector('.note-reminders')`);
    await page.eval(`location.hash = '#notes';`);
    await page.waitFor(`!document.querySelector('.note-remind')`);
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.notes = w.content.notes.filter((note) => note.title !== 'Anrufen'); w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
  });

  test('a text written with the old marking opens formatted and Tab moves a list point in', async () => {
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.notes.push({ id: 'fmt-1', title: 'Formatiert', text: '# Plan\\n• A\\n• B\\nein **dicker** Satz', items: [], changedAt: '2026-12-01T10:00:00Z' }); w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
    await page.eval(`location.hash = '#notes';`);
    await click('[data-action="note-open"][data-id="fmt-1"]');
    assert.equal(await page.eval(`const box = document.querySelector('#note-editor-text'); return [box.querySelectorAll('h4').length, box.querySelectorAll('li').length, box.querySelectorAll('b, strong').length].join();`), '1,2,1');
    // The cursor in the second point: Tab makes it a list inside the first.
    assert.equal(await page.eval(`return document.querySelectorAll('.note-tool[aria-pressed="true"]').length;`), 0, 'no button looks pressed while the cursor is elsewhere');
    await page.eval(`document.querySelector('#note-editor-text').focus(); const li = document.querySelector('#note-editor-text li:last-child'); document.getSelection().collapse(li.firstChild, 1);
      document.querySelector('#note-editor-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));`);
    assert.equal(await page.eval(`return document.querySelectorAll('#note-editor-text ul ul li').length;`), 1);
    await click('#note-editor [type="submit"]');
    await page.waitFor(`!document.querySelector('#note-editor').open`);
    assert.equal(await page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content.notes.find((note) => note.id === 'fmt-1').text;`), '# Plan\n• A\n  • B\nein **dicker** Satz');
    await page.eval(`const w = JSON.parse(localStorage.getItem('daymile-workspace')); w.content.notes = w.content.notes.filter((note) => note.id !== 'fmt-1' && note.title !== 'Lange Liste'); w.revision++; localStorage.setItem('daymile-workspace', JSON.stringify(w));`);
    await page.reload();
  });

  test('a backup carries the notes and the settings, and restoring brings both back', async () => {
    const kept = await page.eval(`return localStorage.getItem('daymile-preferences');`);
    await page.eval(`window.__make = URL.createObjectURL; window.__click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = () => {};
      URL.createObjectURL = (blob) => { window.__backup = blob; return window.__make.call(URL, blob); };`);
    await click('#settings-button');
    await click('[data-section="data"]');
    await click('[data-export]');
    const backup = JSON.parse(await page.eval(`URL.createObjectURL = window.__make; HTMLAnchorElement.prototype.click = window.__click; return await window.__backup.text();`));
    assert.ok(Array.isArray(backup.notes));
    assert.equal(backup.preferences.language, JSON.parse(kept).language);
    await page.eval(`const files = new DataTransfer(); files.items.add(new File([${JSON.stringify(JSON.stringify({ ...backup, preferences: { ...backup.preferences, accent: 'rose' } }))}], 'b.json'));
      const input = document.querySelector('#restore-file'); input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));`);
    await click('#confirm-action');
    await page.waitFor(`document.documentElement.dataset.accent === 'rose' && !document.querySelector('#confirmation').open`);
    await page.eval(`document.querySelector('#settings').close(); localStorage.setItem('daymile-preferences', ${JSON.stringify(kept)});`);
    await page.reload();
  });

  test('the blocks of Today can be moved and switched off in the settings', async () => {
    const kept = await page.eval(`return localStorage.getItem('daymile-preferences');`);
    const stored = () => page.eval(`return JSON.parse(localStorage.getItem('daymile-preferences'));`);
    await click('#settings-button');
    await click('[data-section="today"]');
    await page.eval(`document.querySelector('[data-group="today/blocks"]').open = true;`);
    await click('[data-block="goals"][data-today-move="-1"]');
    const order = (await stored()).todayOrder;
    assert.ok(order.indexOf('goals') < order.indexOf('household'), 'goals moved past the block shown above them');
    await page.eval(`document.querySelector('[data-today-block="summary"]').click(); document.querySelector('#settings').close(); location.hash = '#today';`);
    await page.waitFor(`!document.querySelector('.today-hero') && document.querySelector('.today-new [data-action="new-choose"]')`);
    await page.eval(`localStorage.setItem('daymile-preferences', ${JSON.stringify(kept)});`);
    await page.reload();
  });

  test('a fresh device shows four areas; third and fourth place can be chosen in the settings', async () => {
    const kept = await page.eval(`return localStorage.getItem('daymile-preferences');`);
    const areas = () => page.eval(`return [...document.querySelectorAll('#navigation > a')].map((link) => link.querySelector('span').textContent);`);
    await page.eval(`localStorage.setItem('daymile-preferences', JSON.stringify({ language: 'de' }));`);
    await page.reload();
    assert.deepEqual(await areas(), ['Heute', 'Planen', 'Haushalt', 'Notizen']);
    await click('#settings-button');
    await click('[data-section="general"]');
    await page.eval(`document.querySelector('[data-group="general/navigation"]').open = true;
      const select = document.querySelector('#nav-place-0'); select.value = 'notes'; select.dispatchEvent(new Event('change', { bubbles: true }));`);
    assert.deepEqual(await areas(), ['Heute', 'Planen', 'Notizen', 'Haushalt']);
    await page.eval(`document.querySelector('#settings').close(); localStorage.setItem('daymile-preferences', ${JSON.stringify(kept)});`);
    await page.reload();
  });

  test('a note is written, ticked on its card, found, and not lost by closing the window', async () => {
    await page.eval(`location.hash = '#notes';`);
    await click('[data-action="note-new"]');
    const type = (name, value) => page.eval(`const field = document.querySelector('#note-editor [name="${name}"]'); field.value = ${JSON.stringify(value)};`);
    await type('title', 'Urlaub');
    await click('[data-note-add-item]');
    await page.eval(`document.querySelector('#note-editor-items input[type="text"]').value = 'Pass';`);
    // Closing by accident asks first.
    await click('#note-editor [data-close]');
    await page.waitFor(`document.querySelector('#confirmation').open`);
    assert.equal(await page.eval(`return document.querySelector('#note-editor').open;`), true);
    await page.eval(`document.querySelector('#confirmation').close();`);
    await click('#note-editor [type="submit"]');
    await page.waitFor(`!document.querySelector('#note-editor').open && document.querySelector('.note-card')`);
    await click('.note-card [data-action="note-check"]');
    await page.waitFor(`document.querySelector('.note-card [data-action="note-check"]').getAttribute('aria-pressed') === 'true'`);
    await page.eval(`const search = document.querySelector('#note-search'); search.value = 'xyz'; search.dispatchEvent(new Event('input', { bubbles: true }));`);
    await page.waitFor(`!document.querySelector('.note-card')`);
    await page.eval(`const search = document.querySelector('#note-search'); search.value = 'pass'; search.dispatchEvent(new Event('input', { bubbles: true }));`);
    await page.waitFor(`document.querySelector('.note-card')`);
    // Delete and take it back.
    await click('.note-card [data-action="note-open"]');
    await click('#note-delete');
    await page.waitFor(`!document.querySelector('.note-card') && document.querySelector('#toast .toast-action')`);
    await click('#toast .toast-action');
    await page.waitFor(`document.querySelector('.note-card')`);
  });

  test('switching the language translates the interface', async () => {
    await click('#settings-button');
    await click('[data-section="general"]');
    await page.eval(`const select = document.querySelector('#pref-language'); select.value = 'en'; select.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.eval(`document.querySelector('#settings').close(); location.hash = '#today';`);
    await page.waitFor(`document.querySelector('#page-title')?.textContent === 'Today'`);
  });

  test('every kind of control reacts to the mouse pointer, also when it is switched on', async () => {
    // All three marks of a day: alcohol is one of them only when switched on in the settings.
    await page.eval(`const preferences = JSON.parse(localStorage.getItem('daymile-preferences')); preferences.fitnessAlcohol = true;
      localStorage.setItem('daymile-preferences', JSON.stringify(preferences));`);
    await page.reload();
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
  test('a page comes in from the side its button lies on, in the order of the navigation', async () => {
    const side = (hash) => page.eval(`location.hash = '${hash}';
      await new Promise((resolve) => setTimeout(resolve, 150));
      return Math.sign(parseFloat(document.querySelector('#view-content').style.getPropertyValue('--enter-x')));`);
    try {
      await side('#today');
      // Navigation: Today, Plan, Household, Notes. Pages of one area follow the order of its switch.
      assert.equal(await side('#shopping'), 1, 'Household lies right of Today');
      assert.equal(await side('#stock'), 1, 'Stock lies right of the shopping list');
      assert.equal(await side('#shopping'), -1, 'and back from the left');
      assert.equal(await side('#notes'), 1, 'Notes lies right of Household');
      assert.equal(await side('#tasks'), -1, 'Plan lies left of Notes');
      assert.equal(await side('#events'), 1, 'Events lies right of Tasks');
      assert.equal(await side('#today'), -1, 'Today lies left of everything');
    } finally {
      await page.eval(`location.hash = '#today';`);
    }
  });

  test('on a phone the settings are a list that leads to one page each and back', async () => {
    await page.metrics(360, 780);
    await page.eval(`location.hash = '#today';`);
    await click('#settings-button');
    const shown = () => page.eval(`return ['.settings-nav', '.settings-panels', '.settings-back'].map((part) => document.querySelector(part).offsetParent !== null);`);
    assert.deepEqual(await shown(), [true, false, false]);
    await click('.settings-nav [data-section="notes"]');
    assert.deepEqual(await shown(), [false, true, true]);
    await click('.settings-back');
    assert.deepEqual(await shown(), [true, false, false]);
    await page.eval(`document.querySelector('#settings').close();`);
    await page.metrics(1280, 800);
  });

  test('search shows five hits of an area and the rest on request', async () => {
    await click('#search-button');
    const count = () => page.eval(`return document.querySelectorAll('#search-results .search-group:first-child .search-hit').length;`);
    await page.eval(`const input = document.querySelector('#global-search'); input.value = 'e'; input.dispatchEvent(new Event('input'));`);
    assert.equal(await count(), 5);
    await click('[data-search-all]');
    assert.ok(await count() > 5);
    await page.eval(`document.querySelector('#search-dialog').close();`);
  });
});
