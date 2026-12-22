import { exerciseFields } from '../../src/model/fitness/validation.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { contentFromSnapshot } from '../../src/model/planner/snapshot.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

async function fixture() {
  const repository = browserRepository(memoryStorage());
  let day = '2026-12-01';
  const planner = plannerService(repository, () => new Date(day + 'T12:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  return { planner, setDay: (date) => { day = date; }, change: (command) => planner.change('me', command) };
}

const plan = {
  name: 'Push Pull',
  days: [
    { name: 'Push', weekdays: [1, 4], exercises: [
      { name: 'Bankdrücken', sets: 3, reps: 8, unit: 'reps', weight: 60 },
      { name: 'Liegestütze', sets: 3, reps: 15, unit: 'reps', weight: 0 }] },
    { name: 'Pull', exercises: [{ name: 'Klimmzüge', sets: 3, reps: 6, unit: 'reps', weight: 0 }] }
  ]
};

test('body weight is logged per day, validated, and can be removed', async () => {
  const { change, setDay } = await fixture();
  let data = await change({ action: 'logWeight', weight: 82.4 });
  assert.deepEqual(data.fitness.weights, { '2026-12-01': 82.4 });
  setDay('2026-12-03');
  data = await change({ action: 'logWeight', weight: 81.9 });
  data = await change({ action: 'logWeight', date: '2026-12-02', weight: 82.1 });
  assert.deepEqual(Object.keys(data.fitness.weights).sort(), ['2026-12-01', '2026-12-02', '2026-12-03']);
  await assert.rejects(change({ action: 'logWeight', weight: 5 }), /between/);
  await assert.rejects(change({ action: 'logWeight', date: '2026-12-09', weight: 80 }), /future/);
  data = await change({ action: 'deleteWeight', date: '2026-12-03' });
  assert.deepEqual(Object.keys(data.fitness.weights), ['2026-12-01', '2026-12-02']);
});

test('a goal that follows the body weight takes every new value', async () => {
  const { change } = await fixture();
  await change({ action: 'logWeight', weight: 85 });
  let data = await change({ action: 'save', kind: 'goal', fields: {
    title: 'Auf 80 kg', date: '', direction: 'decrease', progress: 85, startValue: 85, target: 80, unit: 'kg', fitnessSource: { type: 'bodyweight' } } });
  assert.deepEqual(data.goals[0].fitnessSource, { type: 'bodyweight' });
  data = await change({ action: 'logWeight', weight: 83.5 });
  assert.equal(data.goals[0].progress, 83.5);
  data = await change({ action: 'logWeight', weight: 82 });
  assert.equal(data.goals[0].progress, 82);
  // Editing the goal keeps the link unless it is switched off.
  data = await change({ action: 'save', kind: 'goal', id: data.goals[0].id, fields: { title: 'Auf 79 kg', date: '', direction: 'decrease', progress: 82, target: 79 } });
  assert.deepEqual(data.goals[0].fitnessSource, { type: 'bodyweight' });
  data = await change({ action: 'save', kind: 'goal', id: data.goals[0].id, fields: { title: 'Auf 79 kg', date: '', direction: 'decrease', progress: 82, target: 79, fitnessSource: null } });
  assert.equal(data.goals[0].fitnessSource, undefined);
});

test('a training plan keeps its exercises and history when edited', async () => {
  const { change, setDay } = await fixture();
  let data = await change({ action: 'savePlan', plan });
  const [saved] = data.fitness.plans;
  assert.equal(saved.days.length, 2);
  assert.deepEqual(saved.days[0].weekdays, [1, 4]);
  assert.equal(saved.days[1].weekdays, undefined);
  const bench = saved.days[0].exercises[0];
  assert.deepEqual(bench.log, { '2026-12-01': 60 });

  setDay('2026-12-05');
  const edited = structuredClone(saved);
  edited.days[0].exercises[0].weight = 62.5;
  edited.days[1].exercises.push({ name: 'Rudern', sets: 3, reps: 10, unit: 'reps', weight: 40 });
  data = await change({ action: 'savePlan', id: saved.id, plan: edited });
  const [bench2] = data.fitness.plans[0].days[0].exercises;
  assert.equal(bench2.id, bench.id);
  assert.deepEqual(bench2.log, { '2026-12-01': 60, '2026-12-05': 62.5 });
  assert.equal(data.fitness.plans[0].days[1].exercises.length, 2);

  await assert.rejects(change({ action: 'savePlan', plan: { name: 'Leer', days: [] } }), /training days/);
  await assert.rejects(change({ action: 'savePlan', plan: { name: 'X', days: [{ name: 'A', exercises: [{ name: 'Y', sets: 0, reps: 5 }] }] } }), /sets/);
});

test('trainings are marked per day and can be taken back', async () => {
  const { change } = await fixture();
  let data = await change({ action: 'savePlan', plan });
  const [{ id: planId, days: [push] }] = data.fitness.plans;
  data = await change({ action: 'logSession', planId, dayId: push.id, done: true });
  assert.deepEqual(data.fitness.sessions, { '2026-12-01': [push.id] });
  data = await change({ action: 'logSession', planId, dayId: push.id, done: true });
  assert.deepEqual(data.fitness.sessions['2026-12-01'], [push.id]);
  data = await change({ action: 'logSession', planId, dayId: push.id, done: false });
  assert.deepEqual(data.fitness.sessions, {});
  await assert.rejects(change({ action: 'logSession', planId, dayId: 'nope', done: true }), /no longer exists/);
});

test('a goal from an exercise follows its weight and loses the link when the exercise goes', async () => {
  const { change, setDay } = await fixture();
  let data = await change({ action: 'savePlan', plan });
  const [{ id: planId, days: [push] }] = data.fitness.plans;
  const bench = push.exercises[0];
  data = await change({ action: 'save', kind: 'goal', fields: {
    title: 'Bankdrücken 80 kg', date: '', progress: 60, target: 80, unit: 'kg', fitnessSource: { type: 'exercise', id: bench.id, metric: 'weight' } } });
  setDay('2026-12-08');
  data = await change({ action: 'setExerciseValue', planId, dayId: push.id, exerciseId: bench.id, weight: 65 });
  assert.equal(data.goals[0].progress, 65);
  assert.equal(data.fitness.plans[0].days[0].exercises[0].weight, 65);
  await assert.rejects(change({ action: 'save', kind: 'goal', fields: {
    title: 'Kaputt', date: '', progress: 0, target: 5, fitnessSource: { type: 'exercise', id: 'missing', metric: 'weight' } } }), /where the progress comes from/);
  const without = structuredClone(data.fitness.plans[0]);
  without.days[0].exercises.shift();
  data = await change({ action: 'savePlan', id: planId, plan: without });
  assert.equal(data.goals[0].fitnessSource, undefined);
  assert.equal(data.goals[0].progress, 65);
});

test('a goal cannot follow both a routine and a fitness value', async () => {
  const { change } = await fixture();
  let data = await change({ action: 'save', kind: 'routine', fields: { title: 'Laufen', start: '2026-12-01', every: 1, unit: 'days', measurement: { target: 5, step: 1, unit: 'km' } } });
  await assert.rejects(change({ action: 'save', kind: 'goal', fields: {
    title: 'Beides', date: '', progress: 0, target: 10, linkedRoutineId: data.routines[0].id, fitnessSource: { type: 'bodyweight' } } }), /either a routine or a fitness/);
});

test('templates keep an entry\'s settings without its progress or dates', async () => {
  const { change } = await fixture();
  let data = await change({ action: 'save', kind: 'routine', fields: {
    title: 'Wasser trinken', start: '2026-12-01', end: '2027-01-01', every: 1, unit: 'days', measurement: { target: 2, step: 0.25, unit: 'l' } } });
  const [routine] = data.routines;
  await change({ action: 'adjustRoutine', kind: 'routine', id: routine.id, occurrence: routine.schedule.current, amount: 0.5, direction: 1 });
  data = await change({ action: 'saveTemplate', kind: 'routine', id: routine.id, name: 'Wasser' });
  const [template] = data.templates;
  assert.equal(template.name, 'Wasser');
  assert.equal(template.entry.title, 'Wasser trinken');
  assert.equal(template.entry.end, undefined);
  assert.equal(template.entry.measurement.amount, 0);
  assert.equal(template.entry.measurement.target, 2000);
  assert.notEqual(template.entry.id, routine.id);
  // Templates survive a backup.
  const restored = contentFromSnapshot(JSON.parse(JSON.stringify(data)));
  assert.equal(restored.templates.length, 1);
  data = await change({ action: 'deleteTemplate', id: template.id });
  assert.deepEqual(data.templates, []);
  await assert.rejects(change({ action: 'deleteTemplate', id: template.id }), /already been removed/);
});

test('fitness data survives a backup', async () => {
  const { change } = await fixture();
  await change({ action: 'savePlan', plan });
  const data = await change({ action: 'logWeight', weight: 80 });
  const restored = contentFromSnapshot(JSON.parse(JSON.stringify(data)));
  assert.equal(restored.fitness.plans.length, 1);
  assert.deepEqual(restored.fitness.weights, { '2026-12-01': 80 });
});

test('weights are read from lines with different date and number formats', async () => {
  const { parseWeights } = await import('../../src/model/fitness/weight-import.mjs');
  const text = ['Datum;Gewicht', '2026-11-30;82,4', '1.12.2026 81.9 kg', '02.12.26\t81,5', '29.2.2026;80', '2026-12-05;80', 'kein Datum 80', '2026-11-28;5', '', 'Notiz'].join('\r\n');
  const { weights, skipped } = parseWeights(text, '2026-12-03');
  assert.deepEqual(weights, { '2026-11-30': 82.4, '2026-12-01': 81.9, '2026-12-02': 81.5 });
  // 29 Feb 2026 does not exist, 5 Dec is in the future, one line has no date, one a weight of 5 kg.
  assert.equal(skipped, 4);
});

test('an import adds many weights at once, replaces a day and keeps years of history', async () => {
  const { change } = await fixture();
  await change({ action: 'logWeight', weight: 90 });
  const weights = {};
  for (let day = 0; day < 1318; day++) weights[new Date(Date.UTC(2023, 3, 24 + day)).toISOString().slice(0, 10)] = 70 + (day % 20) / 10;
  weights['2026-12-01'] = 82.7;
  const data = await change({ action: 'importWeights', weights });
  assert.equal(Object.keys(data.fitness.weights).length, Object.keys(weights).length);
  assert.equal(data.fitness.weights['2023-04-24'], 70);
  assert.equal(data.fitness.weights['2026-12-01'], 82.7);
  await assert.rejects(change({ action: 'importWeights', weights: {} }), /Import between/);
  await assert.rejects(change({ action: 'importWeights', weights: { '2027-01-01': 80 } }), /future/);
  await assert.rejects(change({ action: 'importWeights', weights: { '2026-11-01': 3 } }), /between/);
});

test('a table with marks is read, including days that only have marks', async () => {
  const { parseWeights } = await import('../../src/model/fitness/weight-import.mjs');
  const text = ['Tag;Trainiert;Alkohol;Krank;Körpergewicht', '2026-11-28;x;;;82,4', '29.11.2026;;x;;', '2026-11-30;;;x;81,9', '2026-12-01;;;;', 'Mist;x;;;80', '2026-11-27;;;;2', '2026-12-09;x;;;80'].join('\n');
  const { weights, marks, skipped } = parseWeights(text, '2026-12-03');
  assert.deepEqual(weights, { '2026-11-28': 82.4, '2026-11-30': 81.9 });
  assert.deepEqual(marks, { '2026-11-28': { trained: 1 }, '2026-11-29': { alcohol: true }, '2026-11-30': { sick: true } });
  // "Mist" has no date, 2 kg is no weight, 9 Dec lies in the future.
  assert.equal(skipped, 3);
});

test('days carry marks that are set, replaced, toggled and deleted', async () => {
  const { change } = await fixture();
  let data = await change({ action: 'saveDay', weight: 81.5, marks: { trained: true, sick: false } });
  assert.deepEqual(data.fitness.days, { '2026-12-01': { trained: 1 } });
  assert.equal(data.fitness.weights['2026-12-01'], 81.5);
  data = await change({ action: 'setMark', mark: 'alcohol', value: true });
  assert.deepEqual(data.fitness.days['2026-12-01'], { trained: 1, alcohol: true });
  data = await change({ action: 'setMark', mark: 'trained', value: false });
  assert.deepEqual(data.fitness.days['2026-12-01'], { alcohol: true });
  data = await change({ action: 'saveDay', date: '2026-11-20', marks: { sick: true } });
  assert.equal(data.fitness.weights['2026-11-20'], undefined);
  assert.deepEqual(data.fitness.days['2026-11-20'], { sick: true });
  // A weight of null removes the weight of the day only.
  data = await change({ action: 'saveDay', weight: null });
  assert.equal(data.fitness.weights['2026-12-01'], undefined);
  assert.deepEqual(data.fitness.days['2026-12-01'], { alcohol: true });
  data = await change({ action: 'deleteDay', date: '2026-11-20' });
  assert.equal(data.fitness.days['2026-11-20'], undefined);
  await assert.rejects(change({ action: 'deleteDay', date: '2026-11-20' }), /already been removed/);
  await assert.rejects(change({ action: 'setMark', mark: 'party', value: true }), /trained, alcohol or sick/);
  await assert.rejects(change({ action: 'saveDay', marks: { trained: 'yes' } }), /trained, alcohol or sick/);
  await assert.rejects(change({ action: 'saveDay', date: '2027-01-01', marks: { trained: 1 } }), /future/);
});

test('trained also counts when a training day of a plan was ticked, and marks survive a backup', async () => {
  const { marksOf, trainedDates } = await import('../../src/model/fitness/fitness.mjs');
  const { change } = await fixture();
  let data = await change({ action: 'savePlan', plan });
  const [{ id: planId, days: [push] }] = data.fitness.plans;
  data = await change({ action: 'logSession', planId, dayId: push.id, done: true });
  data = await change({ action: 'setMark', date: '2026-11-30', mark: 'sick', value: true });
  assert.deepEqual(marksOf(data.fitness, '2026-12-01'), { trained: 1, alcohol: false, sick: false });
  assert.deepEqual(trainedDates(data.fitness), ['2026-12-01']);
  const restored = contentFromSnapshot(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored.fitness.days, { '2026-11-30': { sick: true } });
});

test('the import takes marks along and the export reads back the same', async () => {
  const { parseWeights } = await import('../../src/model/fitness/weight-import.mjs');
  const { fitnessCsv, fitnessJson } = await import('../../src/model/fitness/export.mjs');
  const { change } = await fixture();
  const source = ['Datum;Gewicht;Trainiert;Alkohol;Krank', '2026-11-27;82,4;x;;', '2026-11-28;;;x;', '2026-11-29;81,9;;;x'].join('\n');
  const { weights, marks } = parseWeights(source, '2026-12-01');
  const data = await change({ action: 'importWeights', weights, marks });
  assert.deepEqual(data.fitness.days, { '2026-11-27': { trained: 1 }, '2026-11-28': { alcohol: true }, '2026-11-29': { sick: true } });
  const csv = fitnessCsv(data.fitness, ',');
  assert.equal(csv, '﻿Datum;Gewicht;Trainiert;Alkohol;Krank;Schritte\r\n2026-11-27;82,40;x;;;\r\n2026-11-28;;;x;;\r\n2026-11-29;81,90;;;x;\r\n');
  assert.deepEqual(parseWeights(csv, '2026-12-01'), { weights, steps: {}, marks, skipped: 0 });
  assert.match(fitnessCsv(data.fitness, '.'), /2026-11-27;82.40;x/);
  const json = JSON.parse(fitnessJson(data.fitness, '2026-12-01'));
  assert.equal(json.type, 'fitness');
  assert.deepEqual(json.fitness.days, data.fitness.days);
  await assert.rejects(change({ action: 'importWeights', weights: {}, marks: {} }), /Import between/);
});

test('steps travel with the file, and a day is saved with its steps and marks in one go', async () => {
  const { parseWeights } = await import('../../src/model/fitness/weight-import.mjs');
  const { fitnessCsv } = await import('../../src/model/fitness/export.mjs');
  const { change } = await fixture();
  const read = parseWeights('Datum;Schritte\n2026-11-27;8.200\n2026-11-28;viele\n', '2026-12-01');
  assert.deepEqual(read, { weights: {}, steps: { '2026-11-27': 8200 }, marks: {}, skipped: 1 });
  await change({ action: 'importWeights', weights: {}, steps: read.steps, marks: {} });
  let data = await change({ action: 'saveDay', date: '2026-11-28', steps: '9000', marks: { sick: true } });
  assert.deepEqual(data.fitness.steps, { '2026-11-27': 8200, '2026-11-28': 9000 });
  assert.equal(parseWeights(fitnessCsv(data.fitness, ','), '2026-12-01').steps['2026-11-28'], 9000);
  data = await change({ action: 'saveDay', date: '2026-11-28', steps: 0, marks: {} });
  assert.deepEqual([data.fitness.steps, data.fitness.days], [{ '2026-11-27': 8200 }, {}]);
});

test('two trainings on a day are written xx, counted twice and read back', async () => {
  const { parseWeights } = await import('../../src/model/fitness/weight-import.mjs');
  const { fitnessCsv } = await import('../../src/model/fitness/export.mjs');
  const { marksOf, trainingCount } = await import('../../src/model/fitness/fitness.mjs');
  const { change } = await fixture();
  const source = ['Datum;Gewicht;Trainiert;Alkohol;Krank', '2026-11-27;82,4;xx;;', '2026-11-28;;x;;', '2026-11-29;81,9;3;;/', '2026-11-30;;0;;'].join('\n');
  const { weights, marks } = parseWeights(source, '2026-12-01');
  assert.deepEqual(marks, { '2026-11-27': { trained: 2 }, '2026-11-28': { trained: 1 }, '2026-11-29': { trained: 3, sick: true } });
  let data = await change({ action: 'importWeights', weights, marks });
  assert.equal(marksOf(data.fitness, '2026-11-27').trained, 2);
  assert.equal(trainingCount(data.fitness, ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30']), 6);
  assert.match(fitnessCsv(data.fitness), /2026-11-27;82,40;xx;;/);
  assert.deepEqual(parseWeights(fitnessCsv(data.fitness), '2026-12-01').marks, marks);
  data = await change({ action: 'setMark', mark: 'trained', value: 2 });
  assert.deepEqual(data.fitness.days['2026-12-01'], { trained: 2 });
  data = await change({ action: 'setMark', mark: 'trained', value: 0 });
  assert.equal(data.fitness.days['2026-12-01'], undefined);
  await assert.rejects(change({ action: 'setMark', mark: 'trained', value: 12 }), /trained, alcohol or sick/);
  await assert.rejects(change({ action: 'setMark', mark: 'sick', value: 2 }), /trained, alcohol or sick/);
  // A ticked training day of a plan counts at least once; a higher marked number wins.
  data = await change({ action: 'savePlan', plan: { name: 'P', days: [{ name: 'A', exercises: [{ name: 'X', sets: 1, reps: 1, unit: 'reps', weight: 0 }] }] } });
  const [{ id: planId, days: [day] }] = data.fitness.plans;
  data = await change({ action: 'logSession', planId, dayId: day.id, done: true });
  assert.equal(marksOf(data.fitness, '2026-12-01').trained, 1);
  data = await change({ action: 'setMark', mark: 'trained', value: 2 });
  assert.equal(marksOf(data.fitness, '2026-12-01').trained, 2);
});

test('imported weights are rounded to two places; numbers that are too long are refused, not cut short', async () => {
  const { parseWeights } = await import('../../src/model/fitness/weight-import.mjs');
  const { weights, skipped } = parseWeights(['2026-11-02;5000', '2026-11-03;82,4567', '2026-11-04;83.456', '2026-11-05;1.234,5', '2026-11-06;82,'].join('\n'), '2026-12-01');
  assert.deepEqual(weights, { '2026-11-03': 82.46, '2026-11-04': 83.46, '2026-11-06': 82 });
  assert.equal(skipped, 2);
});

test('only one open goal can follow the body weight', async () => {
  const { change } = await fixture();
  await change({ action: 'logWeight', weight: 85 });
  const goal = (title, fitnessSource) => ({ action: 'save', kind: 'goal', fields: { title, date: '', direction: 'decrease', progress: 85, startValue: 85, target: 80, unit: 'kg', fitnessSource } });
  let data = await change(goal('Erstes', { type: 'bodyweight' }));
  await assert.rejects(change(goal('Zweites', { type: 'bodyweight' })), /already an open weight goal/);
  // A goal without the link cannot be linked to the weight while another one follows it.
  data = await change(goal('Frei', null));
  const free = data.goals.find((entry) => entry.title === 'Frei');
  await assert.rejects(change({ action: 'save', kind: 'goal', id: free.id, fields: { title: 'Frei', date: '', direction: 'decrease', progress: 85, target: 80, fitnessSource: { type: 'bodyweight' } } }), /already an open weight goal/);
  // The goal that follows the weight can still be edited, and a reached one makes room for a new one.
  const first = data.goals.find((entry) => entry.title === 'Erstes');
  await change({ action: 'save', kind: 'goal', id: first.id, fields: { title: 'Erstes (neu)', date: '', direction: 'decrease', progress: 85, target: 80, fitnessSource: { type: 'bodyweight' } } });
  await change({ action: 'logWeight', weight: 79 });
  data = await change(goal('Drittes', { type: 'bodyweight' }));
  assert.equal(data.goals.filter((entry) => entry.fitnessSource?.type === 'bodyweight').length, 2);
});

test('steps are logged per day and feed the routine and the goals that follow them', async () => {
  const { change, setDay } = await fixture();
  setDay('2026-12-02');
  let data = await change({ action: 'save', kind: 'routine', fields: { title: '10k Schritte', start: '2026-12-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'Schritte' }, fitnessSource: { type: 'steps' } } });
  const routineId = data.routines[0].id;
  assert.deepEqual(data.routines[0].fitnessSource, { type: 'steps' });
  data = await change({ action: 'save', kind: 'goal', fields: { title: 'Eine Million', date: '', direction: 'increase', progress: 0, startValue: 0, target: 100000, unit: 'Schritte',
    fitnessSource: { type: 'steps', metric: 'total' } } });
  data = await change({ action: 'save', kind: 'goal', fields: { title: 'Bester Tag', date: '', direction: 'increase', progress: 0, startValue: 0, target: 20000, unit: 'Schritte',
    fitnessSource: { type: 'steps', metric: 'best' } } });
  // Steps logged in Fitness set the amount of today's routine and finish it at the target.
  data = await change({ action: 'logSteps', steps: 6400 });
  assert.equal(data.fitness.steps['2026-12-02'], 6400);
  let routine = data.routines.find((entry) => entry.id === routineId);
  assert.equal(routine.schedule.amount, 6400000);
  assert.equal(routine.schedule.done, false);
  data = await change({ action: 'logSteps', steps: '10500' });
  routine = data.routines.find((entry) => entry.id === routineId);
  assert.equal(routine.schedule.done, true);
  assert.equal(data.goals.find((goal) => goal.title === 'Eine Million').progress, 10500);
  assert.equal(data.goals.find((goal) => goal.title === 'Bester Tag').progress, 10500);
  // Entering the amount on the routine (Today) hands it over to Fitness.
  data = await change({ action: 'adjustRoutine', kind: 'routine', id: routineId, occurrence: '2026-12-02', direction: -1, amount: 2500 });
  assert.equal(data.fitness.steps['2026-12-02'], 8000);
  assert.equal(data.goals.find((goal) => goal.title === 'Eine Million').progress, 8000);
  // A past day can be corrected; 0 takes the day back.
  data = await change({ action: 'logSteps', date: '2026-12-01', steps: 12000 });
  assert.equal(data.goals.find((goal) => goal.title === 'Eine Million').progress, 20000);
  assert.equal(data.goals.find((goal) => goal.title === 'Bester Tag').progress, 12000);
  data = await change({ action: 'logSteps', date: '2026-12-01', steps: 0 });
  assert.equal(data.fitness.steps['2026-12-01'], undefined);
  // Invalid values and a second routine are refused.
  for (const steps of [-1, 1.5, 'viele', 200001, NaN, null]) await assert.rejects(change({ action: 'logSteps', steps }), /whole number/);
  await assert.rejects(change({ action: 'logSteps', date: '2027-01-01', steps: 5 }), /future/);
  await assert.rejects(change({ action: 'save', kind: 'routine', fields: { title: 'Noch eine', start: '2026-12-01', every: 1, unit: 'days',
    measurement: { target: 5000, step: 500, unit: 'Schritte' }, fitnessSource: { type: 'steps' } } }), /already follows the steps/);
  await assert.rejects(change({ action: 'save', kind: 'routine', fields: { title: 'Ohne Menge', start: '2026-12-01', every: 1, unit: 'days', fitnessSource: { type: 'steps' } } }), /needs an amount/);
});

test('the target of a day follows the milestone that was active on it', async () => {
  const { routineTargetOn } = await import('../../src/model/planner/routines/history.mjs');
  const { change } = await fixture();
  let data = await change({ action: 'save', kind: 'routine', fields: { title: 'Schritte', start: '2026-12-01', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'Schritte' }, milestones: [{ target: 6000, days: 1 }, { target: 8000, days: 1 }] } });
  const id = data.routines[0].id;
  const raw = () => change({ action: 'adjustRoutine', kind: 'routine', id, occurrence: '2026-12-01', direction: 1, amount: 6500 });
  data = await raw();
  const routine = data.routines[0];
  // The first milestone (6000) was reached on 1 December; from the next day on the second one (8000) counts, and finally 10000.
  assert.equal(routineTargetOn(routine, '2026-12-01'), 6000000);
  assert.equal(routineTargetOn(routine, '2026-12-02'), 8000000);
  assert.equal(routineTargetOn({ ...routine, milestones: routine.milestones.map((m) => ({ ...m, reachedOn: '2026-12-02' })) }, '2026-12-05'), 10000000);
});

test('a step goal can reach into the millions', async () => {
  const { change } = await fixture();
  const goal = (target) => change({ action: 'save', kind: 'goal', fields: { title: 'Viele Schritte', date: '', direction: 'increase', progress: 0, startValue: 0, target, unit: 'Schritte', fitnessSource: { type: 'steps', metric: 'total' } } });
  let data = await goal(5_000_000);
  assert.equal(data.goals[0].target, 5_000_000);
  for (let day = 1; day <= 3; day++) data = await change({ action: 'logSteps', date: '2026-11-0' + day, steps: 190000 + day });
  assert.equal(data.goals[0].progress, 570006, 'the sum of all logged days follows');
  await assert.rejects(goal(100_000_001), /between/);
});

test('the milestone streak of the steps routine counts every day with enough steps, also days logged later', async () => {
  const { change, setDay } = await fixture();
  setDay('2026-12-04');
  await change({ action: 'save', kind: 'routine', fields: { title: '10k Schritte', start: '2026-11-28', every: 1, unit: 'days',
    measurement: { target: 10000, step: 500, unit: 'Schritte' }, fitnessSource: { type: 'steps' }, milestones: [{ target: 6000, days: 21 }, { target: 8000, days: 21 }] } });
  for (const [date, steps] of [['2026-12-01', 6400], ['2026-12-02', 7300], ['2026-12-03', 6700]]) await change({ action: 'logSteps', date, steps });
  let data = await change({ action: 'logSteps', steps: 600 });
  const streak = (snapshot) => snapshot.routines[0].schedule.activeMilestone?.streak ?? snapshot.routines[0].activeMilestone?.streak;
  assert.equal(streak(data), 3, 'Tue, Wed and Thu count; today is not reached yet');
  data = await change({ action: 'logSteps', date: '2026-12-02', steps: 5000 });
  assert.equal(streak(data), 1, 'a day below the milestone breaks the streak');
});

test('an exercise can be counted in minutes or meters', () => {
  const run = exerciseFields({ name: 'Run', sets: 1, reps: 45, unit: 'minutes' }, undefined, '2026-12-19');
  const swim = exerciseFields({ name: 'Swim', sets: 1, reps: 1500, unit: 'meters' }, undefined, '2026-12-19');
  assert.deepEqual([run.unit, run.reps, swim.reps], ['minutes', 45, 1500]);
  assert.throws(() => exerciseFields({ name: 'Run', sets: 1, reps: 601, unit: 'minutes' }, undefined, '2026-12-19'));
});

test('an import can keep the values a day already has', async () => {
  const { change } = await fixture();
  await change({ action: 'importWeights', steps: { '2026-11-27': 5000 } });
  const file = { action: 'importWeights', steps: { '2026-11-27': 100, '2026-11-28': 200 } };
  assert.deepEqual((await change({ ...file, keep: true })).fitness.steps, { '2026-11-27': 5000, '2026-11-28': 200 });
  assert.deepEqual((await change(file)).fitness.steps, { '2026-11-27': 100, '2026-11-28': 200 });
});
