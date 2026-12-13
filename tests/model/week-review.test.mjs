/** The weekly review: which week is shown, what is counted in it and the texts of the numbers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner.mjs';
import { loadUi } from '../helpers/ui-modules.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

// The review lives in the UI layer, whose modules look at the browser when they load.
const { module: { weekReview }, setPreference } = await loadUi('planner/history.mjs');

/** The review as plain text: icons dropped, tags turned into "|". */
const text = (markup) => markup.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\s+/g, ' ').replace(/(\| ?)+/g, '|');

async function setup(instant = '2026-12-03T12:00:00Z', settings = {}) {
  let now = instant;
  const planner = plannerService(browserRepository(memoryStorage()), () => new Date(now));
  const change = (command) => planner.change('me', command);
  await change({ action: 'clearExamples' });
  if (Object.keys(settings).length) await change({ action: 'saveSettings', settings });
  const finishedTask = async (title, date) => {
    const { tasks } = await change({ action: 'save', kind: 'task', fields: { title, date } });
    return change({ action: 'complete', kind: 'task', id: tasks.find((task) => task.title === title).id, done: true });
  };
  return { change, finishedTask, read: () => planner.read('me'), at: (time) => { now = time; } };
}

test('an empty week says that nothing was recorded and has zero counts', async () => {
  const { read } = await setup();
  const review = text(weekReview(await read()));
  assert.match(review, /\|0\|tasks done\|/);
  assert.match(review, /\|0\/0\|routine dates kept \(–\)\|/);
  assert.match(review, /Nothing was recorded in this week\./);
  assert.doesNotMatch(review, /Strongest|Finished tasks|body weight/);
});

test('one finished task is counted in the singular and listed with its date; two use the plural', async () => {
  const { finishedTask } = await setup();
  const one = await finishedTask('Eins', '2026-12-03');
  assert.match(text(weekReview(one)), /\|1\|task done\|/);
  assert.match(text(weekReview(one)), /Finished tasks\|Eins\|Thu, Dec 3\|/);
  const two = await finishedTask('Zwei', '2026-12-03');
  assert.match(text(weekReview(two)), /\|2\|tasks done\|/);
  assert.doesNotMatch(text(weekReview(two)), /Nothing was recorded/);
});

test('routine dates are counted per day up to yesterday; the rate is rounded and the best and the weakest are named', async () => {
  const { change, at, read } = await setup('2026-11-30T12:00:00Z');
  await change({ action: 'save', kind: 'routine', fields: { title: 'Lesen', every: 1, unit: 'days', start: '2026-11-30' } });
  const { routines } = await change({ action: 'save', kind: 'routine', fields: { title: 'Sport', every: 1, unit: 'days', start: '2026-11-30' } });
  const lesen = routines.find(({ title }) => title === 'Lesen');
  for (const day of ['2026-11-30', '2026-12-01']) {
    at(day + 'T12:00:00Z');
    await change({ action: 'complete', kind: 'routine', id: lesen.id, occurrence: day, done: true });
  }
  at('2026-12-03T12:00:00Z');
  const review = text(weekReview(await read()));
  assert.match(review, /\|2\/6\|routine dates kept \(33 %\)\|/, 'two of six dates (Mon to Wed; today is still open)');
  assert.match(review, /Strongest: \|Lesen\|\(2\/3\)/);
  assert.match(review, /Needs attention: \|Sport\|\(0\/3\)/);
});

test('the last week is named, an older week shows its dates, and the first week back has no "previous" button once 12 weeks are reached', async () => {
  const { read } = await setup();
  const data = await read();
  assert.match(text(weekReview(data, -1)), /Last week/);
  assert.match(weekReview(data, 0), /data-offset="1"[^>]*disabled/, 'no week after the current one');
  assert.doesNotMatch(weekReview(data, -1).match(/data-offset="-2"[^>]*>/)[0], /disabled/);
  assert.match(text(weekReview(data, -2)), /Mon, Nov 16 – Sun, Nov 22/);
  assert.match(weekReview(data, -12), /data-offset="-13"[^>]*disabled/);
  assert.doesNotMatch(weekReview(data, -11).match(/data-offset="-12"[^>]*>/)[0], /disabled/);
});

test('a task finished on Sunday belongs to that week, one finished on Monday to the next', async () => {
  const { finishedTask, at, read } = await setup('2026-12-06T12:00:00Z');
  await finishedTask('Sonntag', '2026-12-06');
  at('2026-12-07T12:00:00Z');
  await finishedTask('Montag', '2026-12-07');
  const data = await read();
  assert.match(text(weekReview(data, 0)), /\|1\|task done\|[\s\S]*Montag/);
  assert.doesNotMatch(text(weekReview(data, 0)), /Sonntag/);
  assert.match(text(weekReview(data, -1)), /\|1\|task done\|[\s\S]*Sonntag/);
});

