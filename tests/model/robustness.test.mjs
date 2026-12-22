/**
 * Robustness: every command is fed invalid values, field by field. A command may succeed or be refused with a
 * PlannerError, but it must never crash with another error, and the stored planner must stay readable and valid.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository, STORAGE_KEY } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

const GARBAGE = [undefined, null, '', ' ', 'abc', '<img src=x onerror=alert(1)>', '9'.repeat(400), 0, -1, 1e308, -1e308, NaN, Infinity, 0.0001, 1e-9, 7.77777, true, false,
  [], [1, 2, 3], ['x'], [null], {}, { a: 1 }, JSON.parse('{"__proto__": {"polluted": 1}}'), '__proto__', 'constructor', '2026-13-45', '2026-02-30', '0000-00-00', '9999-12-31', '1000-01-01', '25:61', '\u0000', '😀'.repeat(200)];

const DAY = '2026-12-01';
const base = () => ({ now: new Date(DAY + 'T12:00:00Z') });

/** A planner on its own storage; with `saved` it starts from that stored planner. */
function plannerOn(saved) {
  const storage = memoryStorage();
  if (saved) storage.setItem(STORAGE_KEY, saved);
  const planner = plannerService(browserRepository(storage), () => base().now);
  return { planner, storage, change: (command) => planner.change('me', command) };
}

