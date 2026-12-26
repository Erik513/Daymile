import assert from 'node:assert/strict';
import test from 'node:test';
import { pastDay } from '../../src/model/planner/past-day.mjs';
import { applyChange } from '../../src/model/planner/commands.mjs';
import { routineSchedule } from '../../src/model/planner/routines/schedule.mjs';

const today = '2026-12-10';
const state = () => ({ categories: [], goals: [], routines: [
  { id: 'daily', title: 'Daily', start: '2026-12-01', repeat: 'fixed', every: 1, unit: 'days', lastDone: null },
  { id: 'week', title: 'Week', start: '2026-12-03', repeat: 'fixed', every: 1, unit: 'weeks', lastDone: null },
  { id: 'after', title: 'After', start: '2026-12-01', repeat: 'afterCompletion', every: 3, unit: 'days', lastDone: null }
], tasks: [{ id: 'open', title: 'Open', date: '2026-12-08', completedOn: null }, { id: 'later', title: 'Later', date: '2026-12-20', completedOn: null }] });

test('a day that is over lists what was due then, and ticking it off counts for that day', () => {
  const data = { ...state(), today };
  data.routines.forEach((routine) => { routine.schedule = routineSchedule(routine, today); });
  const day = pastDay(data, '2026-12-09');
  assert.deepEqual(day.routines.map(({ routine, occurrence }) => [routine.id, occurrence]), [['daily', '2026-12-09'], ['week', '2026-12-03'], ['after', '2026-12-01']]);
  assert.deepEqual(day.tasks.map(({ task }) => task.id), ['open']);

  const workspace = state();
  for (const [kind, id, date] of [['routine', 'daily', '2026-12-09'], ['routine', 'after', '2026-12-09'], ['task', 'open', '2026-12-09']]) {
    applyChange(workspace, { action: 'setPast', kind, id, date, value: true }, { today, calendar: {} });
  }
  const [daily, , after] = workspace.routines;
  assert.equal(daily.log['2026-12-09'], 1);
  // Counted from the day it was done: not due again before three days have passed.
  assert.equal(after.completedOn, '2026-12-09');
  assert.equal(routineSchedule(after, today).done, false);
  assert.equal(routineSchedule(after, today).dueOn, '2026-12-12');
  assert.equal(workspace.tasks[0].completedOn, '2026-12-09');
});

test('an amount added for a past day counts as typed, and finishes the task only with the target reached', () => {
  const workspace = state();
  workspace.tasks[0].measurement = { amount: 0, target: 2000, step: 500, unit: 'L' };
  const set = (value) => applyChange(workspace, { action: 'setPast', kind: 'task', id: 'open', date: '2026-12-09', value }, { today, calendar: {} });
  set(1.4);
  assert.deepEqual([workspace.tasks[0].measurement.amount, workspace.tasks[0].completedOn], [1400, null]);
  set(2);
  assert.equal(workspace.tasks[0].completedOn, '2026-12-09');
});

test('what was not due yet is listed apart and can be recorded for the day it was done', () => {
  const view = (workspace) => ({ ...workspace, today, routines: workspace.routines.map((routine) => ({ ...routine, schedule: routineSchedule(routine, today) })) });
  const workspace = state();
  workspace.routines[1].every = 2;
  workspace.routines[2] = { id: 'after', title: 'After', start: '2026-12-01', repeat: 'afterCompletion', every: 2, unit: 'weeks', lastDone: '2026-12-01', completedOn: '2026-12-01' };
  let day = pastDay(view(workspace), '2026-12-08');
  assert.deepEqual(day.early.routines.map(({ routine, record, done }) => [routine.id, record, done]), [['week', '2026-12-03', false], ['after', '2026-12-08', false]]);
  assert.deepEqual(day.early.tasks.map(({ task }) => task.id), ['later']);

  for (const { routine, record } of day.early.routines) {
    applyChange(workspace, { action: 'setPast', kind: 'routine', id: routine.id, date: record, on: '2026-12-08', value: true }, { today, calendar: {} });
  }
  const [, week, after] = workspace.routines;
  assert.equal(routineSchedule(week, today).done, true);
  assert.equal(routineSchedule(week, today).completedOn, '2026-12-08');
  // The two weeks start again with the day after it was done.
  assert.equal(routineSchedule(after, today).dueOn, '2026-12-22');
  day = pastDay(view(workspace), '2026-12-08');
  assert.deepEqual(day.routines.map(({ routine, done }) => [routine.id, done]), [['daily', false], ['after', true]]);
  assert.deepEqual(day.early.routines.map(({ routine, done }) => [routine.id, done]), [['week', true]]);
});
