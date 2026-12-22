/** Levels of goals and measured routines. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerOn, routineSetup } from '../helpers/planner.mjs';

test('a measured routine uses its active milestone target until the next occurrence', async () => {
  const { open, setDay } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Daily steps', start: '2026-10-23', every: 1, unit: 'days',
    measurement: { target: 10000, step: 1000, unit: 'steps' },
    milestones: [{ target: 6000, days: 2 }, { target: 8000 }] };
  const [routine] = (await planner.change('me', { action: 'save', kind: 'routine', fields })).routines;
  const read = async () => (await planner.read('me')).routines[0];
  const add = async (amount) => {
    const { schedule } = await read();
    return (await planner.change('me', { action: 'adjustRoutine', kind: 'routine', id: routine.id,
      occurrence: schedule.current, amount, direction: 1 })).routines[0];
  };

  assert.equal(routine.schedule.target, 6000000);
  assert.equal((await add(5999)).status, 'open');
  const first = await add(1);
  assert.equal(first.status, 'done');
  assert.deepEqual(first.schedule.activeMilestone, { index: 0, streak: 1 });
  assert.equal((await add(1000)).schedule.activeMilestone.streak, 1);
  setDay('2026-10-24');
  const second = await add(6000);
  assert.equal(second.milestones[0].reachedOn, '2026-10-24');
  assert.equal(second.schedule.target, 6000000);
  assert.equal(second.status, 'done');
  setDay('2026-10-25');
  const next = await read();
  assert.equal(next.schedule.target, 8000000);
  assert.equal(next.schedule.amount, 0);
  assert.equal(next.status, 'open');
  assert.equal((await add(8000)).status, 'done');
  setDay('2026-10-26');
  const final = await read();
  assert.equal(final.schedule.target, 10000000);
  assert.equal(final.schedule.activeMilestone, null);
  assert.equal(final.measurement.target, final.schedule.target);
});

test('routine milestone streaks follow selected occurrences and break when one is missed', async () => {
  const { open, setDay } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Scheduled practice', start: '2026-10-26', weekdays: [1, 3],
    measurement: { target: 60, step: 15, unit: 'min' }, milestones: [{ target: 30, days: 3 }] };
  const [routine] = (await planner.change('me', { action: 'save', kind: 'routine', fields })).routines;
  const complete = async (day) => {
    setDay(day);
    return (await planner.change('me', { action: 'adjustRoutine', kind: 'routine', id: routine.id,
      occurrence: day, amount: 30, direction: 1 })).routines[0].schedule.activeMilestone.streak;
  };
  assert.equal(await complete('2026-10-26'), 1);
  assert.equal(await complete('2026-10-28'), 2);
  assert.equal(await complete('2026-11-04'), 1);
});

test('undoing an earlier routine milestone also resets later ones and follows scheduled occurrences', async () => {
  const { create, run, setDay, routine } = await routineSetup('2026-10-26');
  await create({ title: 'Practice', start: '2026-10-26', weekdays: [1, 3],
    measurement: { target: 60, step: 15, unit: 'min' }, milestones: [{ target: 15, days: 2 }, { target: 30 }] });
  await run('adjustRoutine', { amount: 15, direction: 1 });
  setDay('2026-10-28');
  await run('adjustRoutine', { amount: 15, direction: 1 });
  setDay('2026-11-02');
  await run('adjustRoutine', { amount: 30, direction: 1 });
  const before = await routine();
  assert.ok(before.milestones.every(({ reachedOn }) => reachedOn));
  // Undo twice: the second milestone first, then the first one with its streak back to 1.
  await run('undoMilestone');
  const after = await run('undoMilestone');
  assert.deepEqual(after.milestones.map(({ reachedOn }) => reachedOn), [null, null]);
  assert.equal(after.milestones[0].streak, 1);
  assert.equal(after.milestones[0].lastQualifiedOn, '2026-10-26', 'the previous scheduled weekday, not the previous calendar day');
});

test('levels: a daily amount is raised and lowered by hand, today already counts with the new one', async () => {
  const { create, run, setDay, routine } = await routineSetup('2026-11-02');
  const { routineTargetOn } = await import('../../src/model/planner/routines/history.mjs');
  // Lowest level first: 6000, later 8000, the final target 10000. New levels are switched by hand (days 0).
  await create({ title: 'Walk', start: '2026-11-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'steps' }, milestones: [{ target: 6000, days: 0 }, { target: 8000, days: 0 }] });
  await run('adjustRoutine', { amount: 7000, direction: 1 });
  let walk = await routine();
  assert.equal(walk.schedule.target, 6000000);
  assert.equal(walk.schedule.done, true, '7000 meets the first level');
  setDay('2026-11-03');
  await run('adjustRoutine', { amount: 7000, direction: 1 });
  assert.equal((await routine()).milestones[0].reachedOn, null, 'a level switched by hand is not reached by counting');

  walk = await run('shiftLevel', { direction: 'up' });
  assert.equal(walk.schedule.target, 8000000, 'today uses the new level');
  assert.equal(walk.schedule.done, false, '7000 no longer meets it');
  assert.equal(routineTargetOn(walk, '2026-11-02'), 6000000, 'yesterday still counted with the old level');
  walk = await run('shiftLevel', { direction: 'up' });
  assert.equal(walk.schedule.target, 10000000, 'the final target');
  await assert.rejects(run('shiftLevel', { direction: 'up' }), { status: 409 }, 'no level above the final target');

  walk = await run('shiftLevel', { direction: 'down' });
  assert.equal(walk.schedule.target, 8000000);
  walk = await run('shiftLevel', { direction: 'down' });
  assert.equal(walk.schedule.target, 6000000);
  assert.equal(walk.schedule.done, true, 'back on the first level, 7000 counts again');
  await assert.rejects(run('shiftLevel', { direction: 'down' }), { status: 409 }, 'no level below the first');
});

test('levels: after switching by hand, levels that move on by themselves keep doing so', async () => {
  const { planner } = await routineSetup('2026-11-01');
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: {
    title: 'Run', date: '', progress: 0, target: 10, milestones: [{ target: 5, days: 3 }, { target: 8, days: 2 }]
  } });
  const shift = async (direction) => (await planner.change('me', { action: 'shiftLevel', kind: 'goal', id: goal.id, direction })).goals[0];
  const raised = await shift('up');
  assert.deepEqual(raised.milestones.map(({ days, reachedOn }) => [days, reachedOn]), [[3, '2026-10-31'], [2, null]]);
  assert.equal(raised.activeMilestone.index, 1, 'the second level is current');
  // The level still moves on by itself, so the goal follows its levels in turn, as before the switch.
  const counting = (await planner.change('me', { action: 'setGoalProgress', kind: 'goal', id: goal.id, progress: 10 })).goals[0];
  assert.equal(counting.status, 'open');
  assert.equal(counting.milestones[1].streak, 1);
  await assert.rejects(planner.change('me', { action: 'shiftLevel', kind: 'goal', id: goal.id, direction: 'sideways' }), { status: 400 });
});

test('levels: counting starts again on the level switched to by hand', async () => {
  const { create, run, setDay, routine } = await routineSetup('2026-11-02');
  await create({ title: 'Walk', start: '2026-11-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'steps' }, milestones: [{ target: 6000, days: 2 }, { target: 8000, days: 2 }] });
  await run('shiftLevel', { direction: 'up' });
  await run('adjustRoutine', { amount: 8000, direction: 1 });
  assert.equal((await routine()).milestones[1].reachedOn, null);
  setDay('2026-11-03');
  await run('adjustRoutine', { amount: 8000, direction: 1 });
  assert.equal((await routine()).milestones[1].reachedOn, '2026-11-03', 'two days in a row move on by themselves');
});

test('levels: switching back on the same day keeps the streak', async () => {
  const { create, run, setDay, routine } = await routineSetup('2026-11-02');
  await create({ title: 'Walk', start: '2026-11-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'steps' }, milestones: [{ target: 6000, days: 3 }, { target: 8000, days: 3 }] });
  await run('adjustRoutine', { amount: 7000, direction: 1 });
  setDay('2026-11-03');
  await run('adjustRoutine', { amount: 7000, direction: 1 });
  const before = (await routine()).milestones;
  await run('shiftLevel', { direction: 'up' });
  await run('shiftLevel', { direction: 'down' });
  assert.deepEqual((await routine()).milestones, before);
  assert.equal(before[0].streak, 2);
});

test('levels entered around the current target: easier and harder ones, sorted by themselves', async () => {
  const { planner, create, run, setDay, routine } = await routineSetup('2026-11-02');
  // The current daily amount is 10000; 8000 is easier, 12000 harder.
  let walk = await create({ title: 'Walk', start: '2026-11-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'steps' }, levels: [12000, 8000], levelDays: 0 });
  assert.equal(walk.measurement.target, 12000000, 'the hardest level is the final target');
  assert.deepEqual(walk.milestones.map(({ target, reachedOn }) => [target, reachedOn]), [[8000, '2026-11-01'], [10000, null]]);
  assert.equal(walk.schedule.target, 10000000, 'the entered target applies now');
  walk = await run('shiftLevel', { direction: 'up' });
  assert.equal(walk.schedule.target, 12000000);
  setDay('2026-11-03');
  walk = await run('shiftLevel', { direction: 'down' });
  walk = await run('shiftLevel', { direction: 'down' });
  assert.equal(walk.schedule.target, 8000000, 'down to the easiest level');
  // Saving again with another current target moves the levels along; only easier levels count as reached.
  await planner.change('me', { action: 'save', kind: 'routine', id: walk.id, fields: { title: 'Walk', start: '2026-11-01', every: 1, unit: 'days',
    measurement: { target: 6000, step: 500, unit: 'steps' }, levels: [8000, 10000, 12000], levelDays: 0 } });
  assert.equal((await routine()).schedule.target, 6000000, 'a new easiest level as the current one');
});

test('levels of a goal where less is better: a harder level is a lower value, the current one decides when it is reached', async () => {
  const { planner } = await routineSetup('2026-11-01');
  const save = async (fields, id) => (await planner.change('me', { action: 'save', kind: 'goal', id, fields: { title: 'Kcal', date: '', direction: 'decrease', startValue: 2200, ...fields } })).goals[0];
  let goal = await save({ progress: 2000, target: 1500, levels: [1400, 1600], levelDays: 0 });
  assert.equal(goal.target, 1400, 'the lowest value is the final target');
  assert.deepEqual(goal.milestones.map(({ target }) => target), [1600, 1500], 'from easy to hard');
  assert.equal(goal.currentTarget, 1500);
  goal = (await planner.change('me', { action: 'setGoalProgress', kind: 'goal', id: goal.id, progress: 1500 })).goals[0];
  assert.equal(goal.status, 'done', 'reaching the current target is enough; 1400 is there to raise it');
  goal = (await planner.change('me', { action: 'shiftLevel', kind: 'goal', id: goal.id, direction: 'up' })).goals[0];
  assert.equal(goal.currentTarget, 1400);
  assert.notEqual(goal.status, 'done', 'the harder level is open again');
  await assert.rejects(save({ progress: 2000, target: 1500, levels: [1500] }, goal.id), /eigenen Wert|own/);
});
