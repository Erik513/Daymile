import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { plannerOn } from '../helpers/planner.mjs';

test('a goal on the steps counts them from its start date', async () => {
  const { repository } = await plannerOn();
  const planner = plannerService(repository, () => new Date('2026-12-01T12:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  for (const [date, steps] of [['2026-11-20', 9000], ['2026-11-29', 4000], ['2026-12-01', 1000]]) {
    await planner.change('me', { action: 'logSteps', date, steps });
  }
  const fields = { title: 'Collect', direction: 'increase', progress: 0, target: 100000, start: '2026-11-25', date: '', fitnessSource: { type: 'steps', metric: 'total' } };
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields });
  assert.equal(goal.progress, 5000);
  const moved = await planner.change('me', { action: 'save', kind: 'goal', id: goal.id, fields: { ...fields, start: '2026-12-01' } });
  assert.equal(moved.goals[0].progress, 1000);

  // A value stored by an earlier version, with the days before the start in it, is put right when read.
  const stored = await repository.find('me');
  stored.content.goals[0].progress = 14000;
  await repository.update('me', stored.revision, stored.content);
  await planner.tidy('me');
  assert.equal((await planner.read('me')).goals[0].progress, 1000);
});
