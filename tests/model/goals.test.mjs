/** Goals: progress, milestones and history. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerOn, routineSetup } from '../helpers/planner.mjs';

test('a goal can be created, progressed, edited, and removed', async () => {
  const { open } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Bücher lesen', date: '', target: 3, progress: 0, unit: 'Bücher' };
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields });
  const { goals: [increased] } = await planner.change('me', { action: 'adjustGoal', kind: 'goal', id: goal.id, direction: 1 });
  assert.equal(increased.progress, 1);
  const { goals: [fromDetails] } = await planner.change('me', {
    action: 'setGoalProgress', kind: 'goal', id: goal.id, progress: 3
  });
  assert.equal(fromDetails.progress, 3);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'goal', id: goal.id,
    fields: { ...fields, progress: 100000001 } }), { status: 400 });
  const { goals: [edited] } = await planner.change('me', { action: 'save', kind: 'goal', id: goal.id,
    fields: { ...fields, progress: 2 } });
  assert.equal(edited.progress, 2);
  const { goals } = await planner.change('me', { action: 'delete', kind: 'goal', id: goal.id });
  assert.deepEqual(goals, []);
});

test('decreasing decimal goals retain their baseline and reopen if the current value rises again', async () => {
  const { open } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Weight goal', direction: 'decrease', target: 80, progress: 84.5, unit: 'kg', date: '' };
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields });
  assert.equal(goal.startValue, 84.5);
  assert.equal(goal.ratio, 0);
  assert.equal(goal.status, 'open');
  const record = async (progress) => (await planner.change('me', {
    action: 'setGoalProgress', kind: 'goal', id: goal.id, progress
  })).goals[0];
  const halfway = await record(82.25);
  assert.equal(halfway.progress, 82.25);
  assert.equal(halfway.startValue, 84.5);
  assert.equal(halfway.ratio, 0.5);
  const reached = await record(79.875);
  assert.equal(reached.status, 'done');
  assert.equal(reached.ratio, 1);
  assert.equal((await record(80.25)).status, 'open');
  await assert.rejects(record(80.0005), { status: 400 });
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'goal', fields: { ...fields, startValue: 79.5 }
  }), { status: 400 });
});

test('quick goal changes use the saved decimal step in either direction', async () => {
  const { open } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Weight', date: '', direction: 'decrease', target: 84, progress: 84.5 };
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { ...fields, step: 0.25 } });
  const adjust = async (direction) => (await planner.change('me', {
    action: 'adjustGoal', kind: 'goal', id: goal.id, direction
  })).goals[0];
  await Promise.all([adjust(-1), adjust(-1)]);
  const [reached] = (await planner.read('me')).goals;
  assert.equal(reached.progress, 84);
  assert.equal(reached.status, 'done');
  const reopened = await adjust(1);
  assert.equal(reopened.progress, 84.25);
  assert.equal(reopened.status, 'open');
  const { goals: [edited] } = await planner.change('me', { action: 'save', kind: 'goal', id: goal.id, fields });
  assert.equal(edited.step, 0.25);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'goal', id: goal.id,
    fields: { ...fields, step: 0 } }), { status: 400 });
});

test('goal milestones count consecutive planner days and unlock in order', async () => {
  const { open, setDay } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Daily steps', date: '', target: 10000, progress: 5500, step: 500,
    milestones: [{ target: 6000, days: 3 }, { target: 8000, days: 1 }] };
  const [goal] = (await planner.change('me', { action: 'save', kind: 'goal', fields })).goals;
  const finish = async (command) => (await planner.change('me', { kind: 'goal', id: goal.id, ...command })).goals[0];
  const record = (progress) => finish({ action: 'setGoalProgress', progress });
  const read = async () => (await planner.read('me')).goals[0];
  assert.deepEqual(goal.activeMilestone, { index: 0, streak: 0 });
  assert.equal((await finish({ action: 'adjustGoal', direction: 1 })).activeMilestone.streak, 1);
  assert.equal((await record(6200)).activeMilestone.streak, 1);
  assert.equal((await record(5800)).activeMilestone.streak, 0);
  assert.equal((await record(7000)).activeMilestone.streak, 1);
  setDay('2026-10-24');
  assert.equal((await record(10000)).status, 'open');
  assert.equal((await read()).activeMilestone.streak, 2);
  setDay('2026-10-26');
  assert.equal((await read()).activeMilestone.streak, 0);
  await record(6000);
  setDay('2026-10-27');
  await record(6000);
  setDay('2026-10-28');
  const first = await record(6000);
  assert.equal(first.milestones[0].reachedOn, '2026-10-28');
  assert.deepEqual(first.activeMilestone, { index: 1, streak: 0 });
  assert.equal((await record(8000)).activeMilestone, null);
  assert.equal((await record(10000)).status, 'done');

  const edited = await finish({ action: 'save', fields: { ...fields, progress: 10000,
    milestones: [...fields.milestones.slice(0, 1), { target: 8500, days: 2 }] } });
  assert.equal(edited.milestones[0].reachedOn, '2026-10-28');
  assert.deepEqual(edited.activeMilestone, { index: 1, streak: 0 });
  assert.equal(edited.status, 'open');
});

test('decreasing goals require milestones from the start value toward the final target', async () => {
  const { open } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Weight', date: '', direction: 'decrease', startValue: 90, progress: 87, target: 80 };
  const save = (milestones) => planner.change('me', { action: 'save', kind: 'goal', fields: { ...fields, milestones } });
  await assert.rejects(save([{ target: 83 }, { target: 85 }]), { status: 400 });
  await assert.rejects(save([{ target: 80 }]), { status: 400 });
  const { goals: [goal] } = await save([{ target: 85.5 }, { target: 82.5 }]);
  const { goals: [after] } = await planner.change('me', {
    action: 'setGoalProgress', kind: 'goal', id: goal.id, progress: 85.5
  });
  assert.equal(after.milestones[0].reachedOn, '2026-10-23');
  assert.deepEqual(after.activeMilestone, { index: 1, streak: 0 });
});

test('increasing decimal goals preserve a current value beyond the target', async () => {
  const { open } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const { goals: [goal] } = await planner.change('me', {
    action: 'save', kind: 'goal', fields: { title: 'Distance', date: '', target: 2.5, progress: 3.25, unit: 'km' }
  });
  assert.equal(goal.direction, 'increase');
  assert.equal(goal.status, 'done');
  const { goals: [kept] } = await planner.change('me', {
    action: 'save', kind: 'goal', id: goal.id, fields: { title: 'Distance', date: '', target: 2.5, progress: 3.25, unit: 'km' }
  });
  assert.equal(kept.progress, 3.25);
});

test('a reached goal milestone can be taken back by one day', async () => {
  const { planner, setDay } = await routineSetup('2026-11-01');
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: {
    title: 'Steps', date: '', progress: 0, target: 10000, milestones: [{ target: 6000, days: 2 }, { target: 8000 }]
  } });
  const log = async (progress) => (await planner.change('me', { action: 'setGoalProgress', kind: 'goal', id: goal.id, progress })).goals[0];
  await log(6000);
  setDay('2026-11-02');
  assert.equal((await log(6500)).milestones[0].reachedOn, '2026-11-02');
  setDay('2026-11-03');
  const both = await log(8000);
  assert.equal(both.milestones[1].reachedOn, '2026-11-03');

  const undo = async () => (await planner.change('me', { action: 'undoMilestone', kind: 'goal', id: goal.id })).goals[0];
  const second = await undo();
  assert.equal(second.milestones[1].reachedOn, null, 'the last reached milestone opens again');
  assert.equal(second.milestones[0].reachedOn, '2026-11-02', 'earlier milestones stay');
  const first = await undo();
  assert.deepEqual(first.milestones[0], { target: 6000, days: 2, streak: 1, lastQualifiedOn: '2026-11-01', reachedOn: null });
  assert.equal(first.status, 'open');
  await assert.rejects(undo(), { status: 409 }, 'nothing left to undo');
});

test('a goal can take its progress from a measured routine', async () => {
  const { planner, setDay } = await routineSetup('2026-12-01');
  const { routines: [run] } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Run', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' } } });
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: {
    title: '100 km', date: '', progress: 10, target: 100, linkedRoutineId: run.id } });
  assert.equal(goal.linkedRoutineId, run.id);
  const log = (amount, direction = 1, occurrence = '2026-12-01') => planner.change('me', { action: 'adjustRoutine', kind: 'routine', id: run.id, occurrence, amount, direction });
  assert.equal((await log(5.5)).goals[0].progress, 15.5);
  assert.equal((await log(1, -1)).goals[0].progress, 14.5, 'subtracting on the routine lowers the goal');
  setDay('2026-12-02');
  assert.equal((await log(3, 1, '2026-12-02')).goals[0].progress, 17.5, 'a new occurrence adds again');

  await assert.rejects(planner.change('me', { action: 'save', kind: 'goal', fields: {
    title: 'Weight', date: '', direction: 'decrease', progress: 90, target: 80, linkedRoutineId: run.id } }), { status: 400 });
  const plain = (await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Plain', start: '2026-12-01', every: 1, unit: 'days' } })).routines.at(-1);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'goal', fields: {
    title: 'x', date: '', progress: 0, target: 1, linkedRoutineId: plain.id } }), { status: 400 });

  const { goals: [unlinked] } = await planner.change('me', { action: 'delete', kind: 'routine', id: run.id });
  assert.equal(Object.hasOwn(unlinked, 'linkedRoutineId'), false);
  assert.equal(unlinked.progress, 17.5, 'progress stays when the routine is deleted');
});

test('goals log their value per day', async () => {
  const { planner, setDay } = await routineSetup('2026-12-01');
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { title: 'Books', date: '', progress: 2, target: 12 } });
  assert.deepEqual(goal.log, { '2026-12-01': 2 });
  await planner.change('me', { action: 'adjustGoal', kind: 'goal', id: goal.id, direction: 1 });
  setDay('2026-12-05');
  const { goals: [later] } = await planner.change('me', { action: 'setGoalProgress', kind: 'goal', id: goal.id, progress: 5 });
  assert.deepEqual(later.log, { '2026-12-01': 3, '2026-12-05': 5 });
  const { goals: [edited] } = await planner.change('me', { action: 'save', kind: 'goal', id: goal.id, fields: { title: 'Books!', date: '', progress: 5, target: 12 } });
  assert.deepEqual(edited.log, later.log, 'editing without a new value keeps the log');
});
