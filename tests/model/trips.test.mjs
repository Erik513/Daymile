import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { isTripsContent } from '../../src/data/trips-schema.mjs';
import { journeySummary, parseDuration } from '../../src/model/trips/journey.mjs';
import { tripsService } from '../../src/model/trips/service.mjs';
import { tripsContentFromSnapshot } from '../../src/model/trips/snapshot.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

const TRIPS_KEY = 'daymile-trips';

function setup({ storage = memoryStorage(), legacy } = {}) {
  const repository = browserRepository(storage, { key: TRIPS_KEY, isContent: isTripsContent });
  const trips = tripsService(repository, () => new Date('2026-12-05T10:00:00Z'), { legacy: () => legacy ?? null });
  const change = (command) => trips.change('me', command);
  return { trips, change, storage };
}

async function withTrip() {
  const context = setup();
  const data = await context.change({ action: 'createTrip', id: 'trip', destination: 'Lissabon' });
  return { ...context, data, trip: data.trips[0] };
}

test('durations are read as typed: hours and minutes, decimal hours and units', () => {
  assert.equal(parseDuration('4:05'), 245);
  assert.equal(parseDuration('1,5'), 90);
  assert.equal(parseDuration('2'), 120);
  assert.equal(parseDuration('90m'), 90);
  assert.equal(parseDuration('2h 15m'), 135);
  assert.equal(parseDuration('2 Std'), 120);
  assert.equal(parseDuration(''), null);
  assert.equal(parseDuration('soon'), null);
});

test('a new trip has the packing categories but nothing to pack; there are no trips at first', async () => {
  const { trips } = setup();
  assert.deepEqual((await trips.read('me')).trips, []);
  const { trip } = await withTrip();
  assert.equal(trip.destination, 'Lissabon');
  assert.equal(trip.packing.length, 8);
  assert.equal(trip.packing[0].key, 'clothing');
  assert.deepEqual(trip.progress, { done: 0, total: 0 });
  assert.deepEqual([trip.start, trip.end], ['', '']);
});

test('legs follow on from each other: start, departure after the arrival before, and stopovers in between', async () => {
  const { change } = await withTrip();
  await change({ action: 'setJourneyDate', tripId: 'trip', journey: 'outbound', date: '2027-03-01' });
  await change({ action: 'addMeet', tripId: 'trip', journey: 'outbound' });
  await change({ action: 'updateMeet', tripId: 'trip', journey: 'outbound', fields: { place: 'Zuhause', time: '08:00', duration: 15 } });
  let data = await change({ action: 'addLeg', tripId: 'trip', journey: 'outbound', id: 'first' });
  let legs = data.trips[0].outbound.legs;
  assert.deepEqual([legs[0].from, legs[0].time], ['Zuhause', '08:15'], 'the first leg leaves when the meeting point is left');
  await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'first', fields: { to: 'Frankfurt Flughafen', mode: 'Bahn', duration: 83 } });
  data = await change({ action: 'addLeg', tripId: 'trip', journey: 'outbound', after: 'first', id: 'second' });
  legs = data.trips[0].outbound.legs;
  assert.deepEqual([legs[1].from, legs[1].time], ['Frankfurt Flughafen', '09:40'], 'arrival 09:38, rounded up to five minutes');
  data = await change({ action: 'addStop', tripId: 'trip', journey: 'outbound', legId: 'first' });
  assert.deepEqual(data.trips[0].outbound.legs[0].stop, { place: 'Frankfurt Flughafen', from: '09:40', duration: null, done: false });
  data = await change({ action: 'updateStop', tripId: 'trip', journey: 'outbound', legId: 'first', fields: { duration: 120 } });
  assert.equal(data.trips[0].outbound.legs[1].time, '11:40', 'the next leg leaves when the stopover ends');
  data = await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'second', fields: { time: '12:00', duration: 180, to: 'Lissabon' } });
  data = await change({ action: 'updateStop', tripId: 'trip', journey: 'outbound', legId: 'first', fields: { duration: 90 } });
  assert.equal(data.trips[0].outbound.legs[1].time, '12:00', 'a departure set by hand stays');
  const summary = journeySummary(data.trips[0].outbound);
  assert.deepEqual(summary, { travel: 263, start: '08:15', elapsed: 405, arrival: { time: '15:00', days: 0 } });
  assert.equal(data.trips[0].start, '2027-03-01');
  await assert.rejects(change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'second', fields: { time: '25:00' } }), /invalid|ungültig/);
});

