/** The card "Last 7 days" of Fitness: averages, change, deltas, step target and marks, as shown in the page. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { loadUi } from '../helpers/ui-modules.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

// The card is not exported, only the whole page; the page lives in the UI layer, whose modules look at the browser when they load.
const { module: { fitnessPage }, setPreference } = await loadUi('fitness/fitness.mjs');

const text = (markup) => markup.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\s+/g, ' ').replace(/(\| ?)+/g, '|');
/** Only the card: from its heading to the training plans. */
const card = (data) => text(fitnessPage(data, 'today')).replace(/^[\s\S]*?Last 7 days\|/, '').replace(/\|Training plans[\s\S]*$/, '');
/** The table rows of the card as "label|weight|change|steps|marks" lines. */
const rowsOf = (data) => fitnessPage(data, 'today').match(/<tr(?: class="is-today")?><td>[\s\S]*?<\/tr>/g).map(text);

async function setup(instant = '2026-12-03T12:00:00Z', settings = {}) {
  let now = instant;
  const planner = plannerService(browserRepository(memoryStorage()), () => new Date(now));
  const change = (command) => planner.change('me', command);
  await change({ action: 'clearExamples' });
  if (Object.keys(settings).length) await change({ action: 'saveSettings', settings });
  const on = async (day, ...commands) => {
    now = day + 'T12:00:00Z';
    let data;
    for (const command of commands) data = await change(command);
    return data ?? await planner.read('me');
  };
  return { change, on, read: () => planner.read('me') };
}
const weight = (value) => ({ action: 'logWeight', weight: value });
const steps = (value) => ({ action: 'logSteps', steps: value });

test('without any entry the card shows seven empty rows, zero marks and no averages', async () => {
  const { read } = await setup();
  const data = await read();
  const rows = rowsOf(data);
  assert.equal(rows.length, 7);
  assert.match(rows[0], /^\|Thu\|3\.\|–\|–\|–\|/);
  assert.match(card(data), /Trained: \|0\|Sick: \|0\|/);
  assert.doesNotMatch(card(data), /Ø|Change: |Step target/);
});

test('one weight gives the average but no change, and no delta without an earlier value', async () => {
  const { on } = await setup();
  const data = await on('2026-12-03', weight(82.4));
  assert.match(card(data), /Ø weight: \|82\.40 kg\|/);
  assert.doesNotMatch(card(data), /Change: /, 'a change needs two values');
  assert.match(rowsOf(data)[0], /82\.40\|kg\|–\|/);
});

test('average, change and the delta of each day against the day before with a value', async () => {
  const { on } = await setup('2026-12-01T12:00:00Z');
  await on('2026-12-01', weight(82));
  await on('2026-12-02', weight(81));
  const data = await on('2026-12-04', weight(81.5));
  assert.match(card(data), /Ø weight: \|81\.50 kg\|/);
  assert.match(card(data), /Change: \|−0\.50 kg\|/, 'newest minus oldest of the week');
  const rows = rowsOf(data);
  assert.match(rows[0], /^\|Fri\|4\.\|81\.50\|kg\|\+0\.50\|/, 'Dec 4 against Dec 2');
  assert.match(rows[2], /^\|Wed\|2\.\|81\.00\|kg\|−1\.00\|/, 'Dec 2 against Dec 1');
  assert.match(rows[3], /^\|Tue\|1\.\|82\.00\|kg\|–\|/, 'the first value has nothing before it');
});

test('a weight from before the seven days is the reference for the oldest delta, but not part of average and change', async () => {
  const { on } = await setup('2026-11-20T12:00:00Z');
  await on('2026-11-20', weight(85));
  await on('2026-12-02', weight(84));
  const data = await on('2026-12-03', weight(83));
  assert.match(card(data), /Ø weight: \|83\.50 kg\|/);
  assert.match(card(data), /Change: \|−1\.00 kg\|/);
  assert.match(rowsOf(data)[1], /84\.00\|kg\|−1\.00\|/, 'Dec 2 against Nov 20 (outside the window)');
});

test('the seven days run backwards over the turn of the month and the year', async () => {
  const { read } = await setup('2027-01-02T12:00:00Z');
  const labels = rowsOf(await read()).map((row) => row.split('|').slice(1, 3).join(' '));
  assert.deepEqual(labels, ['Sat 2.', 'Fri 1.', 'Thu 31.', 'Wed 30.', 'Tue 29.', 'Mon 28.', 'Sun 27.']);
});

test('steps: average over the days with steps, long and short form, and the first row is marked as today', async () => {
  const { on } = await setup('2026-12-01T12:00:00Z');
  await on('2026-12-01', steps(6400));
  const data = await on('2026-12-03', steps(850));
  assert.match(card(data), /Ø steps: \|3,625\|/, '(6400 + 850) / 2, days without steps do not count');
  assert.match(rowsOf(data)[0], /850\|850\|/, 'under 1000 the short form is the same');
  assert.match(rowsOf(data)[2], /6,400\|6\.4k\|/);
  assert.match(fitnessPage(data, 'today'), /<tr class="is-today"><td><span class="wd-weekday">Thu/);
});

test('the step target counts the days that reached the target of the steps routine, out of seven', async () => {
  const { on } = await setup('2026-12-01T12:00:00Z');
  await on('2026-12-01', { action: 'save', kind: 'routine', fields: { title: '10k', start: '2026-12-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'Schritte' }, fitnessSource: { type: 'steps' } } });
  await on('2026-12-01', steps(10000));
  await on('2026-12-02', steps(9999));
  const data = await on('2026-12-03', steps(12000));
  assert.match(card(data), /Step target: \|2\/7\|/, '10,000 and 12,000 reach it, 9,999 does not');
});

test('marks: trainings and sick days are counted over the days; setting a mark twice on one day counts once, alcohol only when the setting is on', async () => {
  const { on } = await setup('2026-12-01T12:00:00Z');
  await on('2026-12-01', { action: 'setMark', mark: 'trained', value: true });
  await on('2026-12-02', { action: 'setMark', mark: 'trained', value: true }, { action: 'setMark', mark: 'trained', value: true }, { action: 'setMark', mark: 'sick', value: true });
  const data = await on('2026-12-03', { action: 'setMark', mark: 'alcohol', value: true });
  assert.match(card(data), /Trained: \|2\|Sick: \|1\|/);
  assert.doesNotMatch(card(data), /Alcohol/);
  setPreference('fitnessAlcohol', true);
  try { assert.match(card(data), /Alcohol: \|1\|/); } finally { setPreference('fitnessAlcohol', false); }
});

test('entries older than seven days are not counted', async () => {
  const { on } = await setup('2026-11-25T12:00:00Z');
  await on('2026-11-25', weight(90), steps(5000), { action: 'setMark', mark: 'trained', value: true });
  const data = await on('2026-12-03', weight(88));
  assert.match(card(data), /Ø weight: \|88\.00 kg\|/);
  assert.doesNotMatch(card(data), /Ø steps|Change: /);
  assert.match(card(data), /Trained: \|0\|/);
});

test('after midnight but before the day change the card still counts the running fitness day', async () => {
  // Day change 04:00: at 00:30 Berlin on Dec 2 the fitness day is still Dec 1.
  const { on } = await setup('2026-12-01T23:30:00Z', { dayStart: '04:00' });
  const data = await on('2026-12-01', weight(80));
  const late = { ...data };
  assert.equal(late.fitnessToday, '2026-12-01');
  assert.match(rowsOf(late)[0], /^\|Tue\|1\.\|80\.00/);
});
