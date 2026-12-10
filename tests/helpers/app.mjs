/**
 * Setup shared by the tests that click through the app in a real headless browser (Chrome or Edge):
 * they build it, serve it locally and start in German. Skipped when no Chromium-based browser is installed.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe } from 'node:test';
import { browserPath, launch, serve } from './browser.mjs';

export let server;
export let page;

/** A test file's group: its own build, server and browser around the tests of `body`, in German unless said otherwise. */
export function describeApp(title, body, { language = 'de' } = {}) {
  describe(title, { skip: !browserPath() && 'no Chrome or Edge installed' }, () => {
    const dist = mkdtempSync(join(tmpdir(), 'daymile-ui-dist-'));

    before(async () => {
      execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'pipe', env: { ...process.env, DAYMILE_OUT: dist } });
      server = await serve(dist);
      page = await launch();
      await page.goto(server.url);
      // A fixed language so texts are predictable.
      await page.eval(`localStorage.setItem('daymile-preferences', JSON.stringify({ language: '${language}', pageFitness: true, pageTrips: true })); localStorage.setItem('daymile-last-summary', '9999-12-31');`);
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

    body();
  });
}

/** Adds an entry the way a person does: the New button asks for the kind first. */
export const addEntry = async (kind) => {
  await page.eval(`document.querySelector('.hero-actions [data-action="new-choose"]').click();`);
  await page.waitFor(`document.querySelector('#new-menu').open`);
  await page.eval(`document.querySelector('#new-menu [data-action="new-kind"][data-kind="${kind}"]').click();`);
};
/** Creates a task through the editor (ticked if `done`) and waits until it is listed. */
export const addTask = async (title, done = false) => {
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
export const click = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click();`);
// Fitness has three parts (today with the last 7 days, goals); the tests switch to the one they need.
export const tab = async (name) => {
  await page.waitFor(`document.querySelector('[data-action="fitness-tab"][data-tab="${name}"]')`);
  await page.eval(`document.querySelector('[data-action="fitness-tab"][data-tab="${name}"]').click();`);
};
export const text = (selector) => page.eval(`return document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, ' ').trim() ?? null;`);
/** The stored planner. */
export const workspace = () => page.eval(`return JSON.parse(localStorage.getItem('daymile-workspace')).content;`);
export const titles = () => page.eval(`return [...document.querySelectorAll('.entry-title')].map((element) => element.textContent.trim());`);

/** Starts the household page `hash` with an empty household (a new one comes with examples). */
export async function emptyHousehold(page, hash) {
  await page.eval(`localStorage.removeItem('daymile-household'); location.hash = '${hash}';`);
  await page.reload();
  await page.waitFor(`localStorage.getItem('daymile-household')`);
  await page.eval(`const stored = JSON.parse(localStorage.getItem('daymile-household'));
    stored.content.articles = []; stored.content.shopping = []; stored.revision += 1;
    localStorage.setItem('daymile-household', JSON.stringify(stored));`);
  await page.reload();
}