async function setup() {
  const { planner, storage, change } = plannerOn();
  await planner.change('me', { action: 'clearExamples' });
  let data = await change({ action: 'saveCategory', name: 'Sport', color: 'blue' });
  const category = data.categories[0];
  data = await change({ action: 'save', kind: 'task', fields: { title: 'Aufgabe', date: DAY, categoryIds: [category.id], checklist: [{ title: 'Eins' }] } });
  data = await change({ action: 'save', kind: 'routine', fields: { title: 'Routine', start: '2026-11-20', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' }, milestones: [{ target: 3, days: 2 }] } });
  data = await change({ action: 'save', kind: 'goal', fields: { title: 'Ziel', date: '', direction: 'decrease', target: 70, progress: 80, startValue: 80, milestones: [{ target: 75, days: 1 }] } });
  data = await change({ action: 'savePlan', plan: { name: 'Plan', days: [{ name: 'A', weekdays: [1], exercises: [{ name: 'Kniebeuge', sets: 3, reps: 8, unit: 'reps', weight: 50 }] }] } });
  data = await change({ action: 'logWeight', weight: 80.5 });
  data = await change({ action: 'saveTemplate', kind: 'task', id: data.tasks[0].id, name: 'Vorlage' });
  return { planner, change, data, saved: storage.getItem(STORAGE_KEY) };
}

/** Valid commands to mutate, built from the ids in the current data. */
function bases(data) {
  const [task] = data.tasks;
  const [routine] = data.routines;
  const [goal] = data.goals;
  const [plan] = data.fitness.plans;
  const [day] = plan.days;
  const [exercise] = day.exercises;
  const [template] = data.templates;
  const [category] = data.categories;
  const task$ = { kind: 'task', id: task.id };
  const routine$ = { kind: 'routine', id: routine.id };
  const goal$ = { kind: 'goal', id: goal.id };
  return {
    saveTask: { action: 'save', kind: 'task', id: task.id, fields: { title: 'Neu', date: DAY, start: '', startTime: '', dueTime: '', notes: 'n', important: true, categoryIds: [category.id], checklist: [{ title: 'a' }], measurement: null } },
    saveRoutine: { action: 'save', kind: 'routine', id: routine.id, fields: { title: 'Neu', start: '2026-11-20', end: '', every: 2, unit: 'weeks', repeat: 'fixed', due: 'end', times: ['08:00'], pauses: [{ from: '2026-12-10', to: '2026-12-12' }], weekdays: null, monthDays: null, monthWeekday: null, measurement: { target: 3, step: 1, unit: 'x' }, milestones: [{ target: 2, days: 1 }], dueTime: '10:00', notes: '' } },
    saveGoal: { action: 'save', kind: 'goal', id: goal.id, fields: { title: 'Neu', date: '2027-01-01', direction: 'increase', target: 10, progress: 2, step: 1, unit: 'kg', milestones: [{ target: 5, days: 2 }], linkedRoutineId: '', fitnessSource: null } },
    newTask: { action: 'save', kind: 'task', fields: { title: 'Zweite', date: '', categoryIds: [], checklist: [] } },
    completeTask: { action: 'complete', ...task$, done: true },
    completeRoutine: { action: 'complete', ...routine$, occurrence: DAY, done: true },
    adjustTask: { action: 'adjustTask', ...task$, amount: 1, direction: 1 },
    adjustRoutine: { action: 'adjustRoutine', ...routine$, occurrence: DAY, amount: 1, direction: 1 },
    adjustGoal: { action: 'adjustGoal', ...goal$, direction: 1 },
    setGoalProgress: { action: 'setGoalProgress', ...goal$, progress: 75 },
    postponeTask: { action: 'postpone', ...task$, days: 2 },
    postponeRoutine: { action: 'postpone', ...routine$, occurrence: DAY, days: 2, scope: 'once' },
    skip: { action: 'skip', ...routine$, occurrence: DAY, skip: true },
    pause: { action: 'pause', ...routine$, from: '2026-12-05', to: '2026-12-08' },
    resume: { action: 'resume', ...routine$ },
    toggleTime: { action: 'toggleTime', ...routine$, occurrence: DAY, time: '08:00', done: true },
    toggleChecklist: { action: 'toggleChecklistItem', ...task$, itemId: task.checklist[0].id, done: true },
    duplicate: { action: 'duplicate', ...task$, title: 'Kopie' },
    reorder: { action: 'reorder', ...task$, targetId: task.id, place: 'after' },
    setImportant: { action: 'setImportant', ...task$, important: true },
    undoMilestone: { action: 'undoMilestone', ...goal$ },
    restoreEntry: { action: 'restoreEntry', kind: 'task', entry: { ...JSON.parse(JSON.stringify(task)), id: 'restored' }, index: 0, linkedGoals: [] },
    saveSettings: { action: 'saveSettings', settings: { dayStart: '04:00', dueSoonDays: 3, taskRetentionDays: 7, timeZone: 'Europe/Berlin' } },
    saveCategory: { action: 'saveCategory', name: 'Neu', color: 'red' },
    editCategory: { action: 'saveCategory', id: category.id, name: 'Umbenannt', color: 'green' },
    deleteCategory: { action: 'deleteCategory', id: category.id },
    logWeight: { action: 'logWeight', date: DAY, weight: 81.2 },
    logSteps: { action: 'logSteps', date: DAY, steps: 8123 },
    followSteps: { action: 'save', kind: 'routine', id: routine.id, fields: { title: 'Schritte', start: '2026-11-20', every: 1, unit: 'days', measurement: { target: 10000, step: 500, unit: 'Schritte' }, fitnessSource: { type: 'steps' } } },
    stepsGoal: { action: 'save', kind: 'goal', fields: { title: 'Schritte', date: '', direction: 'increase', target: 50000, progress: 0, step: 1000, unit: 'Schritte', fitnessSource: { type: 'steps', metric: 'best' } } },
    deleteWeight: { action: 'deleteWeight', date: DAY },
    saveDay: { action: 'saveDay', date: DAY, weight: 80, marks: { trained: 2, alcohol: true, sick: false } },
    setMark: { action: 'setMark', date: DAY, mark: 'trained', value: 2 },
    deleteDay: { action: 'deleteDay', date: DAY },
    savePlan: { action: 'savePlan', id: plan.id, plan: { name: 'Neu', days: [{ id: day.id, name: 'B', weekdays: [2, 4], exercises: [{ id: exercise.id, name: 'Rudern', sets: 4, reps: 10, unit: 'seconds', weight: 20 }] }] } },
    newPlan: { action: 'savePlan', plan: { name: 'Zweiter', days: [{ name: 'A', exercises: [] }] } },
    deletePlan: { action: 'deletePlan', id: plan.id },
    logSession: { action: 'logSession', planId: plan.id, dayId: day.id, done: true },
    setExerciseValue: { action: 'setExerciseValue', planId: plan.id, dayId: day.id, exerciseId: exercise.id, weight: 55, reps: 9 },
    importWeights: { action: 'importWeights', weights: { '2026-11-01': 79 }, marks: { '2026-11-01': { trained: 1 } } },
    saveTemplate: { action: 'saveTemplate', kind: 'task', id: task.id, name: 'Neu' },
    deleteTemplate: { action: 'deleteTemplate', id: template.id }
  };
}

/** Single-field mutations of `value` (recursive into plain objects and the first array element). */
function* mutations(value, path = []) {
  for (const garbage of GARBAGE) yield { path, value: garbage };
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of Object.keys(value)) yield* mutations(value[key], [...path, key]);
  } else if (Array.isArray(value) && value[0] && typeof value[0] === 'object') {
    for (const key of Object.keys(value[0])) yield* mutations(value[0][key], [...path, 0, key]);
  }
}

function apply(command, { path, value }) {
  const copy = structuredClone(command);
  let target = copy;
  for (const key of path.slice(0, -1)) target = target[key];
  if (path.length) target[path.at(-1)] = value;
  else return value;
  return copy;
}

const harmless = (error) => error?.name === 'PlannerError' || Number.isInteger(error?.status);

test('no command crashes or damages the planner when a field holds an invalid value', async () => {
  const failures = [];
  const { data, saved } = await setup();
  const commands = bases(data);
  let attempts = 0;
  for (const [name, probe] of Object.entries(commands)) {
    for (const mutation of mutations(probe)) {
      // A fresh copy of the same planner per attempt keeps attempts independent (and the ids the commands use valid).
      const fresh = plannerOn(saved);
      const command = apply(probe, mutation);
      attempts++;
      try {
        await fresh.change(command);
      } catch (error) {
        if (!harmless(error)) failures.push(name + ' ' + mutation.path.join('.') + ' = ' + JSON.stringify(mutation.value)?.slice(0, 40) + ' → ' + error.name + ': ' + error.message);
        continue;
      }
      try {
        await fresh.planner.read('me');
      } catch (error) {
        failures.push(name + ' ' + mutation.path.join('.') + ' = ' + JSON.stringify(mutation.value)?.slice(0, 40) + ' damaged the planner: ' + error.message);
      }
    }
  }
  assert.ok(attempts > 1000, 'many attempts were made: ' + attempts);
  assert.equal({}.polluted, undefined, 'no prototype was polluted');
  assert.deepEqual(failures.slice(0, 25), [], failures.length + ' of ' + attempts + ' attempts failed');
});

test('completely invalid commands are refused cleanly', async () => {
  const { change, planner } = await setup();
  for (const command of [undefined, null, 5, 'x', [], {}, { action: 'nope' }, { action: 'save' }, { action: 'save', kind: 'nope' }, { action: 'save', kind: 'task' },
    { action: 'save', kind: 'task', fields: null }, { action: 'save', kind: '__proto__', fields: {} }, { action: 'constructor' }, { action: '__proto__', kind: 'task' },
    { action: 'delete', kind: 'task', id: '../../x' }, { action: 'complete', kind: 'goal', id: 'x', done: true }]) {
    await assert.rejects(change(command), (error) => harmless(error), JSON.stringify(command));
  }
  await planner.read('me');
});

test('dates far outside a lifetime are refused, and ones that are already stored can still be read', async () => {
  const { change, planner } = await setup();
  for (const date of ['9999-12-31', '3000-01-01', '1899-12-31']) {
    await assert.rejects(change({ action: 'save', kind: 'task', fields: { title: 'Weit weg', date } }), (error) => harmless(error), date);
  }
  await change({ action: 'save', kind: 'task', fields: { title: 'Noch erlaubt', date: '2999-12-31', dueTime: '23:59' } });
  // Stored by an earlier version, which accepted them: such a date once made the whole planner unreadable.
  const { storage } = plannerOn((await setup()).saved);
  const stored = JSON.parse(storage.getItem(STORAGE_KEY));
  stored.content.tasks[0].date = '9999-12-31';
  stored.content.events.push({ id: 'far', title: 'Fern', date: '9999-12-31', recurrence: 'monthly', start: '', startTime: '', dueTime: '' });
  const old = plannerOn(JSON.stringify(stored));
  const data = await old.planner.read('me');
  assert.equal(data.tasks[0].date, '9999-12-31');
  await planner.read('me');
});