test('a week that starts on Sunday (setting) moves Saturday to the week before', async () => {
  const { finishedTask, at, read } = await setup('2026-12-05T12:00:00Z');
  await finishedTask('Samstag', '2026-12-05');
  at('2026-12-06T12:00:00Z');
  const data = await read();
  assert.match(text(weekReview(data, 0)), /\|1\|task done\|/, 'Monday start: Sunday Dec 6 still has Saturday in its week');
  setPreference('weekStart', 7);
  try {
    assert.match(text(weekReview(data, 0)), /\|0\|tasks done\|/, 'Sunday start: Dec 6 begins a new week');
    assert.match(text(weekReview(data, -1)), /\|1\|task done\|/);
  } finally { setPreference('weekStart', 1); }
});

test('across the turn of the year the week of Dec 28 to Jan 3 holds tasks of both years', async () => {
  const { finishedTask, at, read } = await setup('2026-12-30T12:00:00Z');
  await finishedTask('Altes Jahr', '2026-12-30');
  at('2027-01-02T12:00:00Z');
  await finishedTask('Neues Jahr', '2027-01-02');
  const data = await read();
  assert.match(text(weekReview(data, 0)), /\|2\|tasks done\|/);
  assert.match(text(weekReview(data, -1)), /\|0\|tasks done\|/);
  assert.match(text(weekReview(data, -1)), /Last week/);
  assert.match(text(weekReview(data, -2)), /Mon, Dec 14 – Sun, Dec 20/);
});

test('a task finished just after midnight on Sunday night counts for the new week in Berlin but not in New York', async () => {
  const instant = '2026-12-06T23:30:00Z';
  const berlin = await setup(instant);
  const berlinData = await berlin.finishedTask('Spaet', '2026-12-07');
  assert.equal(berlinData.today, '2026-12-07');
  assert.match(text(weekReview(berlinData, 0)), /\|1\|task done\|/);
  assert.match(text(weekReview(berlinData, -1)), /\|0\|tasks done\|/);
  const newYork = await setup(instant, { timeZone: 'America/New_York' });
  const newYorkData = await newYork.finishedTask('Spaet', '2026-12-06');
  assert.equal(newYorkData.today, '2026-12-06');
  assert.match(text(weekReview(newYorkData, 0)), /\|1\|task done\|/);
  assert.match(text(weekReview(newYorkData, -1)), /\|0\|tasks done\|/);
  assert.match(text(weekReview(newYorkData, 0)), /Thu|Sun/, 'a finished task shows its own date');
});

test('body weight shows the change against the last value before the week; a first value alone shows zero change', async () => {
  const { change, at } = await setup('2026-11-27T12:00:00Z');
  await change({ action: 'logWeight', weight: 81 });
  at('2026-12-02T12:00:00Z');
  await change({ action: 'logWeight', weight: 80 });
  at('2026-12-03T12:00:00Z');
  const data = await change({ action: 'logWeight', weight: 79.5 });
  assert.match(text(weekReview(data, 0)), /\|−1\.50 kg\|body weight\|/, 'from 81 (Nov 27) to 79.5');
  const fresh = await (await setup()).change({ action: 'logWeight', weight: 90 });
  assert.match(text(weekReview(fresh, 0)), /\|±0\.00 kg\|body weight\|/);
  assert.match(text(weekReview(data, -1)), /\|±0\.00 kg\|body weight\|/, 'Nov 27 is the only value of the week before');
  assert.doesNotMatch(text(weekReview(data, -2)), /body weight/, 'no value two weeks back');
});

test('trainings and sick days of the week are shown only when there are some, in the singular for one', async () => {
  const { change, at } = await setup('2026-12-01T12:00:00Z');
  await change({ action: 'setMark', mark: 'trained', value: true });
  at('2026-12-02T12:00:00Z');
  let data = await change({ action: 'setMark', mark: 'sick', value: true });
  assert.match(text(weekReview(data, 0)), /\|1\|training\|/);
  assert.match(text(weekReview(data, 0)), /\|1\|sick day\|/);
  assert.doesNotMatch(text(weekReview(data, -1)), /training|sick/);
  data = await change({ action: 'setMark', mark: 'trained', value: true });
  assert.match(text(weekReview(data, 0)), /\|2\|trainings\|/, 'a training on a second day makes two');
});
