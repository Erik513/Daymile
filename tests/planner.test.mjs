import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../src/data/browser-repository.mjs';
import { PlannerError, plannerService } from '../src/model/planner.mjs';
import { memoryStorage } from './memory-storage.mjs';

async function fixture() {
  const repository = browserRepository(memoryStorage());
  let day = '2026-10-23';
  const open = () => plannerService(repository, () => new Date(day + 'T12:00:00Z'));
  return { repository, open, setDay: (date) => { day = date; } };
}

test('an interval stays due through daylight saving time and opens again after fourteen calendar days', async () => {
  const { open, setDay } = await fixture();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const { routines: [routine] } = await planner.change('me', {
    action: 'save', kind: 'routine',
    fields: { title: 'Wasserfilter reinigen', every: 2, unit: 'weeks', start: '2026-10-23' }
  });
  assert.equal(routine.schedule.next, '2026-11-06');
  assert.equal(routine.schedule.dueOn, '2026-11-05');
  setDay('2026-10-27');
  const completed = await planner.change('me', {
    action: 'complete', kind: 'routine', id: routine.id, occurrence: routine.schedule.current, done: true
  });
  assert.equal(completed.routines[0].schedule.completedOn, '2026-10-27');
  setDay('2026-11-05');
  const deadline = await planner.read('me');
  assert.equal(deadline.routines[0].schedule.dueOn, deadline.today);
  assert.equal(deadline.routines[0].schedule.done, true);
  setDay('2026-11-06');
  assert.deepEqual((await planner.read('me')).routines[0].schedule, {
    current: '2026-11-06', next: '2026-11-20', dueOn: '2026-11-19', done: false, completedOn: null
  });
  await assert.rejects(planner.change('me', {
    action: 'complete', kind: 'routine', id: routine.id, occurrence: routine.schedule.current, done: true
  }), { status: 409 });
});

test('blank daily and weekly intervals default to one', async () => {
  const { open } = await fixture();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const save = (title, unit) => planner.change('me', {
    action: 'save', kind: 'routine', fields: { title, every: '', unit, start: '2026-10-23' }
  });
  await save('Daily', 'days');
  const { routines: [daily, weekly] } = await save('Weekly', 'weeks');
  assert.equal(daily.every, 1);
  assert.equal(daily.schedule.next, '2026-10-24');
  assert.equal(daily.schedule.dueOn, '2026-10-23');
  assert.equal(weekly.every, 1);
  assert.equal(weekly.schedule.next, '2026-10-30');
  assert.equal(weekly.schedule.dueOn, '2026-10-29');
});

test('selected weekdays have distinct progress, skip off days, and stop at the last selected day', async () => {
  const { open, setDay } = await fixture();
  const planner = open();
  setDay('2026-11-24');
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Practice', start: '2026-11-24', end: '2026-11-29',
    weekdays: [5, 3], measurement: { target: 2, step: 1, unit: 'sessions' } };
  const { routines: [routine] } = await planner.change('me', { action: 'save', kind: 'routine', fields });
  assert.deepEqual(routine.weekdays, [3, 5]);
  assert.equal(routine.schedule.current, null);
  assert.equal(routine.schedule.next, '2026-11-25');

  setDay('2026-11-25');
  const read = async () => (await planner.read('me')).routines[0];
  assert.equal((await read()).schedule.current, '2026-11-25');
  assert.equal((await read()).schedule.dueOn, '2026-11-25');
  const adjust = { action: 'adjustRoutine', kind: 'routine', id: routine.id, occurrence: '2026-11-25',
    direction: 1, amount: 2 };
  assert.equal((await planner.change('me', adjust)).routines[0].schedule.done, true);
  setDay('2026-11-26');
  assert.equal((await read()).schedule.current, null);
  assert.equal((await read()).schedule.dueOn, undefined);
  assert.equal((await read()).schedule.next, '2026-11-27');
  await assert.rejects(planner.change('me', adjust), { status: 409 });

  setDay('2026-11-27');
  assert.equal((await read()).schedule.amount, 0);
  assert.equal((await read()).schedule.next, null);
  await planner.change('me', { ...adjust, occurrence: '2026-11-27' });
  setDay('2026-11-28');
  const ended = await read();
  assert.equal(ended.schedule.endedOn, '2026-11-27');
  assert.equal(ended.status, 'done');
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'routine', fields: { ...fields, weekdays: [] }
  }), { status: 400 });
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'routine', fields: { ...fields, start: '2026-11-26', end: '2026-11-26' }
  }), { status: 400 });
});

