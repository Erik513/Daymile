/** Tasks: steps, amounts, status, corrections and the agenda. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { applyChange } from '../../src/model/planner/commands.mjs';
import { groupToday } from '../../src/model/planner/today.mjs';
import { plannerOn, routineSetup, taskSetup } from '../helpers/planner.mjs';

test('measured tasks keep amounts across days and derive completion and status from the target', async () => {
  const { open, setDay } = await plannerOn();
  const desktop = open();
  const phone = open();
  await desktop.change('me', { action: 'clearExamples' });
  const taskFields = { title: 'Sort documents', date: '2026-10-23' };
  const { tasks: [task] } = await desktop.change('me', { action: 'save', kind: 'task', fields: {
    ...taskFields, measurement: { target: 5, step: 2, unit: 'boxes' }
  } });
  const adjust = { action: 'adjustTask', kind: 'task', id: task.id, amount: 2, direction: 1 };
  assert.equal((await desktop.change('me', adjust)).tasks[0].measurement.amount, 2000);
  await assert.rejects(phone.change('me', { action: 'complete', kind: 'task', id: task.id, done: true }),
    { status: 409 });

  setDay('2026-10-24');
  const pending = (await phone.read('me')).tasks[0];
  assert.equal(pending.measurement.amount, 2000);
  assert.equal(pending.status, 'overdue');
  const done = (await phone.change('me', { ...adjust, amount: 3 })).tasks[0];
  assert.equal(done.measurement.amount, 5000);
  assert.equal(done.completedOn, '2026-10-24');
  assert.equal(done.status, 'done');
  const corrected = (await desktop.change('me', { ...adjust, direction: -1, amount: 0.5 })).tasks[0];
  assert.equal(corrected.measurement.amount, 4500);
  assert.equal(corrected.completedOn, null);
  assert.equal(corrected.status, 'overdue');

  const edit = { action: 'save', kind: 'task', id: task.id, fields: taskFields };
  const retained = (await desktop.change('me', edit)).tasks[0];
  assert.equal(retained.measurement.amount, 4500);
  const adjustedTarget = (await desktop.change('me', {
    ...edit, fields: { ...taskFields, measurement: { target: 4, step: 1, unit: 'boxes' } }
  })).tasks[0];
  assert.equal(adjustedTarget.status, 'done');
  assert.equal(adjustedTarget.measurement.amount, 4500);
});

test('dated status turns due soon some days before and overdue at the deadline without a write', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-11-29T07:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Train', start: '2026-11-29', startTime: '08:00', date: '2026-12-03', dueTime: '16:00' };
  const { tasks: [task], revision } = await planner.change('me', { action: 'save', kind: 'task', fields });
  // Two days before the due date (the default) the task turns "due soon", after its time it is overdue.
  assert.equal(task.status, 'open');
  assert.equal((await planner.read('me')).dueSoonDays, 2);
  time = new Date('2026-11-30T22:59:59Z'); // 23:59:59 in Berlin
  assert.equal((await planner.read('me')).tasks[0].status, 'open');
  time = new Date('2026-11-30T23:00:00Z'); // midnight in Berlin
  const soon = await planner.read('me');
  assert.equal(soon.tasks[0].status, 'dueSoon');
  assert.equal(soon.revision, revision);
  time = new Date('2026-12-03T15:00:00Z');
  assert.equal((await planner.read('me')).tasks[0].status, 'overdue');
  const completed = await planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: true });
  assert.equal(completed.tasks[0].status, 'done');
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'task', fields: { ...fields, date: '2026-11-29', dueTime: '07:00' }
  }), { status: 400 });
});

test('the days for "due soon" apply to goals and support open-ended entries', async () => {
  const { repository } = await plannerOn();
  const planner = plannerService(repository, () => new Date('2026-11-29T11:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  const goal = { title: 'Read', start: '2026-11-29', startTime: '08:00', date: '2026-12-09',
    dueTime: '16:00', target: 10, progress: 0 };
  const created = await planner.change('me', { action: 'save', kind: 'goal', fields: goal });
  assert.equal(created.goals[0].status, 'open');
  const early = await planner.change('me', { action: 'saveSettings', settings: { dueSoonDays: 10 } });
  assert.equal(early.goals[0].status, 'dueSoon', 'ten days before the date');
  await planner.change('me', { action: 'saveSettings', settings: { dueSoonDays: 2 } });
  const sameDay = await planner.change('me', { action: 'saveSettings', settings: { dueSoonDays: 0 } });
  assert.equal(sameDay.goals[0].status, 'open', 'with 0 days it waits for the day itself');
  assert.equal(sameDay.dueSoonDays, 0);
  const done = await planner.change('me', { action: 'setGoalProgress', kind: 'goal', id: created.goals[0].id, progress: 10 });
  assert.equal(done.goals[0].status, 'done');
  const noDeadline = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Research', date: '' } });
  assert.equal(noDeadline.tasks[0].status, 'open');
  await assert.rejects(planner.change('me', { action: 'saveSettings', settings: { dueSoonDays: 31 } }), { status: 400 });
  await assert.rejects(planner.change('me', { action: 'saveSettings', settings: { dueSoon: 25 } }), { status: 400 });
});

test('tasks and goals can be postponed by days', async () => {
  const { planner } = await routineSetup('2026-11-01');
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task',
    fields: { title: 'Call', date: '2026-11-03', start: '2026-11-01' } });
  const { tasks: [moved] } = await planner.change('me', { action: 'postpone', kind: 'task', id: task.id, days: 7 });
  assert.equal(moved.date, '2026-11-10');
  assert.equal(moved.start, '2026-11-08');
  const { tasks: [undated] } = await planner.change('me', { action: 'save', kind: 'task', id: task.id,
    fields: { title: 'Call', date: '' } });
  await assert.rejects(planner.change('me', { action: 'postpone', kind: 'task', id: undated.id, days: 1 }), { status: 400 });
});

test('the agenda lists what is due on each of the next seven days', async () => {
  // Tuesday 2026-12-01.
  const { planner } = await routineSetup('2026-12-01');
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Dentist', date: '2026-12-03' } });
  await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Gym', start: '2026-12-01', weekdays: [2, 4] } });
  await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Plants', start: '2026-12-01', every: 3, unit: 'days', due: 'start' } });
  const { agenda, tasks, routines } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Paused', start: '2026-12-01', every: 1, unit: 'days', pauses: [{ from: '2026-12-02', to: '2026-12-05' }] } });
  assert.equal(agenda.length, 7);
  const titles = (day) => [...day.tasks.map((id) => tasks.find((t) => t.id === id).title), ...day.routines.map((id) => routines.find((r) => r.id === id).title)];
  assert.deepEqual(titles(agenda[0]), ['Gym', 'Plants', 'Paused']);
  assert.deepEqual(titles(agenda[1]), [], 'Wednesday: nothing, the daily routine is paused');
  assert.deepEqual(titles(agenda[2]), ['Dentist', 'Gym']);
  assert.deepEqual(titles(agenda[3]), ['Plants']);
  assert.deepEqual(titles(agenda[5]), ['Paused'], 'back after the pause on Sunday');
});

test('forgotten days can be added or corrected later', () => {
  const state = { tasks: [{ id: 't', title: 'T', completedOn: null }], goals: [{ id: 'g', title: 'G', progress: 5, log: {} }],
    routines: [{ id: 'r', title: 'R', start: '2026-01-01', every: 1, unit: 'days' }], categories: [], events: [] };
  const run = (command) => applyChange(state, command, { today: '2026-01-10' });
  run({ action: 'setPast', kind: 'task', id: 't', date: '2026-01-08' });
  assert.equal(state.tasks[0].completedOn, '2026-01-08');
  run({ action: 'setPast', kind: 'routine', id: 'r', date: '2026-01-07', value: true });
  assert.deepEqual([state.routines[0].log['2026-01-07'], state.routines[0].lastDone], [1, '2026-01-07']);
  run({ action: 'setPast', kind: 'routine', id: 'r', date: '2026-01-07', value: false });
  assert.deepEqual([state.routines[0].log['2026-01-07'], state.routines[0].lastDone], [undefined, null]);
  run({ action: 'setPast', kind: 'goal', id: 'g', date: '2026-01-09', value: 8 });
  assert.equal(state.goals[0].progress, 8);
  assert.throws(() => run({ action: 'setPast', kind: 'routine', id: 'r', date: '2026-01-10', value: true }));
});

test('steps come before the task: ticking them keeps the task open, the task is ticked on its own', async () => {
  const planner = await taskSetup();
  const fields = { title: 'Hang up the laundry', date: '2026-12-02', checklist: [{ title: 'Start the washing machine' }, { title: 'Fold the dry laundry' }] };
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields });
  assert.equal(task.checklist.length, 2);
  assert.equal(task.completedOn, null);
  const tick = async (item, done) => (await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: task.id, itemId: item.id, done })).tasks[0];
  assert.equal((await tick(task.checklist[0], true)).completedOn, null);
  const prepared = await tick(task.checklist[1], true);
  assert.equal(prepared.completedOn, null, 'all steps done, the task itself is still open');
  const { tasks: [done] } = await planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: true });
  assert.equal(done.completedOn, '2026-12-01');
  assert.equal((await tick(task.checklist[0], false)).completedOn, '2026-12-01', 'unticking a step leaves the task done');
  const { tasks: [reopened] } = await planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: false });
  assert.equal(reopened.completedOn, null);
  assert.deepEqual(reopened.checklist.map(({ done: stepDone }) => stepDone), [false, true]);
});

test('editing steps keeps ticked ones and rejects mixing with an amount', async () => {
  const planner = await taskSetup();
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: {
    title: 'Trip', date: '', checklist: [{ title: 'Passport' }, { title: 'Tickets' }] } });
  await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: task.id, itemId: task.checklist[0].id, done: true });
  const { tasks: [edited] } = await planner.change('me', { action: 'save', kind: 'task', id: task.id, fields: {
    title: 'Trip', date: '', checklist: [{ id: task.checklist[0].id, title: 'Passport' }, { title: 'Charger' }] } });
  assert.deepEqual(edited.checklist.map(({ title, done }) => [title, done]), [['Passport', true], ['Charger', false]]);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'task', fields: { title: 'x', date: '',
    checklist: [{ title: 'a' }], measurement: { target: 2, step: 1, unit: '' } } }), { status: 400 });
  await assert.rejects(planner.change('me', { action: 'save', kind: 'task', fields: { title: 'x', date: '', checklist: [{ title: ' ' }] } }), { status: 400 });
});

test('a task only for one day is not announced before it, is due that day and overdue afterwards', async () => {
  const { open, setDay } = await plannerOn();
  const planner = open();
  setDay('2026-10-19');
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Call the health insurance', date: '2026-10-21', start: '', onDay: true };
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields });
  assert.deepEqual([task.onDay, task.start, task.status], [true, '', 'open'], 'no run-up: not due soon two days before');
  setDay('2026-10-21');
  assert.equal(groupToday(await planner.read('me')).now.length, 1);
  setDay('2026-10-22');
  assert.equal((await planner.read('me')).tasks[0].status, 'overdue', 'a missed day is not lost');
  // Changed back to "by that day" it warns ahead again.
  setDay('2026-10-19');
  const changed = await planner.change('me', { action: 'save', kind: 'task', id: task.id, fields: { ...fields, onDay: false } });
  assert.deepEqual([changed.tasks[0].onDay, changed.tasks[0].status], [undefined, 'dueSoon']);
});

test('a task for one day can have a window of time', async () => {
  const { open, setDay } = await plannerOn();
  const planner = open();
  setDay('2026-10-19');
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Call the office', date: '2026-10-21', onDay: true, startTime: '09:00', dueTime: '12:00' };
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields });
  assert.deepEqual([task.startTime, task.dueTime, task.start], ['09:00', '12:00', '']);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'task', fields: { ...fields, startTime: '13:00' } }), /after the “from”/);
});

test('ticked entries can keep their place on Today', () => {
  const task = (id, completedOn) => ({ id, title: id, date: '2026-12-22', completedOn, important: false, status: completedOn ? 'done' : 'open', dueTime: '' });
  const data = { today: '2026-12-22', tasks: [task('a', null), task('b', '2026-12-22'), task('c', null)], routines: [] };
  assert.deepEqual(groupToday(data).now.map(({ entry }) => entry.id), ['a', 'c']);
  const kept = groupToday(data, undefined, { keepPlace: true });
  assert.deepEqual(kept.now.map(({ entry }) => entry.id), ['a', 'b', 'c']);
  assert.deepEqual([kept.done.length, kept.remaining, kept.total], [0, 2, 3]);
});

test('a task can be for a range of days: due soon once it has begun, overdue after the last day', async () => {
  const { repository } = await plannerOn();
  let time = new Date('2026-10-18T10:00:00Z');
  const planner = plannerService(repository, () => time);
  const fields = { title: 'Return the form', onDay: true, start: '2026-10-19', date: '2026-10-23', startTime: '14:00', dueTime: '10:00' };
  const { tasks } = await planner.change('me', { action: 'save', kind: 'task', fields });
  const read = async (iso) => { time = new Date(iso); return (await planner.read('me')).tasks.at(-1).status; };
  assert.equal(tasks.at(-1).status, 'open');
  assert.equal(await read('2026-10-19T11:00:00Z'), 'open');
  assert.equal(await read('2026-10-19T12:30:00Z'), 'dueSoon');
  assert.equal(await read('2026-10-23T09:00:00Z'), 'overdue');
  const same = await planner.change('me', { action: 'save', kind: 'task', fields: { ...fields, start: '2026-10-23', startTime: '08:00' } });
  assert.equal(same.tasks.at(-1).start, '', 'a range of one day is that day');
});