test('the way back is the outbound journey reversed, with the stopovers between the same legs', async () => {
  const { change } = await withTrip();
  await change({ action: 'addLeg', tripId: 'trip', journey: 'outbound', id: 'a' });
  await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'a', fields: { from: 'Köln', to: 'Frankfurt', mode: 'Bahn', duration: 60, time: '08:00' } });
  await change({ action: 'addStop', tripId: 'trip', journey: 'outbound', legId: 'a' });
  await change({ action: 'addLeg', tripId: 'trip', journey: 'outbound', after: 'a', id: 'b' });
  await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'b', fields: { to: 'Lissabon', mode: 'Flugzeug', duration: 180 } });
  const data = await change({ action: 'returnFromOutbound', tripId: 'trip' });
  const back = data.trips[0].return.legs;
  assert.deepEqual(back.map(({ from, to, mode, time }) => [from, to, mode, time]), [['Lissabon', 'Frankfurt', 'Flugzeug', ''], ['Frankfurt', 'Köln', 'Bahn', '']]);
  assert.equal(back[0].stop.place, 'Frankfurt');
  assert.equal(back[1].stop, null);
});

test('to-dos, shopping and packing: add, tick, edit, move between categories, suggestions without duplicates', async () => {
  const { change, trip } = await withTrip();
  await change({ action: 'addItem', tripId: 'trip', list: 'todos', title: 'Tickets ausdrucken', id: 't1' });
  await change({ action: 'addItem', tripId: 'trip', list: 'shopping', title: 'Sonnencreme' });
  const clothing = trip.packing[0].id;
  const tech = trip.packing.find((category) => category.key === 'tech').id;
  await change({ action: 'addItem', tripId: 'trip', list: 'packing', categoryId: clothing, title: 'Socks', quantity: '5', id: 'p1' });
  await change({ action: 'checkItem', tripId: 'trip', list: 'todos', itemId: 't1', done: true });
  let data = await change({ action: 'updateItem', tripId: 'trip', list: 'packing', itemId: 'p1', fields: { categoryId: tech, quantity: '' } });
  let packed = data.trips[0].packing.find((category) => category.id === tech).items;
  assert.deepEqual(packed.map(({ title, quantity }) => [title, quantity]), [['Socks', undefined]]);
  assert.deepEqual(data.trips[0].progress, { done: 1, total: 3 });
  data = await change({ action: 'addSuggestions', tripId: 'trip' });
  const all = data.trips[0].packing.flatMap((category) => category.items.map((item) => item.title));
  assert.ok(!all.includes('Socken'), 'socks were packed already (in English), so the suggestion is not added again');
  assert.ok(all.includes('Zahnbürste & Zahnpasta'));
  const count = all.length;
  data = await change({ action: 'addSuggestions', tripId: 'trip' });
  assert.equal(data.trips[0].packing.flatMap((category) => category.items).length, count, 'suggestions are added only once');
  await assert.rejects(change({ action: 'addItem', tripId: 'trip', list: 'todos', title: '   ' }), /1 to 200|1 bis 200/);
  data = await change({ action: 'clearList', tripId: 'trip', list: 'packing' });
  assert.equal(data.trips[0].packing.length, 8, 'clearing the packing list keeps its categories');
  assert.equal(data.trips[0].progress.total, 2);
});

test('a deleted trip can be put back at its place; a backup round-trips', async () => {
  const { change, trips } = await withTrip();
  await change({ action: 'createTrip', id: 'second', destination: 'Rom' });
  const before = (await trips.read('me')).trips[0];
  let data = await change({ action: 'deleteTrip', tripId: 'trip' });
  assert.deepEqual(data.trips.map(({ destination }) => destination), ['Rom']);
  const { progress, start, end, ...stored } = before;
  data = await change({ action: 'restoreTrip', trip: stored, index: 0 });
  assert.deepEqual(data.trips.map(({ destination }) => destination), ['Lissabon', 'Rom']);
  const content = tripsContentFromSnapshot(JSON.parse(JSON.stringify(data)));
  assert.ok(isTripsContent(content));
  assert.throws(() => tripsContentFromSnapshot({ trips: [{ id: 'x' }] }), /not Daymile trips/);
});