test('a selected weekday follows the configured planner rollover instead of the next selected date', async () => {
  const { repository } = await fixture();
  let time = new Date('2026-11-25T19:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'clearExamples' });
  await planner.change('me', { action: 'saveSettings', settings: { dayStart: '04:00' } });
  const { routines: [routine] } = await planner.change('me', {
    action: 'save', kind: 'routine', fields: { title: 'Practice', start: '2026-11-25', weekdays: [3, 5] }
  });
  assert.equal(routine.status, 'open');
  time = new Date('2026-11-26T00:30:00Z');
  const overnight = (await planner.read('me')).routines[0];
  assert.equal(overnight.schedule.current, '2026-11-25');
  // A date of a single day is never "due soon": it is simply due that day.
  assert.equal(overnight.status, 'open');
  time = new Date('2026-11-26T03:00:00Z');
  const thursday = (await planner.read('me')).routines[0];
  assert.equal(thursday.schedule.current, null);
  assert.equal(thursday.schedule.next, '2026-11-27');
});

test('daily routines roll over at midnight in the workspace time zone', async () => {
  const { repository } = await fixture();
  let time = new Date('2026-11-27T22:59:59Z');
  const planner = plannerService(repository, () => time);
  const before = await planner.read('me');
  assert.equal(before.today, '2026-11-27');
  assert.equal(before.routines[0].schedule.done, true);
  time = new Date('2026-11-27T23:00:00Z');
  const after = await planner.read('me');
  assert.equal(after.today, '2026-11-28');
  assert.equal(after.routines[0].schedule.done, false);
});

test('routine end dates include the final day and suppress later occurrences', async () => {
  const { open, setDay } = await fixture();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Train', every: 2, unit: 'weeks', start: '2026-10-23' };
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'routine', fields: { ...fields, end: '2026-10-22' }
  }), { status: 400 });
  const { routines: [routine] } = await planner.change('me', {
    action: 'save', kind: 'routine', fields: { ...fields, end: '2026-11-06' }
  });
  assert.equal(routine.schedule.next, '2026-11-06');
  const command = { action: 'save', kind: 'routine', id: routine.id, fields };
  assert.equal((await planner.change('me', command)).routines[0].end, '2026-11-06');

  setDay('2026-11-06');
  const final = (await planner.read('me')).routines[0];
  assert.equal(final.schedule.current, '2026-11-06');
  assert.equal(final.schedule.next, null);
  assert.equal(final.schedule.dueOn, '2026-11-06');
  const complete = { action: 'complete', kind: 'routine', id: routine.id, occurrence: '2026-11-06', done: true };
  assert.equal((await planner.change('me', complete)).routines[0].schedule.done, true);

  setDay('2026-11-07');
  const ended = (await planner.read('me')).routines[0];
  assert.equal(ended.schedule.ended, true);
  assert.equal(ended.schedule.current, null);
  assert.equal(ended.schedule.next, null);
  await assert.rejects(planner.change('me', complete), { status: 409 });
  const reopened = await planner.change('me', { ...command, fields: { ...fields, end: '' } });
  assert.equal(reopened.routines[0].schedule.current, '2026-11-06');
  assert.equal(reopened.routines[0].schedule.next, '2026-11-20');
});

test('measured routines accumulate exact portions, reopen after a correction, and start fresh next interval', async () => {
  const { open, setDay } = await fixture();
  const desktop = open();
  const phone = open();
  await desktop.change('me', { action: 'clearExamples' });
  const fields = { title: 'Drink water', start: '2026-10-23', every: 1, unit: 'days',
    measurement: { target: 2, step: 0.25, unit: 'L' } };
  const { routines: [routine] } = await desktop.change('me', { action: 'save', kind: 'routine', fields });
  assert.equal(routine.measurement.step, 250);
  const adjust = { action: 'adjustRoutine', kind: 'routine', id: routine.id, occurrence: '2026-10-23',
    direction: 1, amount: 0.25 };
  await Promise.all([desktop.change('me', adjust), phone.change('me', adjust)]);
  assert.equal((await desktop.read('me')).routines[0].schedule.amount, 500);
  assert.equal((await desktop.read('me')).routines[0].schedule.done, false);
  const finished = (await phone.change('me', { ...adjust, amount: 1.5 })).routines[0];
  assert.equal(finished.schedule.amount, 2000);
  assert.equal(finished.schedule.done, true);
  assert.equal(finished.schedule.completedOn, '2026-10-23');
  const beyond = (await phone.change('me', { ...adjust, amount: 0.5 })).routines[0];
  assert.equal(beyond.schedule.amount, 2500, 'more than the target can be recorded');
  assert.equal(beyond.schedule.done, true);
  await desktop.change('me', { ...adjust, amount: 0.5, direction: -1 });
  const corrected = (await desktop.change('me', { ...adjust, direction: -1 })).routines[0];
  assert.equal(corrected.schedule.amount, 1750);
  assert.equal(corrected.schedule.done, false);
  await assert.rejects(phone.change('me', { ...adjust, amount: 0.0005 }), { status: 400 });
  setDay('2026-10-24');
  const next = (await phone.read('me')).routines[0];
  assert.equal(next.schedule.current, '2026-10-24');
  assert.equal(next.schedule.amount, 0);
  await assert.rejects(phone.change('me', adjust), { status: 409 });
});

