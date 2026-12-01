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
  });

  after(async () => {
    await page?.close();
    await server?.close();
    rmSync(dist, { recursive: true, force: true });
  });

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

  test('the installed service worker opens the app offline', async () => {
    await page.waitFor(`navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true)`, 8000);
    await page.reload();
    await page.waitFor(`navigator.serviceWorker.controller`, 8000);
    await page.offline(true);
    try {
      await page.reload();
      assert.equal(await text('#page-title'), 'Today');
    } finally {
      await page.offline(false);
    }
  });
});
