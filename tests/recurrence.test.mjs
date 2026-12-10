import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../src/data/browser-repository.mjs';
import { addMonths } from '../src/model/calendar.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { memoryStorage } from './memory-storage.mjs';

async function setup(day) {
  const repository = browserRepository(memoryStorage());
  let current = day;
  const planner = plannerService(repository, () => new Date(current + 'T12:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  const routine = async () => (await planner.read('me')).routines[0];
  const create = async (fields) => (await planner.change('me', { action: 'save', kind: 'routine', fields })).routines[0];
  const run = async (action, extra = {}) => {
    const { id, schedule } = await routine();
    return (await planner.change('me', { action, kind: 'routine', id, occurrence: schedule.current ?? schedule.next, ...extra })).routines[0];
  };
  return { planner, routine, create, run, setDay: (date) => { current = date; } };
}

test('months clamp to the last day and do not drift', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-01-31', 2), '2026-03-31');
  assert.equal(addMonths('2026-11-15', 14), '2028-01-15');
});

test('monthly and yearly routines follow the calendar', async () => {
  const { create, routine, setDay } = await setup('2026-01-31');
  const monthly = await create({ title: 'Pay rent', every: 1, unit: 'months', start: '2026-01-31' });
  assert.equal(monthly.schedule.dueOn, '2026-02-27');
  setDay('2026-03-05');
  const march = await routine();
  assert.equal(march.schedule.current, '2026-02-28');
  assert.equal(march.schedule.next, '2026-03-31');
  const { create: createYearly } = await setup('2026-06-01');
  const yearly = await createYearly({ title: 'Renew passport', every: 1, unit: 'years', start: '2026-06-01' });
  assert.equal(yearly.schedule.dueOn, '2027-05-31');
});

test('a routine that repeats after completion restarts from the completion day', async () => {
  const { create, routine, run, setDay } = await setup('2026-11-01');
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
  const { create, run } = await setup('2026-11-01');
  await create({ title: 'Clean windows', every: 1, unit: 'weeks', start: '2026-11-01', repeat: 'afterCompletion' });
  const postponed = await run('postpone', { days: 3 });
  assert.equal(postponed.schedule.dueOn, '2026-11-10');
  await assert.rejects(run('skip', { skip: true }), { status: 400 });
});

test('a fixed rhythm can be postponed without losing the current date', async () => {
  const { create, routine, run, setDay } = await setup('2026-11-01');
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
  const { create, routine, run, setDay } = await setup('2026-11-23');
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
  const { create, routine, run, setDay } = await setup('2026-10-26');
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
  const { create, routine, run, setDay } = await setup('2026-11-02');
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
  const { create, routine, setDay, run } = await setup('2026-11-01');
  await create({ title: 'Deep clean', every: 14, unit: 'days', start: '2026-11-01', repeat: 'afterCompletion' });
  await run('pause', { from: '2026-11-05', to: '2026-11-11' });
  setDay('2026-11-12');
  assert.equal((await routine()).schedule.dueOn, '2026-11-21');
});

test('tasks and goals can be postponed by days', async () => {
  const { planner } = await setup('2026-11-01');
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task',
    fields: { title: 'Call', date: '2026-11-03', start: '2026-11-01' } });
  const { tasks: [moved] } = await planner.change('me', { action: 'postpone', kind: 'task', id: task.id, days: 7 });
  assert.equal(moved.date, '2026-11-10');
  assert.equal(moved.start, '2026-11-08');
  const { tasks: [undated] } = await planner.change('me', { action: 'save', kind: 'task', id: task.id,
    fields: { title: 'Call', date: '' } });
  await assert.rejects(planner.change('me', { action: 'postpone', kind: 'task', id: undated.id, days: 1 }), { status: 400 });
});

