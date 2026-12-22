/** When a day ends: cutoff, time zone and clock changes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { plannerOn, settingsPlanner } from '../helpers/planner.mjs';

test('a shared cutoff counts post-midnight completions toward the previous day', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-11-27T22:50:00Z');
  const desktop = plannerService(repository, () => time);
  const phone = plannerService(repository, () => time);
  await desktop.change('me', { action: 'clearExamples' });
  await desktop.change('me', { action: 'saveSettings', settings: { dayStart: '04:00' } });
  const { routines: [routine] } = await desktop.change('me', {
    action: 'save', kind: 'routine', fields: { title: 'Train', every: 1, unit: 'days', start: '2026-11-27' }
  });
  const { tasks: [task] } = await desktop.change('me', {
    action: 'save', kind: 'task', fields: { title: 'Pack training bag', date: '2026-11-27' }
  });
  time = new Date('2026-11-27T23:30:00Z');
  const afterMidnight = await phone.read('me');
  assert.equal(afterMidnight.dayStart, '04:00');
  assert.equal(afterMidnight.today, '2026-11-27');
  await phone.change('me', { action: 'complete', kind: 'routine', id: routine.id, occurrence: afterMidnight.today, done: true });
  await phone.change('me', { action: 'complete', kind: 'task', id: task.id, done: true });
  const completed = await desktop.read('me');
  assert.equal(completed.routines[0].schedule.completedOn, '2026-11-27');
  assert.equal(completed.tasks[0].completedOn, '2026-11-27');

  time = new Date('2026-11-28T03:00:00Z');
  const nextDay = await phone.read('me');
  assert.equal(nextDay.today, '2026-11-28');
  assert.equal(nextDay.routines[0].schedule.done, false);
  assert.equal(nextDay.routines[0].schedule.current, '2026-11-28');

  time = new Date('2026-11-27T23:30:00Z');
  const limited = await desktop.change('me', {
    action: 'save', kind: 'routine', id: routine.id,
    fields: { title: 'Train', every: 1, unit: 'days', start: '2026-11-27', end: '2026-11-27' }
  });
  assert.equal(limited.routines[0].schedule.current, '2026-11-27');
  assert.equal(limited.routines[0].schedule.done, true);
  time = new Date('2026-11-28T03:00:00Z');
  assert.equal((await phone.read('me')).routines[0].schedule.ended, true);

  await assert.rejects(phone.change('me', { action: 'saveSettings', settings: { dayStart: '24:00' } }), { status: 400 });
  assert.equal((await desktop.read('me')).dayStart, '04:00');
});

test('a cutoff within the Berlin clock change rolls over only once', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-03-29T01:29:59Z');
  const planner = plannerService(repository, () => time);
  const springBefore = await planner.change('me', { action: 'saveSettings', settings: { dayStart: '02:30' } });
  assert.equal(springBefore.today, '2026-03-28');
  time = new Date('2026-03-29T01:30:00Z');
  assert.equal((await planner.read('me')).today, '2026-03-29');

  time = new Date('2026-10-25T00:29:59Z');
  assert.equal((await planner.read('me')).today, '2026-10-24');
  time = new Date('2026-10-25T00:30:00Z');
  assert.equal((await planner.read('me')).today, '2026-10-25');
  time = new Date('2026-10-25T01:10:00Z');
  assert.equal((await planner.read('me')).today, '2026-10-25');
});

test('completed tasks expire at the configured planner-day boundary', async () => {
  const { repository } = await plannerOn();
  let instant = '2026-11-24T18:00:00Z';
  const planner = plannerService(repository, () => new Date(instant));
  const change = (command) => planner.change('me', command);
  const read = () => planner.read('me');
  const retention = (taskRetentionDays) => change({ action: 'saveSettings', settings: { taskRetentionDays } });
  await change({ action: 'clearExamples' });
  await change({ action: 'saveSettings', settings: { dayStart: '04:00' } });
  const task = async (title) => (await change({ action: 'save', kind: 'task', fields: { title, date: '' } })).tasks.at(-1);
  const complete = (entry, done) => change({ action: 'complete', kind: 'task', id: entry.id, done });
  const old = await task('Old');
  await complete(old, true);
  const goal = await change({ action: 'save', kind: 'goal', fields: { title: 'Goal', date: '', target: 1, progress: 1 } });
  const routine = await change({ action: 'save', kind: 'routine',
    fields: { title: 'Routine', start: '2026-11-24', unit: 'days' } });
  await change({ action: 'complete', kind: 'routine', id: routine.routines[0].id, occurrence: '2026-11-24', done: true });

  instant = '2026-11-25T18:00:00Z';
  const recent = await task('Recent');
  const open = await task('Open');
  await complete(recent, true);
  await complete(open, true);
  await complete(open, false);
  await planner.pruneCompletedTasks('me');
  assert.equal((await read()).tasks.length, 3);
  assert.equal((await read()).taskRetentionDays, 0);
  await assert.rejects(retention(1.5), { status: 400 });

  const enabled = await retention(1);
  assert.deepEqual(enabled.tasks.map(({ id }) => id), [recent.id, open.id]);
  instant = '2026-11-26T02:59:00Z';
  await planner.pruneCompletedTasks('me');
  assert.equal((await read()).revision, enabled.revision);
  instant = '2026-11-26T03:00:00Z';
  await planner.pruneCompletedTasks('me');
  const cleaned = await read();
  assert.deepEqual(cleaned.tasks.map(({ id }) => id), [open.id]);
  assert.equal(cleaned.goals[0].id, goal.goals[0].id);
  assert.equal(cleaned.routines[0].lastDone, '2026-11-24');

  await retention(0);
  await complete(open, true);
  instant = '2026-12-01T12:00:00Z';
  await planner.pruneCompletedTasks('me');
  assert.equal((await read()).tasks[0].id, open.id);
});

test('an entry can end its day at midnight while the planner day runs until 4:00', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-11-29T12:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'clearExamples' });
  await planner.change('me', { action: 'saveSettings', settings: { dayStart: '04:00', timeZone: 'UTC' } });
  const routine = (title, dayEnd) => planner.change('me', { action: 'save', kind: 'routine', fields: { title, start: '2026-11-29', every: 1, unit: 'days', dayEnd } });
  await routine('Planertag', '');
  let data = await routine('Bis Mitternacht', 'midnight');
  const task = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Heute bis 0 Uhr', date: '2026-11-29', dayEnd: 'midnight' } });
  const byTitle = (snapshot, title) => snapshot.routines.find((entry) => entry.title === title);
  assert.equal(byTitle(data, 'Bis Mitternacht').dayWindow, 'calendar');
  assert.equal(byTitle(data, 'Planertag').dayWindow, undefined);
  // 01:00: the planner day is still the 29th, the midnight routine already shows the 30th; the task of the 29th is overdue.
  time = new Date('2026-11-30T01:00:00Z');
  data = await planner.read('me');
  assert.equal(data.today, '2026-11-29');
  assert.equal(byTitle(data, 'Planertag').schedule.current, '2026-11-29');
  assert.equal(byTitle(data, 'Bis Mitternacht').schedule.current, '2026-11-30');
  assert.equal(data.tasks.find((entry) => entry.id === task.tasks[0].id).status, 'overdue');
  // Ticking it off at 01:00 counts for its own day, the 30th.
  data = await planner.change('me', { action: 'complete', kind: 'routine', id: byTitle(data, 'Bis Mitternacht').id, occurrence: '2026-11-30', done: true });
  assert.equal(byTitle(data, 'Bis Mitternacht').schedule.done, true);
  assert.equal(byTitle(data, 'Bis Mitternacht').schedule.completedOn, '2026-11-30');
  // The setting can be switched off again, and only "midnight" is accepted.
  data = await planner.change('me', { action: 'save', kind: 'routine', id: byTitle(data, 'Bis Mitternacht').id, fields: { title: 'Bis Mitternacht', start: '2026-11-29', every: 1, unit: 'days', dayEnd: '' } });
  assert.equal(byTitle(data, 'Bis Mitternacht').dayWindow, undefined);
  await assert.rejects(routine('Falsch', 'noon'), /day of this entry ends/);
});

test('the snapshot tells the calendar date for entries whose day ends at midnight', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-11-30T01:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'saveSettings', settings: { dayStart: '04:00', timeZone: 'UTC' } });
  const data = await planner.read('me');
  assert.equal(data.today, '2026-11-29');
  assert.equal(data.midnightToday, '2026-11-30');
  time = new Date('2026-11-30T05:00:00Z');
  const later = await planner.read('me');
  assert.equal(later.today, '2026-11-30');
  assert.equal(later.midnightToday, '2026-11-30');
});

test('weight and steps after midnight count for the new day unless the fitness day follows the planner day', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-11-30T01:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'clearExamples' });
  await planner.change('me', { action: 'saveSettings', settings: { dayStart: '04:00', timeZone: 'UTC' } });
  let data = await planner.change('me', { action: 'logSteps', steps: 900 });
  assert.equal(data.today, '2026-11-29');
  assert.equal(data.fitnessToday, '2026-11-30');
  assert.equal(data.fitness.steps['2026-11-30'], 900, 'by default the fitness day ends at midnight');
  data = await planner.change('me', { action: 'saveSettings', settings: { fitnessDayEnd: 'planner' } });
  assert.equal(data.fitnessToday, '2026-11-29');
  data = await planner.change('me', { action: 'logWeight', weight: 80 });
  assert.equal(data.fitness.weights['2026-11-29'], 80, 'with the planner day it still counts for the day before');
  await assert.rejects(planner.change('me', { action: 'saveSettings', settings: { fitnessDayEnd: 'noon' } }), { status: 400 });
});

test('a task or routine can run 0–24, 4–24 or 0–4 of the next night instead of the planner day', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-11-29T12:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'clearExamples' });
  await planner.change('me', { action: 'saveSettings', settings: { dayStart: '04:00', timeZone: 'UTC' } });
  const routine = (title, dayWindow) => planner.change('me', { action: 'save', kind: 'routine', fields: { title, start: '2026-11-28', every: 1, unit: 'days', dayWindow } });
  for (const window of ['planner', 'calendar', 'evening', 'night']) await routine(window, window);
  const byTitle = (snapshot, title) => snapshot.routines.find((entry) => entry.title === title);
  let data = await planner.read('me');
  assert.equal(byTitle(data, 'planner').dayWindow, undefined, 'the planner day needs no field');
  assert.equal(byTitle(data, 'night').dayWindow, 'night');
  // 01:00 on the 30th: the planner day is still the 29th.
  time = new Date('2026-11-30T01:00:00Z');
  data = await planner.read('me');
  assert.equal(byTitle(data, 'planner').today, '2026-11-29');
  assert.equal(byTitle(data, 'calendar').today, '2026-11-30');
  assert.equal(byTitle(data, 'evening').today, '2026-11-29');
  assert.equal(byTitle(data, 'evening').status, 'overdue', '4–24: the day ended at midnight');
  assert.equal(byTitle(data, 'night').today, '2026-11-29', '0–4: the open day before still runs until 4:00');
  assert.notEqual(byTitle(data, 'night').status, 'overdue');
  // Done for the 29th at 01:00, the night routine moves on to the 30th at once.
  data = await planner.change('me', { action: 'complete', kind: 'routine', id: byTitle(data, 'night').id, occurrence: '2026-11-29', done: true });
  assert.equal(byTitle(data, 'night').today, '2026-11-30');
  assert.equal(byTitle(data, 'night').schedule.current, '2026-11-30');
  // A task of the 29th in the night window is not overdue before 4:00; an evening task is.
  const task = (title, dayWindow) => planner.change('me', { action: 'save', kind: 'task', fields: { title, date: '2026-11-29', dayWindow } });
  await task('Nacht-Aufgabe', 'night');
  data = await task('Abend-Aufgabe', 'evening');
  assert.equal(data.tasks.find((entry) => entry.title === 'Nacht-Aufgabe').status, 'dueSoon');
  assert.equal(data.tasks.find((entry) => entry.title === 'Nacht-Aufgabe').today, '2026-11-29', 'an open night task of the day before still belongs to it until 4:00');
  assert.equal(data.tasks.find((entry) => entry.title === 'Abend-Aufgabe').status, 'overdue');
  await assert.rejects(routine('falsch', 'noon'), /day of this entry/);
});

test('the planner day follows the configured time zone', async () => {
  // 23:30 UTC is already the next day in Berlin, but still the same day in New York.
  const service = await settingsPlanner('2026-11-10T23:30:00Z');
  assert.equal((await service.read('me')).timeZone, 'Europe/Berlin');
  assert.equal((await service.read('me')).today, '2026-11-11');
  const changed = await service.change('me', { action: 'saveSettings', settings: { timeZone: 'America/New_York' } });
  assert.equal(changed.timeZone, 'America/New_York');
  assert.equal(changed.today, '2026-11-10');
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { timeZone: 'Mars/Base' } }), { status: 400 });
});
