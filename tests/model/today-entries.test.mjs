/** How the page Today sorts the planner into "now", "soon", "later", "done" and "next" (and the counts above the list). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { loadUi } from '../helpers/ui-modules.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

// The grouping lives in the UI layer, whose modules look at the browser when they load.
const { module: { todayEntries } } = await loadUi('planner/today-page.mjs');
const { module: { holdEntry } } = await loadUi('core/hold.mjs');

async function setup(instant = '2026-12-01T12:00:00Z', settings = {}) {
  let now = instant;
  const planner = plannerService(browserRepository(memoryStorage()), () => new Date(now));
  await planner.change('me', { action: 'clearExamples' });
  if (Object.keys(settings).length) await planner.change('me', { action: 'saveSettings', settings });
  const change = (command) => planner.change('me', command);
  const task = (fields) => change({ action: 'save', kind: 'task', fields });
  const routine = (fields) => change({ action: 'save', kind: 'routine', fields: { every: 1, unit: 'days', ...fields } });
  return { change, task, routine, read: () => planner.read('me'), at: (time) => { now = time; } };
}

const titles = (group) => group.map(({ entry }) => entry.title);

test('an empty planner has nothing in any group and all counts are zero', async () => {
  const { read } = await setup();
  const result = todayEntries(await read());
  for (const group of ['now', 'soon', 'later', 'upcoming', 'done', 'next', 'nextDone']) assert.deepEqual(result[group], [], group);
  assert.deepEqual([result.remaining, result.doneCount, result.overdue, result.total], [0, 0, 0, 0]);
  assert.equal(result.nextDate, undefined);
});

test('one task due today is "now", counted once and not overdue', async () => {
  const { task } = await setup();
  const result = todayEntries(await task({ title: 'Eins', date: '2026-12-01' }));
  assert.deepEqual(titles(result.now), ['Eins']);
  assert.deepEqual([result.remaining, result.overdue, result.doneCount, result.total], [1, 0, 0, 1]);
});

test('overdue entries come first in "now" and are counted as overdue, even if less important', async () => {
  const { task } = await setup();
  await task({ title: 'Heute wichtig', date: '2026-12-01', important: true });
  await task({ title: 'Gestern', date: '2026-11-30' });
  const result = todayEntries(await task({ title: 'Heute', date: '2026-12-01' }));
  assert.deepEqual(titles(result.now), ['Gestern', 'Heute wichtig', 'Heute']);
  assert.equal(result.overdue, 1);
  assert.equal(result.remaining, 3);
});

test('across the turn of the year a task of Dec 31 is overdue on Jan 1 and one dated Jan 1 is due', async () => {
  const { task } = await setup('2027-01-01T12:00:00Z');
  await task({ title: 'Silvester', date: '2026-12-31' });
  const result = todayEntries(await task({ title: 'Neujahr', date: '2027-01-01' }));
  assert.deepEqual(titles(result.now), ['Silvester', 'Neujahr']);
  assert.equal(result.overdue, 1);
});

test('end of February in a leap year: Feb 29 is due today, Mar 1 is not due yet', async () => {
  const { task } = await setup('2028-02-29T12:00:00Z');
  await task({ title: 'Schalttag', date: '2028-02-29' });
  const result = todayEntries(await task({ title: 'Erster Maerz', date: '2028-03-01' }));
  assert.deepEqual(titles(result.now), ['Schalttag']);
  assert.deepEqual(titles([...result.soon, ...result.later]), ['Erster Maerz']);
});

test('a task due soon is "soon", one far away or without a date is "later", in order of date', async () => {
  const { task } = await setup();
  await task({ title: 'Ohne Datum', date: '' });
  await task({ title: 'Weit weg', date: '2027-03-01' });
  const result = todayEntries(await task({ title: 'Morgen', date: '2026-12-02' }));
  assert.deepEqual(titles(result.soon), ['Morgen']);
  assert.deepEqual(titles(result.later), ['Weit weg', 'Ohne Datum'], 'entries without a date sort last');
  assert.deepEqual(result.now, []);
  assert.equal(result.total, 0, 'only "now" and done count');
});

test('finished tasks go to "done" and count; tasks finished on an earlier day do not', async () => {
  const { task, change, at } = await setup('2026-11-30T12:00:00Z');
  const { tasks: [old] } = await task({ title: 'Gestern erledigt', date: '2026-11-30' });
  await change({ action: 'complete', kind: 'task', id: old.id, done: true });
  at('2026-12-01T12:00:00Z');
  const { tasks } = await task({ title: 'Heute erledigt', date: '2026-12-01' });
  const fresh = tasks.find(({ title }) => title === 'Heute erledigt');
  await task({ title: 'Noch offen', date: '2026-12-01' });
  const data = await change({ action: 'complete', kind: 'task', id: fresh.id, done: true });
  const result = todayEntries(data);
  assert.deepEqual(titles(result.done), ['Heute erledigt']);
  assert.deepEqual(titles(result.now), ['Noch offen']);
  assert.deepEqual([result.doneCount, result.remaining, result.total], [1, 1, 2]);
});

test('a task just finished stays in "now" while it is held, but the counts use the real state', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { task, change } = await setup();
  const { tasks: [open] } = await task({ title: 'Haken', date: '2026-12-01' });
  const data = await change({ action: 'complete', kind: 'task', id: open.id, done: true });
  holdEntry('task', open.id, open);
  const result = todayEntries(data);
  assert.deepEqual(titles(result.now), ['Haken']);
  assert.deepEqual(result.done, []);
  assert.equal(result.doneCount, 1);
  assert.equal(result.remaining, 0, 'a finished entry is not remaining');
});

test('a daily routine is due today; a routine that is paused or ended is left out', async () => {
  const { routine, change } = await setup();
  await routine({ title: 'Taeglich', start: '2026-12-01' });
  await routine({ title: 'Beendet', start: '2026-11-01', end: '2026-11-20' });
  const { routines } = await routine({ title: 'Pausiert', start: '2026-12-01' });
  const paused = routines.find(({ title }) => title === 'Pausiert');
  const data = await change({ action: 'pause', kind: 'routine', id: paused.id, occurrence: '2026-12-01', from: '2026-11-30', to: '2026-12-09' });
  assert.equal(data.routines.find(({ title }) => title === 'Pausiert').schedule.paused, true, 'precondition: the routine is paused');
  assert.equal(data.routines.find(({ title }) => title === 'Beendet').schedule.ended, true, 'precondition: the routine has ended');
  const result = todayEntries(data);
  assert.deepEqual(titles(result.now), ['Taeglich']);
  assert.deepEqual(titles([...result.soon, ...result.later]), []);
  assert.equal(result.upcoming.length, 0, 'a paused routine is not announced either');
});

test('a routine that starts later is "upcoming"; at most three are shown, the nearest first', async () => {
  const { routine } = await setup();
  let data;
  for (const [title, start] of [['Vierte', '2026-12-20'], ['Zweite', '2026-12-10'], ['Erste', '2026-12-05'], ['Dritte', '2026-12-15']]) data = await routine({ title, start });
  const result = todayEntries(data);
  assert.deepEqual(result.upcoming.map(({ title }) => title), ['Erste', 'Zweite', 'Dritte']);
});

test('between midnight and the planner day change, what belongs to the new date is "next" and not counted', async () => {
  // Day change at 04:00 Berlin: at 00:30 on Dec 2 the planner day is still Dec 1.
  const { task, read } = await setup('2026-12-01T23:30:00Z', { dayStart: '04:00' });
  await task({ title: 'Gilt noch', date: '2026-12-01' });
  await task({ title: 'Kalendertag', date: '2026-12-02', dayWindow: 'calendar' });
  const data = await task({ title: 'Plannertag', date: '2026-12-02' });
  assert.equal(data.today, '2026-12-01');
  const result = todayEntries(await read());
  assert.deepEqual(titles(result.now), ['Gilt noch']);
  assert.deepEqual(titles(result.next), ['Kalendertag']);
  assert.equal(result.nextDate, '2026-12-02');
  assert.deepEqual([result.remaining, result.total], [1, 1], 'the next day is not counted');
  assert.ok(titles(result.soon).includes('Plannertag'), 'an entry of the planner day follows the planner day');
});

test('a task of the new calendar day finished after midnight is "nextDone" and does not count for the running planner day', async () => {
  const { task, change } = await setup('2026-12-01T23:30:00Z', { dayStart: '04:00' });
  const { tasks: [mine] } = await task({ title: 'Frueh erledigt', date: '2026-12-02', dayWindow: 'calendar' });
  const data = await change({ action: 'complete', kind: 'task', id: mine.id, done: true });
  const result = todayEntries(data);
  assert.deepEqual(titles(result.nextDone), ['Frueh erledigt']);
  assert.deepEqual(result.done, []);
  assert.equal(result.doneCount, 0);
});

test('in another time zone the same instant is another day: New York is still on Dec 1 when Berlin is on Dec 2', async () => {
  const instant = '2026-12-02T00:30:00Z';
  const berlin = await setup(instant);
  await berlin.task({ title: 'Dezember 1', date: '2026-12-01' });
  assert.deepEqual([titles(todayEntries(await berlin.read()).now), todayEntries(await berlin.read()).overdue], [['Dezember 1'], 1]);
  const newYork = await setup(instant, { timeZone: 'America/New_York' });
  await newYork.task({ title: 'Dezember 1', date: '2026-12-01' });
  const result = todayEntries(await newYork.read());
  assert.equal((await newYork.read()).today, '2026-12-01');
  assert.deepEqual([titles(result.now), result.overdue], [['Dezember 1'], 0], 'due today, not overdue');
});