test('quantity settings keep recorded amounts and recompute completion when the target changes', async () => {
  const { open } = await fixture();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Drink water', start: '2026-10-23', every: 1, unit: 'days' };
  const { routines: [routine] } = await planner.change('me', { action: 'save', kind: 'routine', fields });
  await planner.change('me', { action: 'complete', kind: 'routine', id: routine.id, occurrence: '2026-10-23', done: true });
  const save = { action: 'save', kind: 'routine', id: routine.id };
  const enabled = (await planner.change('me', { ...save,
    fields: { ...fields, measurement: { target: 2, step: 0.25, unit: 'L' } }
  })).routines[0];
  assert.equal(enabled.schedule.amount, 2000);
  assert.equal(enabled.schedule.done, true);
  const increased = (await planner.change('me', { ...save,
    fields: { ...fields, measurement: { target: 3, step: 0.5, unit: 'L' } }
  })).routines[0];
  assert.equal(increased.schedule.amount, 2000);
  assert.equal(increased.schedule.done, false);
  assert.equal(increased.measurement.step, 500);
  const olderClient = (await planner.change('me', { ...save, fields })).routines[0];
  assert.equal(olderClient.schedule.amount, 2000);
  assert.equal(olderClient.measurement.target, 3000);
});

test('measured tasks keep amounts across days and derive completion and status from the target', async () => {
  const { open, setDay } = await fixture();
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

test('a shared cutoff counts post-midnight completions toward the previous day', async () => {
  const { repository } = await fixture();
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
  const { repository } = await fixture();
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

test('dated status turns due soon some days before and overdue at the deadline without a write', async () => {
  const { repository } = await fixture();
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
  const { repository } = await fixture();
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

test('routine deadlines can become overdue before the configured late-night rollover', async () => {
  const { repository } = await fixture();
  let time = new Date('2026-11-29T03:00:00Z');
  const planner = plannerService(repository, () => time);
  await planner.change('me', { action: 'clearExamples' });
  await planner.change('me', { action: 'saveSettings', settings: { dayStart: '04:00' } });
  const { routines: [routine] } = await planner.change('me', {
    action: 'save', kind: 'routine', fields: { title: 'Train', start: '2026-11-29', every: 1, unit: 'days', dueTime: '01:00' }
  });
  assert.equal(routine.status, 'open');
  time = new Date('2026-11-29T19:00:00Z');
  assert.equal((await planner.read('me')).routines[0].status, 'open');
  time = new Date('2026-11-30T00:00:00Z');
  const late = await planner.read('me');
  assert.equal(late.today, '2026-11-29');
  assert.equal(late.routines[0].status, 'overdue');
  const completed = await planner.change('me', {
    action: 'complete', kind: 'routine', id: routine.id, occurrence: late.today, done: true
  });
  assert.equal(completed.routines[0].status, 'done');
  time = new Date('2026-11-30T03:00:00Z');
  assert.equal((await planner.read('me')).routines[0].status, 'open');
});

test('two open tabs can save concurrently and share the result', async () => {
  const { open } = await fixture();
  const desktop = open();
  const phone = open();
  await desktop.change('me', { action: 'clearExamples' });
  await Promise.all(['Am PC erstellt', 'Am Handy erstellt'].map((title, index) =>
    [desktop, phone][index].change('me', {
      action: 'save', kind: 'task', fields: { title, date: '', notes: '' }
    })));
  const desktopState = await desktop.read('me');
  assert.deepEqual(await phone.read('me'), desktopState);
  assert.deepEqual(desktopState.tasks.map((entry) => entry.title).sort(), ['Am Handy erstellt', 'Am PC erstellt']);
});

test('a goal can be created, progressed, edited, and removed', async () => {
  const { open } = await fixture();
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
  const { open } = await fixture();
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
  const { open } = await fixture();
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

test('completed tasks expire at the configured planner-day boundary', async () => {
  const { repository } = await fixture();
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

test('goal milestones count consecutive planner days and unlock in order', async () => {
  const { open, setDay } = await fixture();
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
  const { open } = await fixture();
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

test('a measured routine uses its active milestone target until the next occurrence', async () => {
  const { open, setDay } = await fixture();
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
  const { open, setDay } = await fixture();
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

test('increasing decimal goals preserve a current value beyond the target', async () => {
  const { open } = await fixture();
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

test('validation messages carry an English and a German text', async () => {
  const { open } = await fixture();
  const error = await open().change('me', { action: 'save', kind: 'task', fields: { title: '', date: '' } }).catch((caught) => caught);
  assert.ok(error instanceof PlannerError);
  assert.equal(error.status, 400);
  assert.match(error.message, /^The title must contain/);
  assert.match(error.germanMessage, /^Der Titel darf/);
});

test('categories work with legacy workspaces and are shared by all three entry types', async () => {
  const { open, repository } = await fixture();
  await repository.create('me', { tasks: [], routines: [], goals: [] });
  const planner = open();
  assert.deepEqual((await planner.read('me')).categories, []);

  const task = { title: 'Book an appointment', date: '' };
  const assigned = await planner.change('me', {
    action: 'save', kind: 'task', fields: { ...task, newCategoryName: ' Health ' }
  });
  const [category] = assigned.categories;
  const [entry] = assigned.tasks;
  assert.equal(category.name, 'Health');
  assert.deepEqual(entry.categoryIds, [category.id]);

  const routine = await planner.change('me', {
    action: 'save', kind: 'routine',
    fields: { title: 'Walk', every: 1, unit: 'days', start: '2026-10-23', newCategoryName: 'HEALTH' }
  });
  assert.equal(routine.categories.length, 1);
  assert.deepEqual(routine.routines[0].categoryIds, [category.id]);
  await planner.change('me', {
    action: 'save', kind: 'goal',
    fields: { title: 'Walk 100 km', date: '', target: 100, progress: 0, categoryId: category.id }
  });

  const updated = await planner.change('me', { action: 'save', kind: 'task', id: entry.id, fields: task });
  assert.deepEqual(updated.tasks[0].categoryIds, [category.id]);
  const renamed = await planner.change('me', { action: 'saveCategory', id: category.id, name: 'Wellbeing' });
  assert.deepEqual(renamed.categories, [{ id: category.id, name: 'Wellbeing' }]);
  assert.ok(['tasks', 'routines', 'goals'].every((key) => renamed[key][0].categoryIds[0] === category.id));

  const removed = await planner.change('me', { action: 'deleteCategory', id: category.id });
  assert.deepEqual(removed.categories, []);
  assert.ok(['tasks', 'routines', 'goals'].every((key) => removed[key].length === 1 && !removed[key][0].categoryIds.length));
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'task', fields: { ...task, categoryId: category.id }
  }), { status: 404 });
});

test('entries can have several categories and older single categories are still read', async () => {
  const { open, repository } = await fixture();
  await repository.create('me', { categories: [{ id: 'c1', name: 'Work' }, { id: 'c2', name: 'Health' }],
    tasks: [{ id: 't1', title: 'Old', notes: '', date: '', completedOn: null, categoryId: 'c1' }], routines: [], goals: [] });
  const planner = open();
  assert.deepEqual((await planner.read('me')).tasks[0].categoryIds, ['c1'], 'a single category from before is shown');
  const { tasks: [both] } = await planner.change('me', { action: 'save', kind: 'task', id: 't1',
    fields: { title: 'Old', date: '', categoryIds: ['c1', 'c2'], newCategoryName: 'Family' } });
  assert.equal(both.categoryIds.length, 3);
  const stored = (await repository.find('me')).content.tasks[0];
  assert.equal(Object.hasOwn(stored, 'categoryId'), false, 'saving moves to the new format');
  const { tasks: [afterDelete] } = await planner.change('me', { action: 'deleteCategory', id: 'c1' });
  assert.equal(afterDelete.categoryIds.includes('c1'), false);
  assert.equal(afterDelete.categoryIds.length, 2);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'task', fields: { title: 'x', date: '', categoryIds: ['nope'] } }), { status: 404 });
});

test('invalid entries and duplicate category names leave the shared workspace intact', async () => {
  const { open } = await fixture();
  const planner = open();
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'task', fields: { title: '', date: '', newCategoryName: 'Health' }
  }), { status: 400 });
  assert.deepEqual((await planner.read('me')).categories, []);
  await planner.change('me', { action: 'saveCategory', name: 'Health' });
  await assert.rejects(planner.change('me', { action: 'saveCategory', name: 'HEALTH' }), { status: 409 });
  assert.equal((await planner.read('me')).categories.length, 1);
});

test('an entry can end its day at midnight while the planner day runs until 4:00', async () => {
  const { repository } = await fixture();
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
  const { repository } = await fixture();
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
  const { repository } = await fixture();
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
  const { repository } = await fixture();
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
