/** Which trip is open on a device and when Today reminds of a trip. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadUi, storage } from '../helpers/ui-modules.mjs';

// Both live in the UI layer, whose modules look at the browser when they load.
const { module: { activeTrip, setTripsDay, trips } } = await loadUi('trips/trips-store.mjs');
const { module: { tripReminder } } = await loadUi('trips/trip-reminder.mjs');
const { module: { remember } } = await loadUi('core/remember.mjs');

const trip = (id, start, end, extra = {}) => ({ id, destination: id, start, end, progress: { done: 0, total: 0 }, ...extra });
const withTrips = (...list) => ({ trips: list });
const text = (markup) => markup.replace(/<[^>]+>/g, '|').replace(/\s+/g, ' ').replace(/(\| ?)+/g, '|');

/** The app tells the trips the planner day; they never read the clock. */
function today(context, day) {
  setTripsDay(day);
  storage.removeItem('daymile-view');
}

test('no trips (or no data yet) means no open trip', (context) => {
  today(context, '2026-12-05');
  assert.equal(activeTrip(withTrips()), undefined);
  assert.equal(activeTrip({ trips: [] }), undefined);
  assert.equal(activeTrip(undefined), undefined);
});

test('the trip chosen on this device wins, even a past one', (context) => {
  today(context, '2026-12-05');
  const data = withTrips(trip('alt', '2026-01-01', '2026-01-05'), trip('bald', '2026-12-10', '2026-12-12'));
  remember('activeTrip', 'alt');
  assert.equal(activeTrip(data).id, 'alt');
});

test('without a choice (or when the chosen trip is gone) the nearest coming trip is open, whatever the order in the list', (context) => {
  today(context, '2026-12-05');
  const data = withTrips(trip('spaet', '2027-03-01', '2027-03-05'), trip('alt', '2026-01-01', '2026-01-05'), trip('bald', '2026-12-10', '2026-12-12'));
  assert.equal(activeTrip(data).id, 'bald');
  remember('activeTrip', 'geloescht');
  assert.equal(activeTrip(data).id, 'bald');
});

test('a trip that ends today still counts as coming; one that ended yesterday does not', (context) => {
  today(context, '2026-12-05');
  assert.equal(activeTrip(withTrips(trip('a', '2026-12-01', '2026-12-05'), trip('b', '2027-01-01', '2027-01-02'))).id, 'a');
  assert.equal(activeTrip(withTrips(trip('a', '2026-12-01', '2026-12-04'), trip('b', '2027-01-01', '2027-01-02'))).id, 'b');
});

test('when every trip is over, the last one of the list is open', (context) => {
  today(context, '2026-12-05');
  assert.equal(activeTrip(withTrips(trip('x', '2026-01-01', '2026-01-05'), trip('y', '2026-02-01', '2026-02-05'))).id, 'y');
});

test('a trip without an end date is never "coming"', (context) => {
  today(context, '2026-12-05');
  const data = withTrips(trip('offen', '2026-12-06', ''), trip('alt', '2026-01-01', '2026-01-05'));
  assert.equal(activeTrip(data).id, 'alt', 'falls back to the last trip of the list');
});

test('the day is the planner day the app passes in, not the clock: when it changes, so does the coming trip', (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-05T23:30:00Z') });
  storage.removeItem('daymile-view');
  const data = withTrips(trip('gestern', '2026-12-01', '2026-12-05'), trip('spaeter', '2027-01-01', '2027-01-02'));
  setTripsDay('2026-12-05');
  assert.equal(activeTrip(data).id, 'gestern');
  setTripsDay('2026-12-06');
  assert.equal(activeTrip(data).id, 'spaeter');
  setTripsDay('2026-12-05');
  context.mock.timers.setTime(new Date('2030-01-01T00:00:00Z').getTime());
  assert.equal(activeTrip(data).id, 'gestern', 'the clock does not matter');
});

test('before the planner day is known no trip counts as coming: the last one of the list is open', () => {
  setTripsDay(undefined);
  assert.equal(activeTrip(withTrips(trip('a', '2026-12-01', '2026-12-05'), trip('b', '2027-01-01', '2027-01-02'))).id, 'b');
});

/* ----- The reminder on Today ----- */

function reminder(day, ...list) {
  trips.data = withTrips(...list);
  return text(tripReminder({ today: day }));
}

test('no trip data or no trip close by gives no reminder', () => {
  trips.data = undefined;
  assert.equal(tripReminder({ today: '2026-12-05' }), '');
  assert.equal(reminder('2026-12-05'), '');
  assert.equal(reminder('2026-12-05', trip('weit', '2026-12-20', '2026-12-25')), '', '15 days ahead is too far');
  assert.equal(reminder('2026-12-05', trip('vorbei', '2026-11-01', '2026-12-04')), '', 'a trip that ended yesterday');
});

test('a trip 14 days ahead is announced with the number of days, one day ahead says "Tomorrow"', () => {
  assert.match(reminder('2026-12-05', trip('Lissabon', '2026-12-19', '2026-12-25')), /In 14 days/);
  assert.match(reminder('2026-12-05', trip('Lissabon', '2026-12-06', '2026-12-09')), /Tomorrow · Sun, Dec 6/);
});

test('a running trip says until when, and a trip that starts today counts as running', () => {
  assert.match(reminder('2026-12-07', trip('Lissabon', '2026-12-06', '2026-12-09')), /You are on the road until Wed, Dec 9/);
  assert.match(reminder('2026-12-09', trip('Lissabon', '2026-12-06', '2026-12-09')), /on the road until/, 'on the last day');
  assert.match(reminder('2026-12-06', trip('Lissabon', '2026-12-06', '2026-12-09')), /on the road until/, 'on the first day');
});

test('the preparation is shown before the trip: items open, everything ready, nothing for an empty list or while travelling', () => {
  const soon = (progress) => reminder('2026-12-05', trip('Lissabon', '2026-12-08', '2026-12-09', { progress }));
  assert.match(soon({ done: 3, total: 10 }), /7 of 10 items still open/);
  assert.match(soon({ done: 10, total: 10 }), /Everything is ready/);
  assert.doesNotMatch(soon({ done: 0, total: 0 }), /open|ready/);
  assert.doesNotMatch(reminder('2026-12-08', trip('Lissabon', '2026-12-08', '2026-12-09', { progress: { done: 3, total: 10 } })), /still open/);
});

test('with several trips the one that starts first is shown; without a destination the title is generic', () => {
  const text2 = reminder('2026-12-05', trip('B', '2026-12-10', '2026-12-12'), trip('A', '2026-12-08', '2026-12-09'), trip('', '2026-12-07', '2026-12-07', { destination: '' }));
  assert.match(text2, /Your trip/);
  assert.match(reminder('2026-12-05', trip('B', '2026-12-10', '2026-12-12'), trip('A', '2026-12-08', '2026-12-09')), /Trip to A/);
});

test('a reminder across the turn of the year counts the days over Dec 31', () => {
  assert.match(reminder('2026-12-30', trip('Wien', '2027-01-02', '2027-01-04')), /In 3 days/);
});

test('a destination with markup cannot add markup to the reminder', () => {
  const markup = (trips.data = withTrips(trip('x', '2026-12-06', '2026-12-07', { destination: '<img src=x onerror=alert(1)>' })), tripReminder({ today: '2026-12-05' }));
  assert.doesNotMatch(markup, /<img/);
  assert.match(markup, /&lt;img/);
});
