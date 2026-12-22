/** Routines: how they repeat, move, pause and keep their history. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { addMonths } from '../../src/model/shared/calendar.mjs';
import { plannerOn, routineSetup } from '../helpers/planner.mjs';

test('an interval stays due through daylight saving time and opens again after fourteen calendar days', async () => {
  const { open, setDay } = await plannerOn();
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
  const { open } = await plannerOn();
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
  const { open, setDay } = await plannerOn();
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
  const { repository } = await plannerOn();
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
  const { repository } = await plannerOn();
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
  const { open, setDay } = await plannerOn();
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
  const { open, setDay } = await plannerOn();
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
  const { open } = await plannerOn();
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

test('routine deadlines can become overdue before the configured late-night rollover', async () => {
  const { repository } = await plannerOn();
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

test('months clamp to the last day and do not drift', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-01-31', 2), '2026-03-31');
  assert.equal(addMonths('2026-11-15', 14), '2028-01-15');
});

test('monthly and yearly routines follow the calendar', async () => {
  const { create, routine, setDay } = await routineSetup('2026-01-31');
  const monthly = await create({ title: 'Pay rent', every: 1, unit: 'months', start: '2026-01-31' });
  assert.equal(monthly.schedule.dueOn, '2026-02-27');
  setDay('2026-03-05');
  const march = await routine();
  assert.equal(march.schedule.current, '2026-02-28');
  assert.equal(march.schedule.next, '2026-03-31');
  const { create: createYearly } = await routineSetup('2026-06-01');
  const yearly = await createYearly({ title: 'Renew passport', every: 1, unit: 'years', start: '2026-06-01' });
  assert.equal(yearly.schedule.dueOn, '2027-05-31');
});

test('a routine that repeats after completion restarts from the completion day', async () => {
  const { create, routine, run, setDay } = await routineSetup('2026-11-01');
  await create({ title: 'Change filter', every: 14, unit: 'days', start: '2026-11-01', repeat: 'afterCompletion' });
  assert.equal((await routine()).schedule.dueOn, '2026-11-14');
  setDay('2026-11-02');
  const done = await run('complete', { done: true });
  assert.equal(done.schedule.done, true);
  assert.equal(done.schedule.nextDueOn, '2026-11-16');
  setDay('2026-11-03');
  const reopened = await routine();
  assert.equal(reopened.schedule.current, '2026-11-03');
  assert.equal(reopened.schedule.dueOn, '2026-11-16');
  assert.equal(reopened.status, 'open');

  setDay('2026-11-20');
  const late = await routine();
  assert.equal(late.status, 'overdue');
  assert.equal(late.schedule.current, '2026-11-03', 'an unfinished occurrence stays due');
  const lateDone = await run('complete', { done: true });
  assert.equal(lateDone.completedOn, '2026-11-20');
  setDay('2026-11-21');
  assert.equal((await routine()).schedule.dueOn, '2026-12-04');

  // Undoing a completion reopens the same occurrence.
  setDay('2026-11-20');
  const undone = await run('complete', { done: false });
  assert.equal(undone.schedule.current, '2026-11-03');
  assert.equal(undone.schedule.done, false);
});

test('postponing extends the deadline of an after-completion routine', async () => {
  const { create, run } = await routineSetup('2026-11-01');
  await create({ title: 'Clean windows', every: 1, unit: 'weeks', start: '2026-11-01', repeat: 'afterCompletion' });
  const postponed = await run('postpone', { days: 3 });
  assert.equal(postponed.schedule.dueOn, '2026-11-10');
  await assert.rejects(run('skip', { skip: true }), { status: 400 });
});

test('a fixed rhythm can be postponed without losing the current date', async () => {
  const { create, routine, run, setDay } = await routineSetup('2026-11-01');
  await create({ title: 'Water plants', every: 14, unit: 'days', start: '2026-11-01' });
  setDay('2026-11-02');
  const postponed = await run('postpone', { days: 3 });
  assert.equal(postponed.schedule.current, '2026-11-01');
  assert.equal(postponed.schedule.dueOn, '2026-11-17');
  assert.equal(postponed.schedule.next, '2026-11-18');
  setDay('2026-11-18');
  const next = await routine();
  assert.equal(next.schedule.current, '2026-11-18');
  assert.equal(next.schedule.dueOn, '2026-12-01');
});

test('weekday dates can be moved once, for the rest of the week, or permanently', async () => {
  // Monday 2026-11-23. Training on Tuesday, Thursday and Saturday.
  const { create, routine, run, setDay } = await routineSetup('2026-11-23');
  await create({ title: 'Training', start: '2026-11-23', weekdays: [2, 4, 6] });
  assert.equal((await routine()).schedule.next, '2026-11-24');

  const once = await run('postpone', { days: 1, scope: 'once' });
  assert.deepEqual(once.moves, [{ from: '2026-11-24', to: '2026-11-25' }]);
  assert.equal(once.schedule.next, '2026-11-25');
  setDay('2026-11-24');
  assert.equal((await routine()).schedule.current, null);
  setDay('2026-11-25');
  assert.equal((await routine()).schedule.current, '2026-11-25');
  assert.equal((await routine()).schedule.next, '2026-11-26');

  // Thursday cannot be moved onto Saturday's date, but the rest of the week can move together.
  setDay('2026-11-26');
  await assert.rejects(run('postpone', { days: 2, scope: 'once' }), { status: 400 });
  const week = await run('postpone', { days: 1, scope: 'week' });
  assert.equal(week.schedule.current, null);
  assert.equal(week.schedule.next, '2026-11-27');
  setDay('2026-11-29');
  assert.equal((await routine()).schedule.current, '2026-11-29');
  setDay('2026-12-01');
  assert.equal((await routine()).schedule.current, '2026-12-01', 'next week is back to Tuesday');

  setDay('2026-11-30');
  const following = await run('postpone', { days: 1, scope: 'following' });
  assert.deepEqual(following.weekdays, [3, 5, 7]);
  assert.equal(following.schedule.next, '2026-12-02');
});

test('skipped dates count as neither done nor missed and keep streaks alive', async () => {
  const { create, routine, run, setDay } = await routineSetup('2026-10-26');
  await create({ title: 'Practice', start: '2026-10-26', weekdays: [1, 3, 5],
    measurement: { target: 30, step: 15, unit: 'min' }, milestones: [{ target: 15, days: 3 }] });
  const log = async () => (await run('adjustRoutine', { amount: 15, direction: 1 })).schedule.activeMilestone.streak;
  assert.equal(await log(), 1);
  setDay('2026-10-28');
  const skipped = await run('skip', { skip: true });
  assert.equal(skipped.status, 'skipped');
  assert.equal((await run('skip', { skip: false })).status, 'open');
  await run('skip', { skip: true });
  setDay('2026-10-30');
  assert.equal(await log(), 2);
  setDay('2026-11-02');
  assert.equal(await log(), 3);
  assert.equal((await routine()).milestones[0].reachedOn, '2026-11-02');
});

test('pauses suspend a routine, keep streaks and can be ended early', async () => {
  const { create, routine, run, setDay } = await routineSetup('2026-11-02');
  await create({ title: 'Run', start: '2026-11-02', every: 1, unit: 'days',
    measurement: { target: 5, step: 1, unit: 'km' }, milestones: [{ target: 3, days: 3 }] });
  await run('adjustRoutine', { amount: 3, direction: 1 });
  const paused = await run('pause', { from: '2026-11-03', to: '2026-11-09' });
  assert.equal(paused.pauses.length, 1);
  setDay('2026-11-05');
  const during = await routine();
  assert.equal(during.status, 'paused');
  assert.equal(during.schedule.pausedUntil, '2026-11-09');
  assert.equal(during.schedule.next, '2026-11-10');
  setDay('2026-11-10');
  const after = await run('adjustRoutine', { amount: 3, direction: 1 });
  assert.equal(after.schedule.activeMilestone.streak, 2, 'paused days do not break the streak');

  setDay('2026-11-12');
  await run('pause', { from: '2026-11-12', to: '2026-11-20' });
  const resumed = await run('resume');
  assert.equal(resumed.pauses.length, 1, 'the ongoing pause is removed');
  assert.equal(resumed.status, 'open');
});

test('pauses extend the deadline of an after-completion routine', async () => {
  const { create, routine, setDay, run } = await routineSetup('2026-11-01');
  await create({ title: 'Deep clean', every: 14, unit: 'days', start: '2026-11-01', repeat: 'afterCompletion' });
  await run('pause', { from: '2026-11-05', to: '2026-11-11' });
  setDay('2026-11-12');
  assert.equal((await routine()).schedule.dueOn, '2026-11-21');
});

test('a fixed rhythm can be due on the first day of its period', async () => {
  // Rent on the 1st of every month, bins every other Tuesday.
  const { create, routine, setDay } = await routineSetup('2026-11-30');
  const rent = await create({ title: 'Pay rent', every: 1, unit: 'months', start: '2026-12-01', due: 'start' });
  assert.equal(rent.due, 'start');
  setDay('2026-12-01');
  assert.equal((await routine()).schedule.dueOn, '2026-12-01');
  setDay('2026-12-02');
  const late = await routine();
  assert.equal(late.status, 'overdue', 'missed on the 1st, overdue until the next month');
  setDay('2027-01-01');
  assert.deepEqual([(await routine()).schedule.current, (await routine()).schedule.dueOn], ['2027-01-01', '2027-01-01']);
});

test('postponing a start-due rhythm moves the date and the rhythm after it', async () => {
  const { create, run, routine, setDay } = await routineSetup('2026-12-01');
  await create({ title: 'Pay rent', every: 1, unit: 'months', start: '2026-12-01', due: 'start' });
  const moved = await run('postpone', { days: 2 });
  assert.equal(moved.schedule.current, '2026-12-01');
  assert.equal(moved.schedule.dueOn, '2026-12-03');
  setDay('2026-12-03');
  assert.equal((await routine()).status !== 'overdue', true);
  setDay('2027-01-03');
  assert.equal((await routine()).schedule.dueOn, '2027-01-03');
});

test('selected weekdays can repeat every other week', async () => {
  // Bins every second Tuesday, starting Tuesday 2026-12-01.
  const { create, routine, setDay } = await routineSetup('2026-11-30');
  await create({ title: 'Bins', start: '2026-12-01', weekdays: [2], every: 2 });
  assert.equal((await routine()).schedule.next, '2026-12-01');
  setDay('2026-12-01');
  assert.equal((await routine()).schedule.dueOn, '2026-12-01');
  assert.equal((await routine()).schedule.next, '2026-12-15', 'the Tuesday in between is skipped');
  setDay('2026-12-08');
  assert.equal((await routine()).schedule.current, null);
});

test('month days include the last day and clamp to short months', async () => {
  const { create, routine, setDay } = await routineSetup('2027-02-01');
  await create({ title: 'Check accounts', start: '2027-02-01', monthDays: [15, 31] });
  setDay('2027-02-15');
  assert.equal((await routine()).schedule.next, '2027-02-28', 'day 31 falls on the last day of February');
  const { create: createLast, routine: last } = await routineSetup('2027-02-01');
  await createLast({ title: 'Month end', start: '2027-02-01', monthDays: [-1, 1] });
  assert.equal((await last()).schedule.next, '2027-02-28');
});

test('the nth weekday of a month and every few months', async () => {
  const { create, routine, setDay } = await routineSetup('2026-12-01');
  await create({ title: 'Team breakfast', start: '2026-12-01', monthWeekday: { nth: 1, weekday: 1 } });
  assert.equal((await routine()).schedule.next, '2026-12-07', 'first Monday of December');
  const { create: createLast, routine: lastFriday } = await routineSetup('2026-12-01');
  await createLast({ title: 'Payday', start: '2026-12-01', monthWeekday: { nth: -1, weekday: 5 } });
  assert.equal((await lastFriday()).schedule.next, '2026-12-25');
  const { create: createQuarterly, routine: quarterly, setDay: setQuarterDay } = await routineSetup('2026-12-01');
  await createQuarterly({ title: 'Quarterly review', start: '2026-12-01', monthDays: [1], every: 3 });
  setQuarterDay('2026-12-02');
  assert.equal((await quarterly()).schedule.next, '2027-03-01');
  setDay('2026-12-07');
  assert.equal((await routine()).schedule.dueOn, '2026-12-07');
});

test('invalid repeat rules are rejected', async () => {
  const { planner } = await routineSetup('2026-12-01');
  const save = (fields) => planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'x', start: '2026-12-01', ...fields } });
  await assert.rejects(save({ monthDays: [0] }), { status: 400 });
  await assert.rejects(save({ monthWeekday: { nth: 5, weekday: 1 } }), { status: 400 });
  await assert.rejects(save({ weekdays: [1], monthDays: [1] }), { status: 400 });
  await assert.rejects(save({ weekdays: [1], every: 60 }), { status: 400 });
  await assert.rejects(save({ monthDays: [31], end: '2026-12-15' }), { status: 400 });
});

test('a routine with several times per day is done once every time is ticked', async () => {
  const { create, run, setDay, routine } = await routineSetup('2026-12-01');
  const pills = await create({ title: 'Pills', start: '2026-12-01', every: 1, unit: 'days', times: ['20:00', '08:00', '08:00'] });
  assert.deepEqual(pills.times, ['08:00', '20:00'], 'sorted without duplicates');
  assert.deepEqual(pills.schedule.timesDone, []);
  const morning = await run('toggleTime', { time: '08:00', done: true });
  assert.deepEqual(morning.schedule.timesDone, ['08:00']);
  assert.equal(morning.schedule.done, false);
  const evening = await run('toggleTime', { time: '20:00', done: true });
  assert.equal(evening.schedule.done, true);
  assert.equal((await run('toggleTime', { time: '20:00', done: false })).schedule.done, false, 'unticking reopens');
  assert.deepEqual((await run('complete', { done: true })).schedule.timesDone, ['08:00', '20:00'], 'the main check ticks all times');
  setDay('2026-12-02');
  assert.deepEqual((await routine()).schedule.timesDone, [], 'a new day starts unticked');
  await assert.rejects(run('toggleTime', { time: '12:00', done: true }), { status: 409 });
  // Not together with an amount, and only real times.
  const fields = { title: 'x', start: '2026-12-01', every: 1, unit: 'days' };
  await assert.rejects(create({ ...fields, times: ['08:00', '20:00'], measurement: { target: 2, step: 1, unit: '' } }), { status: 400 });
  await assert.rejects(create({ ...fields, times: ['25:00'] }), { status: 400 });
});

test('a routine with steps: they start afresh each time, the routine itself is ticked on its own', async () => {
  const { planner, create, run, setDay, routine } = await routineSetup('2026-12-01');
  const laundry = await create({ title: 'Hang up the laundry', start: '2026-12-01', every: 1, unit: 'weeks',
    checklist: [{ title: 'Start the washing machine' }, { title: 'Fold the dry laundry' }] });
  assert.deepEqual(laundry.checklist.map(({ title }) => title), ['Start the washing machine', 'Fold the dry laundry']);
  assert.deepEqual(laundry.schedule.checklistDone, []);
  const [first, second] = laundry.checklist;
  await run('toggleChecklistItem', { itemId: second.id, done: true });
  const both = await run('toggleChecklistItem', { itemId: first.id, done: true });
  assert.deepEqual(both.schedule.checklistDone, [first.id, second.id], 'in the order of the steps');
  assert.equal(both.schedule.done, false, 'all steps done, the routine itself is still open');
  assert.equal((await run('complete', { done: true })).schedule.done, true);
  // Editing keeps the ticks of this time for the steps that stay.
  const { routines: [edited] } = await planner.change('me', { action: 'save', kind: 'routine', id: laundry.id, fields: {
    title: 'Hang up the laundry', start: '2026-12-01', every: 1, unit: 'weeks', checklist: [{ id: second.id, title: 'Fold the dry laundry' }, { title: 'Hang it up' }] } });
  assert.deepEqual(edited.schedule.checklistDone, [second.id]);
  setDay('2026-12-08');
  assert.deepEqual((await routine()).schedule.checklistDone, [], 'the next time starts unticked');
  await assert.rejects(run('toggleChecklistItem', { itemId: 'gone', done: true }), { status: 409 });
  await assert.rejects(create({ title: 'x', start: '2026-12-01', every: 1, unit: 'days', times: ['08:00', '20:00'], checklist: [{ title: 'a' }] }), { status: 400 });
  await assert.rejects(create({ title: 'x', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 2, step: 1, unit: '' }, checklist: [{ title: 'a' }] }), { status: 400 });
});

test('routines keep a history of their occurrences', async () => {
  const { planner, setDay, create, run } = await routineSetup('2026-12-01');
  const water = await create({ title: 'Water', start: '2026-11-25', every: 1, unit: 'days', measurement: { target: 2, step: 0.5, unit: 'L' } });
  assert.equal(water.logSince, '2026-12-01');
  await run('adjustRoutine', { amount: 2, direction: 1 });
  setDay('2026-12-02');
  await run('adjustRoutine', { amount: 1, direction: 1 });
  setDay('2026-12-04');
  const { routineHistory } = await import('../../src/model/planner/routines/history.mjs');
  const stored = (await planner.read('me')).routines[0];
  const history = routineHistory(stored, '2026-12-04', 6);
  assert.deepEqual(history.map(({ date, state }) => [date, state]), [
    ['2026-12-04', 'open'], ['2026-12-03', 'missed'], ['2026-12-02', 'partial'], ['2026-12-01', 'done'],
    ['2026-11-30', 'unknown'], ['2026-11-29', 'unknown']
  ]);
  assert.deepEqual(stored.log, { '2026-12-01': 2000, '2026-12-02': 1000 });
});

test('weekday routines record ticks and skip days without a date', async () => {
  const { setDay, create, run, routine } = await routineSetup('2026-12-01');
  await create({ title: 'Gym', start: '2026-12-01', weekdays: [2, 4] });
  await run('complete', { done: true });
  setDay('2026-12-03');
  await run('complete', { done: true });
  await run('complete', { done: false });
  const { routineHistory } = await import('../../src/model/planner/routines/history.mjs');
  const history = routineHistory(await routine(), '2026-12-03', 3);
  assert.deepEqual(history.map(({ date, state }) => [date, state]), [['2026-12-03', 'open'], ['2026-12-01', 'done']]);
  // Dates before the start are no occurrences: a routine that has not begun has no history (and nothing red).
  const early = { ...(await routine()), start: '2026-12-10', log: {}, logSince: undefined, lastDone: null };
  assert.deepEqual(routineHistory(early, '2026-12-03', 5), []);
});

test('a date moved too far can be moved back, but not before its original day or into the past', async () => {
  const { planner, create, routine, run } = await routineSetup('2026-11-02');
  await create({ title: 'Water plants', every: 14, unit: 'days', start: '2026-11-01' });
  await run('postpone', { days: 10 });
  let back = await run('postpone', { days: -7 });
  assert.equal(back.schedule.dueOn, '2026-11-17', 'three days later than planned are left');
  back = await run('postpone', { days: -3 });
  assert.equal(back.schedule.dueOn, '2026-11-14');
  assert.equal(back.extension, undefined, 'back on the original day, nothing is moved any more');
  assert.equal(back.start, '2026-11-01');
  await assert.rejects(run('postpone', { days: -1 }), /original day/);
  // Weekdays: a moved date goes back.
  await planner.change('me', { action: 'delete', kind: 'routine', id: (await routine()).id });
  await create({ title: 'Training', start: '2026-11-02', weekdays: [3] });
  await run('postpone', { days: 2, scope: 'once' });
  back = await run('postpone', { days: -2, scope: 'once' });
  assert.equal(back.moves, undefined);
  assert.equal(back.schedule.next, '2026-11-04');
  // Tasks move to any date, also an earlier one.
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Call', date: '2026-11-20' } });
  const { tasks: [moved] } = await planner.change('me', { action: 'postpone', kind: 'task', id: task.id, days: -15 });
  assert.equal(moved.date, '2026-11-05');
});

test('a routine can be due in a window of the day: from a time until a time', async () => {
  const { open } = await plannerOn();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const save = (fields) => planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Vitamin D3 + K2', start: '2026-11-29', every: 1, unit: 'days', ...fields } });
  const { routines: [routine] } = await save({ startTime: '12:00', dueTime: '16:00' });
  assert.deepEqual([routine.startTime, routine.dueTime], ['12:00', '16:00']);
  // Either end can stand alone, and an edit without the field keeps it.
  assert.equal((await save({ startTime: '', dueTime: '16:00', id: undefined })).routines.length >= 1, true);
  const edited = await planner.change('me', { action: 'save', kind: 'routine', id: routine.id, fields: { title: 'Vitamin D3 + K2', start: '2026-11-29', every: 1, unit: 'days', notes: 'mit Fett' } });
  assert.deepEqual([edited.routines.find(({ id }) => id === routine.id).startTime, edited.routines.find(({ id }) => id === routine.id).dueTime], ['12:00', '16:00']);
  await assert.rejects(save({ startTime: '16:00', dueTime: '12:00' }), /after/);
  await assert.rejects(save({ startTime: '16:00', dueTime: '16:00' }), /after/);
  await assert.rejects(save({ startTime: '25:00' }), /invalid/);
});