test('a reached goal milestone can be taken back by one day', async () => {
  const { planner, setDay } = await setup('2026-11-01');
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

test('undoing an earlier routine milestone also resets later ones and follows scheduled occurrences', async () => {
  const { create, run, setDay, routine } = await setup('2026-10-26');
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

test('a fixed rhythm can be due on the first day of its period', async () => {
  // Rent on the 1st of every month, bins every other Tuesday.
  const { create, routine, setDay } = await setup('2026-11-30');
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
  const { create, run, routine, setDay } = await setup('2026-12-01');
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
  const { create, routine, setDay } = await setup('2026-11-30');
  await create({ title: 'Bins', start: '2026-12-01', weekdays: [2], every: 2 });
  assert.equal((await routine()).schedule.next, '2026-12-01');
  setDay('2026-12-01');
  assert.equal((await routine()).schedule.dueOn, '2026-12-01');
  assert.equal((await routine()).schedule.next, '2026-12-15', 'the Tuesday in between is skipped');
  setDay('2026-12-08');
  assert.equal((await routine()).schedule.current, null);
});

test('month days include the last day and clamp to short months', async () => {
  const { create, routine, setDay } = await setup('2027-02-01');
  await create({ title: 'Check accounts', start: '2027-02-01', monthDays: [15, 31] });
  setDay('2027-02-15');
  assert.equal((await routine()).schedule.next, '2027-02-28', 'day 31 falls on the last day of February');
  const { create: createLast, routine: last } = await setup('2027-02-01');
  await createLast({ title: 'Month end', start: '2027-02-01', monthDays: [-1, 1] });
  assert.equal((await last()).schedule.next, '2027-02-28');
});

test('the nth weekday of a month and every few months', async () => {
  const { create, routine, setDay } = await setup('2026-12-01');
  await create({ title: 'Team breakfast', start: '2026-12-01', monthWeekday: { nth: 1, weekday: 1 } });
  assert.equal((await routine()).schedule.next, '2026-12-07', 'first Monday of December');
  const { create: createLast, routine: lastFriday } = await setup('2026-12-01');
  await createLast({ title: 'Payday', start: '2026-12-01', monthWeekday: { nth: -1, weekday: 5 } });
  assert.equal((await lastFriday()).schedule.next, '2026-12-25');
  const { create: createQuarterly, routine: quarterly, setDay: setQuarterDay } = await setup('2026-12-01');
  await createQuarterly({ title: 'Quarterly review', start: '2026-12-01', monthDays: [1], every: 3 });
  setQuarterDay('2026-12-02');
  assert.equal((await quarterly()).schedule.next, '2027-03-01');
  setDay('2026-12-07');
  assert.equal((await routine()).schedule.dueOn, '2026-12-07');
});

test('invalid repeat rules are rejected', async () => {
  const { planner } = await setup('2026-12-01');
  const save = (fields) => planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'x', start: '2026-12-01', ...fields } });
  await assert.rejects(save({ monthDays: [0] }), { status: 400 });
  await assert.rejects(save({ monthWeekday: { nth: 5, weekday: 1 } }), { status: 400 });
  await assert.rejects(save({ weekdays: [1], monthDays: [1] }), { status: 400 });
  await assert.rejects(save({ weekdays: [1], every: 60 }), { status: 400 });
  await assert.rejects(save({ monthDays: [31], end: '2026-12-15' }), { status: 400 });
});

test('a goal can take its progress from a measured routine', async () => {
  const { planner, setDay } = await setup('2026-12-01');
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

test('a routine with several times per day is done once every time is ticked', async () => {
  const { create, run, setDay, routine } = await setup('2026-12-01');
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
  const { planner, create, run, setDay, routine } = await setup('2026-12-01');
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

test('the agenda lists what is due on each of the next seven days', async () => {
  // Tuesday 2026-12-01.
  const { planner } = await setup('2026-12-01');
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Dentist', date: '2026-12-03' } });
  await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Gym', start: '2026-12-01', weekdays: [2, 4] } });
  await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Plants', start: '2026-12-01', every: 3, unit: 'days', due: 'start' } });
  const { agenda, tasks, routines } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Paused', start: '2026-12-01', every: 1, unit: 'days', pauses: [{ from: '2026-12-02', to: '2026-12-05' }] } });
  assert.equal(agenda.length, 7);
  const titles = (day) => [...day.tasks.map((id) => tasks.find((t) => t.id === id).title), ...day.routines.map((id) => routines.find((r) => r.id === id).title)];
  assert.deepEqual(titles(agenda[0]), ['Gym', 'Plants', 'Paused']);
  assert.deepEqual(titles(agenda[1]), [], 'Wednesday: nothing, the daily routine is paused');
  assert.deepEqual(titles(agenda[2]), ['Dentist', 'Gym']);
  assert.deepEqual(titles(agenda[3]), ['Plants']);
  assert.deepEqual(titles(agenda[5]), ['Paused'], 'back after the pause on Sunday');
});

test('routines keep a history of their occurrences', async () => {
  const { planner, setDay, create, run } = await setup('2026-12-01');
  const water = await create({ title: 'Water', start: '2026-11-25', every: 1, unit: 'days', measurement: { target: 2, step: 0.5, unit: 'L' } });
  assert.equal(water.logSince, '2026-12-01');
  await run('adjustRoutine', { amount: 2, direction: 1 });
  setDay('2026-12-02');
  await run('adjustRoutine', { amount: 1, direction: 1 });
  setDay('2026-12-04');
  const { routineHistory } = await import('../src/model/routines.mjs');
  const stored = (await planner.read('me')).routines[0];
  const history = routineHistory(stored, '2026-12-04', 6);
  assert.deepEqual(history.map(({ date, state }) => [date, state]), [
    ['2026-12-04', 'open'], ['2026-12-03', 'missed'], ['2026-12-02', 'partial'], ['2026-12-01', 'done'],
    ['2026-11-30', 'unknown'], ['2026-11-29', 'unknown']
  ]);
  assert.deepEqual(stored.log, { '2026-12-01': 2000, '2026-12-02': 1000 });
});

test('weekday routines record ticks and skip days without a date', async () => {
  const { setDay, create, run, routine } = await setup('2026-12-01');
  await create({ title: 'Gym', start: '2026-12-01', weekdays: [2, 4] });
  await run('complete', { done: true });
  setDay('2026-12-03');
  await run('complete', { done: true });
  await run('complete', { done: false });
  const { routineHistory } = await import('../src/model/routines.mjs');
  const history = routineHistory(await routine(), '2026-12-03', 3);
  assert.deepEqual(history.map(({ date, state }) => [date, state]), [['2026-12-03', 'open'], ['2026-12-01', 'done']]);
  // Dates before the start are no occurrences: a routine that has not begun has no history (and nothing red).
  const early = { ...(await routine()), start: '2026-12-10', log: {}, logSince: undefined, lastDone: null };
  assert.deepEqual(routineHistory(early, '2026-12-03', 5), []);
});

test('goals log their value per day', async () => {
  const { planner, setDay } = await setup('2026-12-01');
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { title: 'Books', date: '', progress: 2, target: 12 } });
  assert.deepEqual(goal.log, { '2026-12-01': 2 });
  await planner.change('me', { action: 'adjustGoal', kind: 'goal', id: goal.id, direction: 1 });
  setDay('2026-12-05');
  const { goals: [later] } = await planner.change('me', { action: 'setGoalProgress', kind: 'goal', id: goal.id, progress: 5 });
  assert.deepEqual(later.log, { '2026-12-01': 3, '2026-12-05': 5 });
  const { goals: [edited] } = await planner.change('me', { action: 'save', kind: 'goal', id: goal.id, fields: { title: 'Books!', date: '', progress: 5, target: 12 } });
  assert.deepEqual(edited.log, later.log, 'editing without a new value keeps the log');
});

test('a date moved too far can be moved back, but not before its original day or into the past', async () => {
  const { planner, create, routine, run } = await setup('2026-11-02');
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

test('levels: a daily amount is raised and lowered by hand, today already counts with the new one', async () => {
  const { create, run, setDay, routine } = await setup('2026-11-02');
  const { routineTargetOn } = await import('../src/model/routines.mjs');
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
  const { planner } = await setup('2026-11-01');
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
  const { create, run, setDay, routine } = await setup('2026-11-02');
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
  const { create, run, setDay, routine } = await setup('2026-11-02');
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
  const { planner, create, run, setDay, routine } = await setup('2026-11-02');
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
  const { planner } = await setup('2026-11-01');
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
