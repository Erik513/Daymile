import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { groupToday } from '../../src/model/planner/today.mjs';
import { plannerOn } from '../helpers/planner.mjs';

test('an entry whose tick is taken away stays on Today, also while it is still held as done', async () => {
  const { repository } = await plannerOn();
  const planner = plannerService(repository, () => new Date('2026-12-01T12:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Pack', date: '2026-12-01' } });
  let data = await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Train', every: 1, unit: 'days', start: '2026-12-01' } });
  const [task] = data.tasks;
  const [routine] = data.routines;
  await planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: true });
  const done = await planner.change('me', { action: 'complete', kind: 'routine', id: routine.id, occurrence: routine.schedule.current, done: true });
  const before = { task: done.tasks[0], routine: done.routines[0] };
  await planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: false });
  data = await planner.change('me', { action: 'complete', kind: 'routine', id: routine.id, occurrence: done.routines[0].schedule.current, done: false });
  for (const keepPlace of [false, true]) {
    const groups = groupToday(data, (kind) => before[kind], { keepPlace });
    assert.deepEqual(groups.now.map(({ entry }) => entry.title).sort(), ['Pack', 'Train']);
  }
  const redone = await planner.change('me', { action: 'complete', kind: 'task', id: task.id, done: true, completedOn: '2026-11-28' });
  assert.equal(redone.tasks[0].completedOn, '2026-11-28');
});
