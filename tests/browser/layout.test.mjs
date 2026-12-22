/**
 * Layout over everything: no page and no window may get a horizontal scrollbar, grow wider than the screen
 * or put anything outside of it, at any width (320 px also covers the rules for very narrow phones). Every window and page is opened with extreme data (very long names, many entries) and checked.
 * One browser per width runs side by side, so this heavy test stays quick.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { browserPath, launch, serve } from '../helpers/browser.mjs';
import { EXTREME_DATA } from '../helpers/extreme-data.mjs';

const dist = mkdtempSync(join(tmpdir(), 'daymile-layout-dist-'));
const WIDTHS = [320, 390, 768, 1280];

describe('Layout without horizontal scrollbars', { skip: !browserPath() && 'no Chrome or Edge installed' }, () => {
  let server;

  before(async () => {
    execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'pipe', env: { ...process.env, DAYMILE_OUT: dist } });
    server = await serve(dist);
  }, { timeout: 90000 });

  after(async () => {
    await server?.close();
    rmSync(dist, { recursive: true, force: true });
  });

  /** Opens every page and window in a browser of the given width and returns what is wrong. */
  async function problemsAt(width) {
    const page = await launch();
    try {
      await page.goto(server.url);
      await page.eval(`localStorage.setItem('daymile-preferences', JSON.stringify({ language: 'de', fitnessAlcohol: true, pageFitness: true, pageTrips: true })); localStorage.setItem('daymile-last-summary', '9999-12-31');`);
      await page.reload();
      await page.eval(EXTREME_DATA);
      await page.reload();
      const audit = `window.__hscroll = (selector) => {
        const root = document.querySelector(selector); const vw = document.documentElement.clientWidth; const out = [];
        const describe = (el) => el.tagName + '#' + el.id + '.' + String(el.className?.baseVal ?? el.className).slice(0, 40);
        if (document.documentElement.scrollWidth > vw + 1) out.push('page ' + document.documentElement.scrollWidth + '>' + vw);
        // Nothing may stick out of the screen unless it sits in something that scrolls on purpose.
        const inScroller = (el) => { for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true; return false; };
        for (const el of [root, ...root.querySelectorAll('*')]) {
          if (el.closest('svg') && el.tagName !== 'svg') continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none') continue;
          if (/(auto|scroll)/.test(cs.overflowX) && el.clientWidth && el.scrollWidth > el.clientWidth + 1) out.push('scrolls ' + describe(el) + ' ' + el.scrollWidth + '>' + el.clientWidth);
          const box = el.getBoundingClientRect();
          if (box.width && cs.position !== 'fixed' && cs.visibility !== 'hidden' && !el.closest('.sr-only') && (box.right > vw + 1 || box.left < -1) && !inScroller(el)) out.push('outside ' + describe(el) + ' ' + Math.round(box.left) + '..' + Math.round(box.right));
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
        pageState('fitness today', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click();`),
        pageState('fitness goals', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="goals"]').click();`),
        pageState('shopping list', '#shopping'),
        pageState('stock', '#stock'),
        pageState('trip', '#trips'),
        pageState('trip fields', '#trips', `document.querySelectorAll('#view-content [data-action="trip-card-edit"][aria-pressed="false"]').forEach((button) => document.querySelector('#view-content [data-action="trip-card-edit"][data-card="' + button.dataset.card + '"]').click());`),
        pageState('trip lists', '#trip-lists'),
        pageState('packing list', '#trip-packing'),
        dialogState('trips menu', '#trips', `document.querySelector('[data-action="trips-menu"]').click();`, '#trips-menu'),
        dialogState('list entry', '#trip-lists', `document.querySelector('#view-content [data-action="trip-item-edit"]').click();`, '#trip-edit'),
        dialogState('packing category', '#trip-packing', `document.querySelector('#view-content [data-action="trip-category-edit"]').click();`, '#trip-edit'),
        pageState('notes', '#notes'),
        dialogState('note editor', '#notes', `document.querySelector('#view-content [data-action="note-open"]').click();`, '#note-editor'),
        dialogState('note folders', '#notes', `document.querySelector('#view-content [data-action="note-folders"]').click();`, '#note-folders'),
        dialogState('new menu', '#today', `document.querySelector('[data-action="new-choose"]').click();`, '#new-menu'),
        dialogState('new task', '#today', `document.querySelector('[data-action="new-choose"]').click(); document.querySelector('#new-menu [data-kind="task"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
        dialogState('new routine', '#today', `document.querySelector('[data-action="new-choose"]').click(); document.querySelector('#new-menu [data-kind="routine"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
        dialogState('new goal', '#today', `document.querySelector('[data-action="new-choose"]').click(); document.querySelector('#new-menu [data-kind="goal"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
        dialogState('edit routine', '#routines', `document.querySelector('#view-content [data-action="menu"][data-kind="routine"]').click(); document.querySelector('#actions [data-quick="edit"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
        dialogState('edit goal', '#goals', `document.querySelector('#view-content [data-action="menu"][data-kind="goal"]').click(); document.querySelector('#actions [data-quick="edit"]').click(); document.querySelectorAll('#editor details.option').forEach((d) => { d.open = true; });`, '#editor'),
        dialogState('routine menu', '#routines', `document.querySelector('#view-content [data-action="menu"][data-kind="routine"]').click();`, '#actions'),
        dialogState('task menu', '#tasks', `document.querySelector('#view-content [data-action="menu"][data-kind="task"]').click();`, '#actions'),
        dialogState('goal menu', '#goals', `document.querySelector('#view-content [data-action="menu"][data-kind="goal"]').click();`, '#actions'),
        ...['households', 'people', 'categories', 'locations'].map((section) => dialogState('household ' + section, '#stock', `document.querySelector('#settings-button').click(); document.querySelector('#settings [data-section="household"]').click(); document.querySelector('[data-open-household="${section}"]').click();`, '#household-menu')),
        dialogState('search', '', `document.querySelector('#search-button').click();`, '#search-dialog'),
        dialogState('plans', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-plans"]').click();`, '#plans-view'),
        dialogState('plan editor', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-plans"]').click(); document.querySelector('#plans-view [data-action="fitness-plan-new"]').click();`, '#plan-editor'),
        dialogState('weight details', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-details"]').click(); document.querySelector('#fitness-details [data-wd-view="weight"]').click(); setTimeout(() => document.querySelectorAll('#fitness-details .wd-month').forEach((month, index) => { month.open = index < 3; }), 700);`, '#fitness-details', 1100),
        dialogState('steps details', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-details"]').click(); document.querySelector('#fitness-details [data-wd-view="steps"]').click(); setTimeout(() => document.querySelectorAll('#fitness-details .wd-month').forEach((month) => { month.open = true; }), 700);`, '#fitness-details', 1100),
        dialogState('routine menu, all sections', '#routines', `document.querySelector('#view-content [data-action="menu"][data-kind="routine"]').click(); document.querySelectorAll('#actions details').forEach((d) => { d.open = true; });`, '#actions'),
        dialogState('plans, exercise opened', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-plans"]').click(); setTimeout(() => document.querySelector('#plans-view [data-action="fitness-expand"]')?.click(), 400);`, '#plans-view', 900),
        dialogState('weight details, editing', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-details"]').click(); document.querySelector('#fitness-details [data-wd-view="weight"]').click(); setTimeout(() => { document.querySelectorAll('#fitness-details .wd-month').forEach((month, index) => { month.open = index < 2; }); document.querySelector('#fitness-details .wd-add').open = true; document.querySelector('#fitness-details [data-wd-edit]')?.click(); }, 700);`, '#fitness-details', 1200),
        dialogState('steps details, editing', '#fitness', `document.querySelector('[data-action="fitness-tab"][data-tab="today"]').click(); document.querySelector('[data-action="fitness-details"]').click(); document.querySelector('#fitness-details [data-wd-view="steps"]').click(); setTimeout(() => { document.querySelectorAll('#fitness-details .wd-month').forEach((month) => { month.open = true; }); document.querySelector('#fitness-details .wd-add').open = true; document.querySelector('#fitness-details [data-wd-edit]')?.click(); }, 700);`, '#fitness-details', 1200),
        dialogState('install guide', '', `document.querySelector('#install-guide').showModal();`, '#install-guide'),
        dialogState('confirmation', '', `document.querySelector('#confirm-title').textContent = 'Sehr langer Titel einer Rückfrage mit vielen Wörtern'; document.querySelector('#confirm-text').textContent = 'Ein sehr langer Text '.repeat(20); document.querySelector('#confirmation').showModal();`, '#confirmation')
      ];
      const settingsPanels = Number(await page.eval(`document.querySelector('#settings-button').click(); const count = document.querySelectorAll('#settings .settings-nav button').length; document.querySelector('#settings').close(); return count;`));
      for (let index = 0; index < settingsPanels; index++) {
        states.push(dialogState('settings panel ' + index, '', `document.querySelector('#settings-button').click(); document.querySelectorAll('#settings .settings-nav button')[${index}].click();`, '#settings'));
      }

      const problems = [];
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
      return problems;
    } finally {
      await page.close();
    }
  }

  test('no page and no window gets a horizontal scrollbar, at any width', { timeout: 300000 }, async () => {
    const queue = [...WIDTHS];
    const problems = [];
    const worker = async () => {
      for (let width = queue.shift(); width !== undefined; width = queue.shift()) {
        try {
          problems.push(...await problemsAt(width));
        } catch (error) {
          problems.push(width + ' px: ' + error.message);
        }
      }
    };
    await Promise.all([worker(), worker()]);
    assert.deepEqual(problems, []);
  });
});
