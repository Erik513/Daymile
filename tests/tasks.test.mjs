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

test('a task checklist completes the task once every item is ticked', async () => {
  const planner = await setup();
  const fields = { title: 'Move house', date: '', checklist: [{ title: 'Pack boxes' }, { title: 'Register address' }] };
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields });
  assert.equal(task.checklist.length, 2);
  assert.equal(task.completedOn, null);
  const tick = async (item, done) => (await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: task.id, itemId: item.id, done })).tasks[0];
  assert.equal((await tick(task.checklist[0], true)).completedOn, null);
  const done = await tick(task.checklist[1], true);
  assert.equal(done.completedOn, '2026-12-01');
  assert.equal((await tick(task.checklist[0], false)).completedOn, null, 'unticking reopens the task');
  await assert.rejects(planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: true }), { status: 409 });
});

test('editing a checklist keeps ticked items and rejects mixing with an amount', async () => {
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
