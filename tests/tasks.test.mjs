import { applyChange } from '../src/model/commands.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../src/data/browser-repository.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { memoryStorage } from './memory-storage.mjs';

async function setup(day = '2026-12-01') {
  const planner = plannerService(browserRepository(memoryStorage()), () => new Date(day + 'T12:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  return planner;
}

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
  const planner = await setup();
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
  const planner = await setup();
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

test('entries can be marked important in the editor or with a quick toggle', async () => {
  const planner = await setup();
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Tax return', date: '', important: true } });
  assert.equal(task.important, true);
  const { tasks: [kept] } = await planner.change('me', { action: 'save', kind: 'task', id: task.id, fields: { title: 'Tax return', date: '' } });
  assert.equal(kept.important, true, 'editing without the field keeps the flag');
  const { tasks: [cleared] } = await planner.change('me', { action: 'setImportant', kind: 'task', id: task.id, important: false });
  assert.equal(Object.hasOwn(cleared, 'important'), false);
  const { routines: [routine] } = await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Pills', start: '2026-12-01', every: 1, unit: 'days' } });
  assert.equal((await planner.change('me', { action: 'setImportant', kind: 'routine', id: routine.id, important: true })).routines[0].important, true);
  await assert.rejects(planner.change('me', { action: 'setImportant', kind: 'routine', id: routine.id, important: 'yes' }), { status: 400 });
});

test('duplicating copies settings but not progress', async () => {
  const planner = await setup();
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: {
    title: 'Pack', date: '2026-12-05', important: true, checklist: [{ title: 'Shirts' }, { title: 'Shoes' }] } });
  await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: task.id, itemId: task.checklist[0].id, done: true });
  const { tasks } = await planner.change('me', { action: 'duplicate', kind: 'task', id: task.id, title: 'Pack (copy)' });
  const [original, copy] = tasks;
  assert.equal(copy.title, 'Pack (copy)');
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.date, '2026-12-05');
  assert.equal(copy.important, true);
  assert.deepEqual(copy.checklist.map(({ title, done }) => [title, done]), [['Shirts', false], ['Shoes', false]]);
  assert.notEqual(copy.checklist[0].id, original.checklist[0].id);

  const { routines: [routine] } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Run', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' }, milestones: [{ target: 3 }] } });
  await planner.change('me', { action: 'adjustRoutine', kind: 'routine', id: routine.id, occurrence: '2026-12-01', amount: 5, direction: 1 });
  const { routines: [, routineCopy] } = await planner.change('me', { action: 'duplicate', kind: 'routine', id: routine.id });
  assert.equal(routineCopy.schedule.done, false);
  assert.equal(routineCopy.schedule.amount, 0);
  assert.equal(routineCopy.milestones[0].reachedOn, null);

  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { title: 'Weight', date: '', direction: 'decrease', progress: 85, startValue: 90, target: 80 } });
  const { goals: [, goalCopy] } = await planner.change('me', { action: 'duplicate', kind: 'goal', id: goal.id });
  assert.equal(goalCopy.progress, 90, 'a decreasing goal restarts at its start value');
});

test('each entry type holds up to 1000 entries', async () => {
  const planner = await setup();
  // Fill the list up to the limit through the normal save command.
  for (let i = 0; i < 1000; i++) {
    await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Task ' + i, date: '' } });
  }
  const { tasks } = await planner.read('me');
  assert.equal(tasks.length, 1000);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'task', fields: { title: 'One too many', date: '' } }), { status: 400 });
  await assert.rejects(planner.change('me', { action: 'duplicate', kind: 'task', id: tasks[0].id }), { status: 400 });
});

test('a deleted entry can be restored at its old position with its progress and links', async () => {
  const planner = await setup();
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'First', date: '' } });
  const { tasks } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Second', date: '',
    checklist: [{ title: 'a' }, { title: 'b' }] } });
  const second = tasks[1];
  await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: second.id, itemId: second.checklist[0].id, done: true });
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Third', date: '' } });
  const stored = ({ status, ...task }) => task;
  const before = (await planner.read('me')).tasks;
  await planner.change('me', { action: 'delete', kind: 'task', id: second.id });
  const { tasks: restored } = await planner.change('me', { action: 'restoreEntry', kind: 'task', entry: stored(before[1]), index: 1 });
  assert.deepEqual(restored.map(({ title }) => title), ['First', 'Second', 'Third']);
  assert.equal(restored[1].checklist[0].done, true, 'progress comes back');
  const { tasks: again } = await planner.change('me', { action: 'restoreEntry', kind: 'task', entry: stored(before[1]), index: 1 });
  assert.equal(again.length, 3, 'restoring twice does not duplicate');
  await assert.rejects(planner.change('me', { action: 'restoreEntry', kind: 'task', entry: { id: 'x' } }), { status: 400 });

  const { routines: [run] } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Run', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' } } });
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { title: 'Distance', date: '', progress: 0, target: 100, linkedRoutineId: run.id } });
  const { status, schedule, ...storedRun } = (await planner.read('me')).routines[0];
  await planner.change('me', { action: 'delete', kind: 'routine', id: run.id });
  const { goals } = await planner.change('me', { action: 'restoreEntry', kind: 'routine', entry: storedRun, index: 0, linkedGoals: [goal.id] });
  assert.equal(goals[0].linkedRoutineId, run.id, 'the goal follows the restored routine again');
});

test('entries can be moved before or after another entry', async () => {
  const planner = await setup();
  for (const title of ['A', 'B', 'C']) await planner.change('me', { action: 'save', kind: 'task', fields: { title, date: '' } });
  const ids = Object.fromEntries((await planner.read('me')).tasks.map(({ id, title }) => [title, id]));
  const order = async (command) => (await planner.change('me', { action: 'reorder', kind: 'task', ...command })).tasks.map(({ title }) => title);
  assert.deepEqual(await order({ id: ids.C, targetId: ids.A, place: 'before' }), ['C', 'A', 'B']);
  assert.deepEqual(await order({ id: ids.C, targetId: ids.B, place: 'after' }), ['A', 'B', 'C']);
  await assert.rejects(planner.change('me', { action: 'reorder', kind: 'task', id: ids.A, targetId: ids.A, place: 'after' }), { status: 400 });
  await assert.rejects(planner.change('me', { action: 'reorder', kind: 'task', id: ids.A, targetId: ids.B, place: 'sideways' }), { status: 400 });
});