test('the trip of the former trip planner is taken over once, with its route, lists and packing', async () => {
  const legacy = {
    info: { ziel: 'Lissabon', outDate: '2027-03-01', checkin: '2027-03-01', checkout: '2027-03-08', retDate: '2027-03-08',
      outMeet: { place: 'Bahnhof', time: '07:30', dur: '0:15' },
      outLegs: [{ from: 'Köln', to: 'Frankfurt', mode: 'Bahn', time: '08:00', dur: '1,5', d: true, stop: { place: 'Frankfurt', from: '09:30', until: '11:00' } }, { from: 'Frankfurt', to: 'Lissabon', dur: 180, unit: 'min' }] },
    todos: [{ t: 'Pass prüfen', d: true }, { t: '' }],
    shop: [{ t: 'Sonnencreme', d: false }],
    cats: [{ name: 'Clothing', items: [{ t: 'Socks', q: '5', d: false }, { t: 'Hut' }] }, { name: 'Eigenes', items: [] }]
  };
  const { trips, storage } = setup({ legacy });
  const [trip] = (await trips.read('me')).trips;
  assert.equal(trip.destination, 'Lissabon');
  assert.deepEqual(trip.outbound.meet, { place: 'Bahnhof', time: '07:30', duration: 15, done: false });
  assert.deepEqual(trip.outbound.legs.map(({ duration, done }) => [duration, done]), [[90, true], [180, false]]);
  assert.deepEqual(trip.outbound.legs[0].stop, { place: 'Frankfurt', from: '09:30', duration: 90, done: false });
  assert.deepEqual(trip.todos.map(({ title, done }) => [title, done]), [['Pass prüfen', true]]);
  assert.deepEqual(trip.packing.map(({ name, key }) => [name, key]), [['Kleidung', 'clothing'], ['Eigenes', undefined]]);
  assert.deepEqual(trip.packing[0].items.map(({ title, key, quantity }) => [title, key, quantity]), [['Socken', 'socks', '5'], ['Hut', undefined, undefined]]);
  assert.deepEqual([trip.start, trip.end], ['2027-03-01', '2027-03-08']);
  // Read again: the takeover does not happen twice.
  const again = setup({ storage, legacy });
  assert.equal((await again.trips.read('me')).trips.length, 1);
  // Nothing worth keeping: no trip.
  assert.deepEqual((await setup({ legacy: { trip: { dest: 'Lissabon' } } }).trips.read('me')).trips, []);
});

test('a delay moves the following times along, but never a time typed by hand', async () => {
  const { change } = await withTrip();
  const leg = (fields, id, after) => change({ action: 'addLeg', tripId: 'trip', journey: 'outbound', id, ...(after ? { after } : {}) })
    .then(() => change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: id, fields }));
  await leg({ from: 'Köln', to: 'Frankfurt', time: '08:00', duration: 60 }, 'a');
  await change({ action: 'addStop', tripId: 'trip', journey: 'outbound', legId: 'a' });
  await change({ action: 'updateStop', tripId: 'trip', journey: 'outbound', legId: 'a', fields: { duration: 30 } });
  await leg({ to: 'Lissabon', duration: 180 }, 'b', 'a');
  await leg({ to: 'Hotel', duration: 30 }, 'c', 'b');
  let legs = (await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'a', fields: { duration: 90 } })).trips[0].outbound.legs;
  assert.deepEqual([legs[0].stop.from, legs[1].time, legs[2].time], ['09:30', '10:00', '13:00'], 'the train is 30 minutes later: everything after it follows');
  await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'c', fields: { time: '14:00' } });
  legs = (await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId: 'a', fields: { duration: 60 } })).trips[0].outbound.legs;
  assert.deepEqual([legs[0].stop.from, legs[1].time, legs[2].time], ['09:00', '09:30', '14:00'], 'the taxi booked for 14:00 stays');
});

test('a leg can carry a note, e.g. the booking number', async () => {
  const { change } = await withTrip();
  let data = await change({ action: 'addLeg', tripId: 'trip', journey: 'outbound' });
  const legId = data.trips[0].outbound.legs[0].id;
  data = await change({ action: 'updateLeg', tripId: 'trip', journey: 'outbound', legId, fields: { note: 'Seat 42' } });
  assert.equal(data.trips[0].outbound.legs[0].note, 'Seat 42');
});
