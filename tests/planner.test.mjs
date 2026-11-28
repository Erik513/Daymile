import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { workspaceRepository } from '../src/data/workspace.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { servePlanner } from '../src/ui/server.mjs';

const schema = readFileSync(new URL('../drizzle/0000_workspace.sql', import.meta.url), 'utf8');

function fixture() {
  const database = new DatabaseSync(':memory:');
  database.exec(schema);
  const repository = workspaceRepository(database, false);
  let day = '2026-10-23';
  const open = () => plannerService(repository, () => new Date(day + 'T12:00:00Z'));
  return { repository, open, setDay: (date) => { day = date; } };
}

test('an interval stays due through daylight saving time and opens again after fourteen calendar days', async () => {
  const { open, setDay } = fixture();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const { routines: [routine] } = await planner.change('me', {
    action: 'save', kind: 'routine',
    fields: { title: 'Wasserfilter reinigen', every: 2, unit: 'weeks', start: '2026-10-23' }
  });
  assert.equal(routine.schedule.next, '2026-11-06');
  setDay('2026-10-27');
  const completed = await planner.change('me', {
    action: 'complete', kind: 'routine', id: routine.id, occurrence: routine.schedule.current, done: true
  });
  assert.equal(completed.routines[0].schedule.completedOn, '2026-10-27');
  setDay('2026-11-05');
  assert.equal((await planner.read('me')).routines[0].schedule.done, true);
  setDay('2026-11-06');
  assert.deepEqual((await planner.read('me')).routines[0].schedule, {
    current: '2026-11-06', next: '2026-11-20', done: false, completedOn: null
  });
  await assert.rejects(planner.change('me', {
    action: 'complete', kind: 'routine', id: routine.id, occurrence: routine.schedule.current, done: true
  }), { status: 409 });
});

test('daily routines roll over at midnight in the workspace time zone', async () => {
  const { repository } = fixture();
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
  const { open, setDay } = fixture();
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

test('a shared cutoff counts post-midnight completions toward the previous day', async () => {
  const { repository } = fixture();
  let time = new Date('2026-11-27T22:50:00Z');
  const desktop = plannerService(repository, () => time);
  const phone = plannerService(repository, () => time);
  await desktop.change('me', { action: 'clearExamples' });
  await desktop.change('me', { action: 'saveDayStart', dayStart: '04:00' });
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
  assert.equal((await phone.read('another account')).today, '2026-11-28');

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

  await assert.rejects(phone.change('me', { action: 'saveDayStart', dayStart: '24:00' }), { status: 400 });
  assert.equal((await desktop.read('me')).dayStart, '04:00');
});

test('a cutoff within the Berlin clock change rolls over only once', async () => {
  const { repository } = fixture();
  let time = new Date('2026-03-29T01:29:59Z');
  const planner = plannerService(repository, () => time);
  const springBefore = await planner.change('me', { action: 'saveDayStart', dayStart: '02:30' });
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

test('two clients can save concurrently and share the result while other accounts stay separate', async () => {
  const { open } = fixture();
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
  assert.ok((await phone.read('other')).tasks.every((entry) => entry.sample));
});

test('a goal can be created, progressed, edited, and removed', async () => {
  const { open } = fixture();
  const planner = open();
  await planner.change('me', { action: 'clearExamples' });
  const fields = { title: 'Bücher lesen', date: '', target: 3, progress: 0, unit: 'Bücher' };
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields });
  const { goals: [increased] } = await planner.change('me', { action: 'increment', kind: 'goal', id: goal.id });
  assert.equal(increased.progress, 1);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'goal', id: goal.id,
    fields: { ...fields, progress: 4 } }), { status: 400 });
  const { goals: [edited] } = await planner.change('me', { action: 'save', kind: 'goal', id: goal.id,
    fields: { ...fields, progress: 2 } });
  assert.equal(edited.progress, 2);
  const { goals } = await planner.change('me', { action: 'delete', kind: 'goal', id: goal.id });
  assert.deepEqual(goals, []);
});

test('the API requires a workspace identity and accepts changes only from the app origin', async () => {
  const { repository } = fixture();
  const url = 'https://test.invalid/api/planner';
  assert.equal((await servePlanner(new Request(url), {}, null, repository)).status, 401);
  const write = (origin) => new Request(url, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'clearExamples' })
  });
  assert.equal((await servePlanner(write('https://other.invalid'), {}, 'me', repository)).status, 403);
  assert.equal((await servePlanner(write('https://test.invalid'), {}, 'me', repository)).status, 200);
  const response = await servePlanner(new Request(url), {}, 'me', repository);
  assert.deepEqual((await response.json()).tasks, []);
});

test('validation messages follow the selected UI language', async () => {
  const { repository } = fixture();
  const validate = async (language) => {
    const request = new Request('https://test.invalid/api/planner', {
      method: 'POST',
      headers: { 'accept-language': language, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'save', kind: 'task', fields: { title: '', date: '' } })
    });
    const response = await servePlanner(request, {}, 'me', repository);
    assert.equal(response.status, 400);
    return (await response.json()).message;
  };
  assert.match(await validate('en'), /^The title must contain/);
  assert.match(await validate('de'), /^Der Titel darf/);
});

test('categories work with legacy workspaces and are shared by all three entry types', async () => {
  const { open, repository } = fixture();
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
  assert.equal(entry.categoryId, category.id);

  const routine = await planner.change('me', {
    action: 'save', kind: 'routine',
    fields: { title: 'Walk', every: 1, unit: 'days', start: '2026-10-23', newCategoryName: 'HEALTH' }
  });
  assert.equal(routine.categories.length, 1);
  assert.equal(routine.routines[0].categoryId, category.id);
  await planner.change('me', {
    action: 'save', kind: 'goal',
    fields: { title: 'Walk 100 km', date: '', target: 100, progress: 0, categoryId: category.id }
  });

  const updated = await planner.change('me', { action: 'save', kind: 'task', id: entry.id, fields: task });
  assert.equal(updated.tasks[0].categoryId, category.id);
  const renamed = await planner.change('me', { action: 'saveCategory', id: category.id, name: 'Wellbeing' });
  assert.deepEqual(renamed.categories, [{ id: category.id, name: 'Wellbeing' }]);
  assert.ok(['tasks', 'routines', 'goals'].every((key) => renamed[key][0].categoryId === category.id));

  const removed = await planner.change('me', { action: 'deleteCategory', id: category.id });
  assert.deepEqual(removed.categories, []);
  assert.ok(['tasks', 'routines', 'goals'].every((key) => removed[key].length === 1 && !removed[key][0].categoryId));
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'task', fields: { ...task, categoryId: category.id }
  }), { status: 404 });
});

test('invalid entries and duplicate category names leave the shared workspace intact', async () => {
  const { open } = fixture();
  const planner = open();
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'task', fields: { title: '', date: '', newCategoryName: 'Health' }
  }), { status: 400 });
  assert.deepEqual((await planner.read('me')).categories, []);
  await planner.change('me', { action: 'saveCategory', name: 'Health' });
  await assert.rejects(planner.change('me', { action: 'saveCategory', name: 'HEALTH' }), { status: 409 });
  assert.equal((await planner.read('me')).categories.length, 1);
  assert.deepEqual((await planner.read('another account')).categories, []);
});
