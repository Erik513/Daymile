import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { plannerOn } from '../helpers/planner.mjs';

async function planner(day) {
  const { repository } = await plannerOn();
  const service = plannerService(repository, () => new Date(day + 'T12:00:00Z'));
  await service.change('me', { action: 'clearExamples' });
  return (command) => service.change('me', command);
}

const save = (change, kind, fields, id) => change({ action: 'save', kind, fields, ...(id ? { id } : {}) });

test('a task and a routine can say themselves from when they are due soon; empty follows the general setting', async () => {
  const change = await planner('2026-12-01');
  let data = await save(change, 'task', { title: 'Steuer', date: '2026-12-11' });
  assert.equal(data.tasks[0].status, 'open');
  data = await save(change, 'task', { title: 'Steuer', date: '2026-12-11', soonDays: '10' }, data.tasks[0].id);
  assert.equal(data.tasks[0].soonDays, 10);
  assert.equal(data.tasks[0].status, 'dueSoon');
  data = await save(change, 'task', { title: 'Steuer', date: '2026-12-11', soonDays: '' }, data.tasks[0].id);
  assert.equal(data.tasks[0].soonDays, undefined);
  assert.equal(data.tasks[0].status, 'open');

  // Once a week, on any day: by itself due soon two days before the week ends.
  data = await save(change, 'routine', { title: 'Putzen', start: '2026-12-01', every: 1, unit: 'weeks' });
  assert.equal(data.routines[0].status, 'open');
  data = await save(change, 'routine', { title: 'Putzen', start: '2026-12-01', every: 1, unit: 'weeks', soonDays: 6 }, data.routines[0].id);
  assert.equal(data.routines[0].status, 'dueSoon');
  // A change that does not mention it keeps it.
  data = await save(change, 'routine', { title: 'Putzen gründlich', start: '2026-12-01', every: 1, unit: 'weeks' }, data.routines[0].id);
  assert.equal(data.routines[0].soonDays, 6);
});

test('a task for one day warns ahead only with days of its own', async () => {
  const change = await planner('2026-12-01');
  let data = await save(change, 'task', { title: 'Konzert', date: '2026-12-05', onDay: true });
  assert.equal(data.tasks[0].status, 'open');
  data = await save(change, 'task', { title: 'Konzert', date: '2026-12-05', onDay: true, soonDays: 4 }, data.tasks[0].id);
  assert.equal(data.tasks[0].status, 'dueSoon');
  await assert.rejects(save(change, 'task', { title: 'Zu viel', date: '2026-12-05', soonDays: 400 }), /due soon|Bald fällig/);
});
