/** Shopping list and stock, clicked through in a real browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeApp, emptyHousehold, page, text } from '../helpers/app.mjs';

describeApp('Household in the browser', () => {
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
      await page.waitFor(`document.querySelector('.shopping-finish [data-action="shopping-finish"]')`);
      assert.deepEqual(await order(), before, 'the ticked entry did not jump');
      // A moment later it is in the cart, without a reload.
      await page.waitFor(`document.querySelector('.shopping-cart .shopping-row')`, 6000);
      await page.eval(`document.querySelector('[data-action="shopping-finish"]').click();`);
      await page.waitFor(`!document.querySelector('.shopping-cart') && document.querySelectorAll('.shopping-row').length === 2`);
      await page.eval(`document.querySelector('#toast .toast-action').click();`);
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 3 && document.querySelector('.shopping-cart')`);
      // In the shop: the whole line ticks, and ticks off again; the cart is folded and the finish button stays in reach.
      const tap = () => page.eval(`[...document.querySelectorAll('.shopping-row .row-main')].find((button) => button.textContent.includes('Hack')).click();`);
      const inCart = () => page.eval(`return JSON.parse(localStorage.getItem('daymile-household')).content.shopping.filter((entry) => entry.checkedAt).length;`);
      const ticked = await inCart();
      await tap();
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.shopping.filter((entry) => entry.checkedAt).length !== ${ticked}`);
      await tap();
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.shopping.filter((entry) => entry.checkedAt).length === ${ticked}`);
      assert.equal(await page.eval(`return document.querySelector('.shopping-cart').open;`), false);
      assert.equal(await page.eval(`return getComputedStyle(document.querySelector('.shopping-finish')).position;`), 'sticky');
      // The amount opens the entry; − and + change it step by step.
      await page.eval(`[...document.querySelectorAll('.shopping-row')].find((row) => row.textContent.includes('Hack')).querySelector('[data-action="shopping-menu"]').click();`);
      await page.waitFor(`document.querySelector('#household-item').open`);
      await page.eval(`document.querySelector('#household-item [data-item-step="1"]').click(); document.querySelector('#household-item-form').requestSubmit();`);
      await page.waitFor(`!document.querySelector('#household-item').open && [...document.querySelectorAll('.shopping-amount')].some((cell) => cell.textContent.includes('600'))`);
      // Bought things are suggested again: with an empty field the often bought ones, while typing the matching ones.
      await page.eval(`document.querySelector('[data-action="shopping-finish"]').click();`);
      await page.waitFor(`!document.querySelector('.shopping-cart')`);
      const chips = () => page.eval(`return [...document.querySelectorAll('#shopping-suggest .suggest-chip')].map((chip) => chip.textContent.trim());`);
      const type = (value) => page.eval(`const input = document.querySelector('#shopping-input'); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input', { bubbles: true }));`);
      await type('');
      const often = await chips();
      assert.equal(often.length, 1, 'the bought one: ' + often);
      const bought = often[0];
      await type('3 ' + bought.slice(0, 2));
      assert.deepEqual(await chips(), [bought]);
      await page.eval(`document.querySelector('#shopping-suggest .suggest-chip').click();`);
      await page.waitFor(`[...document.querySelectorAll('.shopping-row')].some((row) => row.querySelector('.entry-title').textContent === ${JSON.stringify(bought)} && row.textContent.includes('3'))`);
      assert.equal(await page.eval(`return document.querySelector('#shopping-input').value;`), '');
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
        if (form.elements.counted.checked !== ${mode === 'amount'}) form.elements.counted.click();
        ${unit ? `form.elements.unit.value = '${unit}';` : ''}
        form.requestSubmit();`);
      assert.equal(await page.eval(`document.querySelector('[data-action="stock-new"]').click();
        const counted = document.querySelector('#household-article form').elements.counted.checked;
        document.querySelector('#household-article').close(); return counted;`), false, 'by level at first');
      assert.equal(await page.eval(`return document.querySelector('.stock-toolbar') === null && Boolean(document.querySelector('.stock-start [data-action="stock-add-basics"]'));`), true, 'an empty stock offers the basics, without filters');
      await newArticle('Milch', 'amount', 'l');
      await page.waitFor(`document.querySelector('.stock-row [data-action="stock-adjust"][data-direction="1"]')`);
      for (let step = 1; step <= 4; step++) {
        await page.eval(`document.querySelector('.stock-row [data-action="stock-adjust"][data-direction="1"]').click();`);
        await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.articles[0].stock === ${step * 500}`);
      }
      // What it should be is typed in the editor.
      const setTarget = async (value) => {
        await page.eval(`[...document.querySelectorAll('.stock-list .stock-row')].find((row) => row.textContent.includes('Milch')).querySelector('[data-action="stock-edit"]').click();`);
        await page.waitFor(`document.querySelector('#household-article').open`);
        await page.eval(`const form = document.querySelector('#household-article form'); form.elements.minStock.value = '${value}'; form.requestSubmit();`);
        await page.waitFor(`!document.querySelector('#household-article').open`);
      };
      await page.waitFor(`document.querySelector('.stock-row .stock-value')?.textContent.includes('2')`);
      await setTarget('2');
      // Salt is kept by level, the default of a new article.
      await newArticle('Salz', 'level');
      await page.waitFor(`document.querySelector('.stock-level')`);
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
      await page.eval(`[...document.querySelectorAll('.stock-row')].find((row) => row.textContent.includes('Salz')).querySelector('.stock-level').click();`);
      await page.waitFor(`document.querySelector('.stock-level[data-state="low"]')`);
      await page.eval(`document.querySelector('.stock-level').click();`);
      await page.waitFor(`document.querySelector('.stock-level[data-state="empty"]')`);
      assert.equal(await shopping(), 2);
      // Both stand on top under "Missing or low" (once the change is a moment old).
      await page.waitFor(`document.querySelectorAll('.stock-missing .stock-row').length === 2`);
      assert.deepEqual(await page.eval(`return ['Milch', 'Salz'].map((name) => [...document.querySelectorAll('.stock-list .stock-row')].find((row) => row.textContent.includes(name)).dataset.stock);`), ['low', 'empty']);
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
        return { heights: spread(rows.map((row) => Math.round(row.getBoundingClientRect().height))),
          widths: spread(rows.map((row) => row.querySelector('.stock-control').getBoundingClientRect().width)) };`);
      assert.deepEqual(layout, { heights: true, widths: true });
      // Every location folds, and stays folded after a reload.
      const group = `document.querySelector('.stock-list .stock-group[data-fold=""]')`;
      assert.equal(await page.eval(`return ${group}.open;`), true, 'the only location is open at first');
      await page.eval(`${group}.querySelector('summary').click();`);
      await page.waitFor(`!${group}.open && JSON.parse(localStorage.getItem('daymile-view')).stockFolds?.[''] === false`);
      await page.reload();
      await page.waitFor(`document.querySelector('.stock-list .stock-group')`);
      assert.equal(await page.eval(`return ${group}.open;`), false, 'still folded after a reload');
      await page.eval(`${group}.querySelector('summary').click();`);
      await page.waitFor(`${group}.open`);
      // The filters: by state, and back to everything (they are kept across visits).
      const show = (value) => page.eval(`document.querySelector('[data-action="stock-show"][data-show="${value}"]').click();`);
      await show('missing');
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 2 && !document.querySelector('.stock-missing')`);
      await show('listed');
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 2`);
      await page.eval(`const input = document.querySelector('#stock-search'); input.value = 'mil'; input.dispatchEvent(new Event('input', { bubbles: true }));`);
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 1 && document.activeElement?.id !== 'body'`);
      await page.eval(`const input = document.querySelector('#stock-search'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));`);
      await show('all');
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
      // A new household starts empty and offers the basic stock: kept by level, all in stock, nothing on the list.
      await page.eval(`localStorage.removeItem('daymile-household'); location.hash = '#stock';`);
      await page.reload();
      await page.waitFor(`document.querySelector('.stock-start [data-action="stock-add-basics"]')`);
      await page.eval(`document.querySelector('.stock-start [data-action="stock-add-basics"]').click();`);
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length > 40`);
      assert.equal(await page.eval(`return JSON.parse(localStorage.getItem('daymile-household')).content.shopping.length;`), 0);
      assert.equal(await page.eval(`return document.querySelector('.stock-group').open || Boolean(document.querySelector('.household-picker'));`), false, 'locations folded, one household not named');
      // Coffee runs low: one tap on "Low" puts it on the list; Today shows it.
      await page.eval(`const row = [...document.querySelectorAll('.stock-row')].find((item) => item.querySelector('.entry-title').textContent === 'Coffee');
        row.querySelector('.stock-level').click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.shopping.length === 1`);
      // Unused basics go at once, from the settings (with undo); coffee stays.
      const settings = async () => {
        await page.eval(`document.querySelector('#settings-button').click();`);
        await page.waitFor(`document.querySelector('#settings [data-section="household"]')`);
        await page.eval(`document.querySelector('#settings [data-section="household"]').click();`);
      };
      await settings();
      await page.waitFor(`document.querySelector('[data-basics="stock-remove-unused"]')`);
      await page.eval(`document.querySelector('[data-basics="stock-remove-unused"]').click();`);
      await page.waitFor(`JSON.parse(localStorage.getItem('daymile-household')).content.articles.length === 1 && !document.querySelector('[data-basics="stock-remove-unused"]')`);
      await page.eval(`document.querySelector('#settings').close();`);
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
      // A second household from the settings: it opens, starts empty, and can be deleted again.
      const manage = async (section) => {
        await settings();
        await page.waitFor(`document.querySelector('[data-open-household="${section}"]')`);
        await page.eval(`document.querySelector('[data-open-household="${section}"]').click();`);
        await page.waitFor(`document.querySelector('#household-menu').open`);
      };
      const done = () => page.eval(`document.querySelector('#household-menu').close(); document.querySelector('#settings').close();`);
      await manage('households');
      await page.eval(`const form = document.querySelector('[data-household-new-form]'); form.elements.name.value = 'My room'; form.requestSubmit();`);
      await page.waitFor(`!document.querySelector('#household-menu').open && document.querySelector('.household-picker')?.textContent.includes('My room') && document.querySelector('.stock-start')`);
      await page.eval(`document.querySelector('#settings').close();`);
      // Each thing has its own window: a category moved up, a private storage location.
      await manage('categories');
      await page.eval(`document.querySelectorAll('[data-group-move="-1"]')[1].click();`);
      await page.waitFor(`document.querySelector('#household-menu .category-name')?.textContent === 'Bread & bakery'`);
      await done();
      await manage('locations');
      await page.eval(`document.querySelector('[data-group-private="true"]').click();`);
      await page.waitFor(`document.querySelector('[data-group-private="false"]')`);
      await done();
      // The household button (there with more than one household) leads to the households.
      await page.eval(`document.querySelector('[data-action="household-menu"]').click();`);
      await page.waitFor(`document.querySelector('[data-household-delete]')`);
      const key = await page.eval(`return [...document.querySelectorAll('[data-household-delete]')].at(-1).dataset.householdDelete;`);
      await page.eval(`[...document.querySelectorAll('[data-household-delete]')].at(-1).click();`);
      await page.waitFor(`document.querySelector('#confirmation').open`);
      await page.eval(`document.querySelector('#confirm-action').click();`);
      await page.waitFor(`document.querySelectorAll('[data-household-delete]').length === 1`);
      assert.equal(await page.eval(`return localStorage.getItem(${JSON.stringify(key)});`), null);
      await page.eval(`document.querySelector('#household-menu').close(); location.hash = '#stock';`);
      await page.waitFor(`document.querySelectorAll('.stock-list .stock-row').length === 1 && !document.querySelector('.household-picker')`);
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
  test('people: add one in the menu, put entries on the list for them, filter and change who it is for', async () => {
    const original = await page.eval(`return localStorage.getItem('daymile-household');`);
    try {
      await emptyHousehold(page, '#shopping');
      await page.waitFor(`document.querySelector('#shopping-input')`);
      assert.equal(await page.eval(`return document.querySelector('.household-picker');`), null, 'one household is not named on the list');
      assert.equal(await page.eval(`return document.querySelector('.person-filter') === null && document.querySelector('.shopping-for') === null;`), true, 'with one person nothing about persons shows');
      // With one household it is managed from the settings.
      await page.eval(`document.querySelector('#settings-button').click();`);
      await page.waitFor(`document.querySelector('#settings [data-section="household"]')`);
      await page.eval(`document.querySelector('#settings [data-section="household"]').click();`);
      await page.waitFor(`document.querySelector('#settings [data-open-household="people"]')`);
      await page.eval(`document.querySelector('#settings [data-open-household="people"]').click();`);
      await page.waitFor(`document.querySelector('[data-household-person-form]')`);
      await page.eval(`const group = document.querySelector('#household-menu');
        const form = document.querySelector('[data-household-person-form]'); form.elements.name.value = 'Anna'; form.requestSubmit();`);
      await page.waitFor(`document.querySelectorAll('[data-person-delete]').length === 2`);
      assert.equal(await page.eval(`return document.querySelector('[data-person-delete]').disabled;`), true, 'the owner cannot be removed');
      await page.eval(`document.querySelector('#household-menu').close(); document.querySelector('#settings').close();`);
      await page.waitFor(`document.querySelector('.shopping-for')`);
      const add = (text, forName = '') => page.eval(`const input = document.querySelector('#shopping-input'); input.value = ${JSON.stringify(text)};
        const chip = [...input.form.querySelectorAll('[data-persons] label')].find((label) => label.textContent.trim() === ${JSON.stringify(forName)}); chip?.querySelector('input').click(); input.form.requestSubmit();`);
      await add('Brot');
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 1`);
      await add('Rasierer', 'Anna');
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 2`);
      await add('Gurke @ich');
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 3`);
      const titles = () => page.eval(`return [...document.querySelectorAll('.shopping-list .entry-title')].map((title) => title.textContent).sort().join(',');`);
      assert.equal(await page.eval(`return [...document.querySelectorAll('.shopping-row')].filter((row) => row.querySelector('.person-tag')).length;`), 2, 'only entries for someone carry a tag');
      // The filter shows only what is assigned to the person, and new things are for them by default.
      await page.eval(`const select = document.querySelector('[data-person-filter]'); select.value = [...select.options].find((option) => option.text === 'Anna').value; select.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 1`);
      assert.equal(await titles(), 'Rasierer');
      assert.equal(await page.eval(`return document.querySelector('[data-for-summary]').textContent;`), 'Anna');
      await page.eval(`const select = document.querySelector('[data-person-filter]'); select.value = ''; select.dispatchEvent(new Event('change', { bubbles: true }));`);
      await page.waitFor(`document.querySelectorAll('.shopping-row').length === 3`);
      // The dialog of an entry: both people, then back to everyone, saved with one button.
      await page.eval(`[...document.querySelectorAll('.shopping-row')].find((row) => row.textContent.includes('Brot')).querySelector('[data-action="shopping-menu"]').click();`);
      await page.waitFor(`document.querySelector('#household-item [data-persons]')`);
      await page.eval(`const boxes = [...document.querySelectorAll('#household-item [data-persons] input')]; boxes[2].click();
        document.querySelector('#household-item-form').requestSubmit();`);
      await page.waitFor(`!document.querySelector('#household-item').open && [...document.querySelectorAll('.shopping-row')].filter((row) => row.querySelector('.person-tag')).length === 3`);
      assert.equal(await page.eval(`return document.querySelector('#household-item .dialog-body').textContent.includes('Anna');`), true);
    } finally {
      await page.eval(`const original = ${JSON.stringify(original)};
        if (original === null) localStorage.removeItem('daymile-household'); else localStorage.setItem('daymile-household', original);
        localStorage.removeItem('daymile-view'); location.hash = '#today';`);
      await page.reload();
    }
  });
}, { language: 'en' });
