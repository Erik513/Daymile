/** What every entry shares: categories, copies, order, restore, limits and saving. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlannerError } from '../../src/model/planner/planner.mjs';
import { plannerOn, taskSetup, settingsPlanner, eventSetup } from '../helpers/planner.mjs';

test('two open tabs can save concurrently and share the result', async () => {
  const { open } = await plannerOn();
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

test('validation messages carry an English and a German text', async () => {
  const { open } = await plannerOn();
  const error = await open().change('me', { action: 'save', kind: 'task', fields: { title: '', date: '' } }).catch((caught) => caught);
  assert.ok(error instanceof PlannerError);
  assert.equal(error.status, 400);
  assert.match(error.message, /^The title must contain/);
  assert.match(error.germanMessage, /^Der Titel darf/);
});

test('categories work with legacy workspaces and are shared by all three entry types', async () => {
  const { open, repository } = await plannerOn();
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
  const { open, repository } = await plannerOn();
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
  const { open } = await plannerOn();
  const planner = open();
  await assert.rejects(planner.change('me', {
    action: 'save', kind: 'task', fields: { title: '', date: '', newCategoryName: 'Health' }
  }), { status: 400 });
  assert.deepEqual((await planner.read('me')).categories, []);
  await planner.change('me', { action: 'saveCategory', name: 'Health' });
  await assert.rejects(planner.change('me', { action: 'saveCategory', name: 'HEALTH' }), { status: 409 });
  assert.equal((await planner.read('me')).categories.length, 1);
});

test('entries can be marked important in the editor or with a quick toggle', async () => {
  const planner = await taskSetup();
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Tax return', date: '', important: true } });
  assert.equal(task.important, true);
  const { tasks: [kept] } = await planner.change('me', { action: 'save', kind: 'task', id: task.id, fields: { title: 'Tax return', date: '' } });
  assert.equal(kept.important, true, 'editing without the field keeps the flag');
  const { tasks: [cleared] } = await planner.change('me', { action: 'setImportant', kind: 'task', id: task.id, important: false });
  assert.equal(Object.hasOwn(cleared, 'important'), false);
  const { routines: [routine] } = await planner.change('me', { action: 'save', kind: 'routine', fields: { title: 'Pills', start: '2026-12-01', every: 1, unit: 'days' } });
  assert.equal((await planner.change('me', { action: 'setImportant', kind: 'routine', id: routine.id, important: true })).routines[0].important, true);
  await assert.rejects(planner.change('me', { action: 'setImportant', kind: 'routine', id: routine.id, important: 'yes' }), { status: 400 });
});

test('duplicating copies settings but not progress', async () => {
  const planner = await taskSetup();
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: {
    title: 'Pack', date: '2026-12-05', important: true, checklist: [{ title: 'Shirts' }, { title: 'Shoes' }] } });
  await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: task.id, itemId: task.checklist[0].id, done: true });
  const { tasks } = await planner.change('me', { action: 'duplicate', kind: 'task', id: task.id, title: 'Pack (copy)' });
  const [original, copy] = tasks;
  assert.equal(copy.title, 'Pack (copy)');
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.date, '2026-12-05');
  assert.equal(copy.important, true);
  assert.deepEqual(copy.checklist.map(({ title, done }) => [title, done]), [['Shirts', false], ['Shoes', false]]);
  assert.notEqual(copy.checklist[0].id, original.checklist[0].id);

  const { routines: [routine] } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Run', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' }, milestones: [{ target: 3 }] } });
  await planner.change('me', { action: 'adjustRoutine', kind: 'routine', id: routine.id, occurrence: '2026-12-01', amount: 5, direction: 1 });
  const { routines: [, routineCopy] } = await planner.change('me', { action: 'duplicate', kind: 'routine', id: routine.id });
  assert.equal(routineCopy.schedule.done, false);
  assert.equal(routineCopy.schedule.amount, 0);
  assert.equal(routineCopy.milestones[0].reachedOn, null);

  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { title: 'Weight', date: '', direction: 'decrease', progress: 85, startValue: 90, target: 80 } });
  const { goals: [, goalCopy] } = await planner.change('me', { action: 'duplicate', kind: 'goal', id: goal.id });
  assert.equal(goalCopy.progress, 90, 'a decreasing goal restarts at its start value');
});

test('each entry type holds up to 1000 entries', async () => {
  const planner = await taskSetup();
  // Fill the list up to the limit through the normal save command.
  for (let i = 0; i < 1000; i++) {
    await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Task ' + i, date: '' } });
  }
  const { tasks } = await planner.read('me');
  assert.equal(tasks.length, 1000);
  await assert.rejects(planner.change('me', { action: 'save', kind: 'task', fields: { title: 'One too many', date: '' } }), { status: 400 });
  await assert.rejects(planner.change('me', { action: 'duplicate', kind: 'task', id: tasks[0].id }), { status: 400 });
});

test('a deleted entry can be restored at its old position with its progress and links', async () => {
  const planner = await taskSetup();
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'First', date: '' } });
  const { tasks } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Second', date: '',
    checklist: [{ title: 'a' }, { title: 'b' }] } });
  const second = tasks[1];
  await planner.change('me', { action: 'toggleChecklistItem', kind: 'task', id: second.id, itemId: second.checklist[0].id, done: true });
  await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Third', date: '' } });
  const stored = ({ status, ...task }) => task;
  const before = (await planner.read('me')).tasks;
  await planner.change('me', { action: 'delete', kind: 'task', id: second.id });
  const { tasks: restored } = await planner.change('me', { action: 'restoreEntry', kind: 'task', entry: stored(before[1]), index: 1 });
  assert.deepEqual(restored.map(({ title }) => title), ['First', 'Second', 'Third']);
  assert.equal(restored[1].checklist[0].done, true, 'progress comes back');
  const { tasks: again } = await planner.change('me', { action: 'restoreEntry', kind: 'task', entry: stored(before[1]), index: 1 });
  assert.equal(again.length, 3, 'restoring twice does not duplicate');
  await assert.rejects(planner.change('me', { action: 'restoreEntry', kind: 'task', entry: { id: 'x' } }), { status: 400 });

  const { routines: [run] } = await planner.change('me', { action: 'save', kind: 'routine', fields: {
    title: 'Run', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' } } });
  const { goals: [goal] } = await planner.change('me', { action: 'save', kind: 'goal', fields: { title: 'Distance', date: '', progress: 0, target: 100, linkedRoutineId: run.id } });
  const { status, schedule, ...storedRun } = (await planner.read('me')).routines[0];
  await planner.change('me', { action: 'delete', kind: 'routine', id: run.id });
  const { goals } = await planner.change('me', { action: 'restoreEntry', kind: 'routine', entry: storedRun, index: 0, linkedGoals: [goal.id] });
  assert.equal(goals[0].linkedRoutineId, run.id, 'the goal follows the restored routine again');
});

test('entries can be moved before or after another entry', async () => {
  const planner = await taskSetup();
  for (const title of ['A', 'B', 'C']) await planner.change('me', { action: 'save', kind: 'task', fields: { title, date: '' } });
  const ids = Object.fromEntries((await planner.read('me')).tasks.map(({ id, title }) => [title, id]));
  const order = async (command) => (await planner.change('me', { action: 'reorder', kind: 'task', ...command })).tasks.map(({ title }) => title);
  assert.deepEqual(await order({ id: ids.C, targetId: ids.A, place: 'before' }), ['C', 'A', 'B']);
  assert.deepEqual(await order({ id: ids.C, targetId: ids.B, place: 'after' }), ['A', 'B', 'C']);
  await assert.rejects(planner.change('me', { action: 'reorder', kind: 'task', id: ids.A, targetId: ids.A, place: 'after' }), { status: 400 });
  await assert.rejects(planner.change('me', { action: 'reorder', kind: 'task', id: ids.A, targetId: ids.B, place: 'sideways' }), { status: 400 });
});

test('categories can carry a color that can be changed and cleared', async () => {
  const service = await settingsPlanner('2026-11-10T12:00:00Z');
  const { categories: [category] } = await service.change('me', { action: 'saveCategory', name: 'Work', color: 'blue' });
  assert.equal(category.color, 'blue');
  const renamed = await service.change('me', { action: 'saveCategory', id: category.id, name: 'Office' });
  assert.deepEqual(renamed.categories, [{ id: category.id, name: 'Office', color: 'blue' }]);
  const cleared = await service.change('me', { action: 'saveCategory', id: category.id, name: 'Office', color: '' });
  assert.deepEqual(cleared.categories, [{ id: category.id, name: 'Office' }]);
  await assert.rejects(service.change('me', { action: 'saveCategory', name: 'Home', color: 'neon' }), { status: 400 });
});

test('the note of any entry can be changed on its own', async () => {
  const { planner, save } = await eventSetup('2026-12-04');
  const { events: [event] } = await save({ title: 'Zahnarzt', date: '2026-12-07' });
  let data = await planner.change('me', { action: 'setNotes', kind: 'event', id: event.id, notes: '  Versichertenkarte mitnehmen  ' });
  assert.equal(data.events[0].notes, 'Versichertenkarte mitnehmen');
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Anrufen', date: '' } });
  data = await planner.change('me', { action: 'setNotes', kind: 'task', id: task.id, notes: '' });
  assert.equal(data.tasks[0].notes, '');
  await assert.rejects(planner.change('me', { action: 'setNotes', kind: 'task', id: task.id, notes: 'x'.repeat(1001) }), /1000/);
});
