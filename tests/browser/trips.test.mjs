/** Trips, clicked through in a real browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addEntry, describeApp, page, text } from '../helpers/app.mjs';

describeApp('Trips in the browser', () => {
  test('trips: the trip of the former planner is taken over; the route, the lists and the header follow', async () => {
    await page.eval(`localStorage.removeItem('daymile-trips');
      localStorage.setItem('trip-planner-v1', JSON.stringify({ info: { destination: 'Lissabon', outLegs: [{ from: 'Köln', to: 'Frankfurt', mode: 'Bahn', time: '08:00', dur: '1:30' }] }, todos: [{ t: 'Pass', d: true }] }));
      location.hash = '#trips';`);
    await page.reload();
    try {
      await page.waitFor(`document.querySelector('[data-action="trips-menu"]')?.textContent.includes('Lissabon')`);
      assert.equal(await text('#page-title'), 'Trips');
      assert.equal(await text('[id^="trip-summary-outbound"]'), '08:00 – about 09:30 (1 h 30 min)');
      // The trip is read first; "Edit" shows the fields.
      assert.equal(await page.eval(`return document.querySelector('[data-trip-input="leg"]');`), null);
      await page.eval(`document.querySelector('[data-action="trip-card-edit"][data-card="outbound"]').click();`);
      await page.waitFor(`document.querySelector('[data-trip-input="leg"]')`);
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

  test('a trip that starts soon is announced on Today, and safety copies are kept', async () => {
    await page.eval(`location.hash = '#trips';`);
    await page.waitFor(`document.querySelector('[data-action="trip-dates"]')`);
    await page.eval(`document.querySelector('[data-action="trip-card-edit"][data-card="outbound"][aria-pressed="false"]')?.click();`);
    await page.waitFor(`document.querySelector('[data-action="trip-dates"][data-journey="outbound"]')`);
    await page.eval(`document.querySelector('[data-action="trip-dates"][data-journey="outbound"]').click();`);
    await page.eval(`const picker = document.querySelector('#date-dialog [data-date-picker]');
      const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
      if (!picker.querySelector('[data-day="' + day + '"]')) picker.querySelector('[data-month-step="1"]').click();
      picker.querySelector('[data-day="' + day + '"]').click();
      document.querySelector('#date-dialog form').requestSubmit();`);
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
}, { language: 'en' });
