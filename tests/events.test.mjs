import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../src/data/browser-repository.mjs';
import { eventOccurrences } from '../src/model/events.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { memoryStorage } from './memory-storage.mjs';

async function setup(day) {
  let current = day;
  const planner = plannerService(browserRepository(memoryStorage()), () => new Date(current + 'T12:00:00Z'));
  await planner.change('me', { action: 'clearExamples' });
  const save = (fields, id) => planner.change('me', { action: 'save', kind: 'event', id, fields });
  return { planner, save, setDay: (date) => { current = date; } };
}

test('an event is all day or from–to, over one or several days, and shows on every day it takes place', async () => {
  const { planner, save } = await setup('2026-12-04');
  let data = await save({ title: 'Zahnarzt', date: '2026-12-07', startTime: '09:30', endTime: '10:15', location: 'Praxis Dr. Weiß' });
  data = await save({ title: 'Messe', date: '2026-12-05', endDate: '2026-12-07' });
  const dentist = data.events.find((event) => event.title === 'Zahnarzt');
  assert.deepEqual([dentist.startTime, dentist.endTime, dentist.location], ['09:30', '10:15', 'Praxis Dr. Weiß']);
  assert.deepEqual(dentist.next, { start: '2026-12-07', end: '2026-12-07' });
  const fair = data.events.find((event) => event.title === 'Messe');
  assert.equal(fair.startTime, undefined, 'without a time the event lasts all day');
  const on = (date) => data.agenda.find((day) => day.date === date).events.map((id) => data.events.find((event) => event.id === id).title).sort();
  assert.deepEqual(on('2026-12-04'), []);
  assert.deepEqual(on('2026-12-06'), ['Messe']);
  assert.deepEqual(on('2026-12-07'), ['Messe', 'Zahnarzt']);
  // An event can be moved, also earlier; one over several days moves as a whole.
  data = await planner.change('me', { action: 'postpone', kind: 'event', id: fair.id, days: -1 });
  assert.deepEqual([data.events.find((event) => event.id === fair.id).date, data.events.find((event) => event.id === fair.id).endDate], ['2026-12-04', '2026-12-06']);
  // Invalid input is refused.
  await assert.rejects(save({ title: 'Falsch', date: '2026-12-07', endDate: '2026-12-06' }), /before the start/);
  await assert.rejects(save({ title: 'Falsch', date: '2026-12-07', startTime: '10:00', endTime: '09:00' }), /after the start/);
  await assert.rejects(save({ title: 'Falsch', date: '2026-12-07', recurrence: 'daily' }), /repeats/);
  await assert.rejects(save({ title: 'Ohne Datum', date: '' }), /date/i);
});

test('events repeat every week, month or year; a past event has no next date', async () => {
  const { save, setDay } = await setup('2026-12-04');
  let data = await save({ title: 'Geburtstag Anna', date: '1990-02-28', recurrence: 'yearly' });
  data = await save({ title: 'Chorprobe', date: '2026-11-03', startTime: '19:00', recurrence: 'weekly' });
  data = await save({ title: 'Miete', date: '2026-01-31', recurrence: 'monthly' });
  data = await save({ title: 'Vorbei', date: '2026-11-01' });
  const next = (title) => data.events.find((event) => event.title === title).next;
  assert.deepEqual(next('Geburtstag Anna'), { start: '2027-02-28', end: '2027-02-28' });
  assert.deepEqual(next('Chorprobe'), { start: '2026-12-08', end: '2026-12-08' });
  assert.deepEqual(next('Miete'), { start: '2026-12-31', end: '2026-12-31' });
  assert.equal(next('Vorbei'), null);
  // Monthly on the 31st falls on the last day of shorter months.
  const rent = data.events.find((event) => event.title === 'Miete');
  assert.deepEqual(eventOccurrences(rent, '2027-02-01', '2027-04-30').map(({ start }) => start), ['2027-02-28', '2027-03-31', '2027-04-30']);
  // A weekly event over several days still runs on the days after it started.
  const weekend = { date: '2026-11-07', endDate: '2026-11-08', recurrence: 'weekly' };
  assert.deepEqual(eventOccurrences(weekend, '2026-12-06', '2026-12-06'), [{ start: '2026-12-05', end: '2026-12-06' }]);
  setDay('2026-12-08');
  await assert.rejects(save({ title: 'Zu lang', date: '2026-12-01', endDate: '2026-12-09', recurrence: 'weekly' }), /at most 7 days/);
});

test('the note of any entry can be changed on its own', async () => {
  const { planner, save } = await setup('2026-12-04');
  const { events: [event] } = await save({ title: 'Zahnarzt', date: '2026-12-07' });
  let data = await planner.change('me', { action: 'setNotes', kind: 'event', id: event.id, notes: '  Versichertenkarte mitnehmen  ' });
  assert.equal(data.events[0].notes, 'Versichertenkarte mitnehmen');
  const { tasks: [task] } = await planner.change('me', { action: 'save', kind: 'task', fields: { title: 'Anrufen', date: '' } });
  data = await planner.change('me', { action: 'setNotes', kind: 'task', id: task.id, notes: '' });
  assert.equal(data.tasks[0].notes, '');
  await assert.rejects(planner.change('me', { action: 'setNotes', kind: 'task', id: task.id, notes: 'x'.repeat(1001) }), /1000/);
});
