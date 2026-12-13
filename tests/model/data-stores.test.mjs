/** The small stores behind src/data: household index, trips storage and the archive of safety copies (with simple stand-ins). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupArchive, KEEP_DAYS } from '../../src/data/backup-archive.mjs';
import { HOUSEHOLD_KEY, HOUSEHOLDS_KEY, householdIndex } from '../../src/data/household-index.mjs';
import { TRIPS_KEY, tripsStorage } from '../../src/data/trips-storage.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

const household = { id: 'h1', name: 'Home', members: [{ id: 'm', name: 'Me', role: 'owner' }], categories: [], locations: [], articles: [], shopping: [] };
const stored = (storage, key, content) => storage.setItem(key, JSON.stringify({ revision: 1, content }));

/** A stand-in for indexedDB: one database with one store keyed by `date`; requests answer asynchronously like the real ones. */
function fakeIndexedDb({ failOpen = false } = {}) {
  const rows = new Map();
  const later = (fn) => queueMicrotask(fn);
  const factory = {
    opened: 0, closed: 0,
    open() {
      const request = {};
      factory.opened += 1;
      later(() => {
        if (failOpen) { request.error = new Error('blocked'); request.onerror(); return; }
        request.result = {
          createObjectStore: () => {},
          close: () => { factory.closed += 1; },
          transaction() {
            const tx = {};
            const done = (result) => { const req = { result }; later(() => later(() => tx.oncomplete())); return req; };
            tx.objectStore = () => ({
              put: (row) => { rows.set(row.date, row); return done(); },
              delete: (key) => { rows.delete(key); return done(); },
              get: (key) => done(rows.get(key)),
              getAll: () => done([...rows.values()]),
              getAllKeys: () => done([...rows.keys()])
            });
            return tx;
          }
        };
        request.onupgradeneeded?.();
        request.onsuccess();
      });
      return request;
    }
  };
  return { factory, rows };
}
const copy = (date, json = '{}') => ({ date, savedAt: 1, json });

test('household index: a missing, damaged or foreign index gives just the first household', () => {
  const storage = memoryStorage();
  const fallback = { keys: [HOUSEHOLD_KEY], active: HOUSEHOLD_KEY };
  assert.deepEqual(householdIndex(storage).read(), fallback);
  for (const text of ['{broken', 'null', '[]', '{"keys":[],"active":"x"}', '{"keys":["other"],"active":"other"}', '{"keys":[1],"active":1}', '{"keys":"daymile-household"}']) {
    storage.setItem(HOUSEHOLDS_KEY, text);
    assert.deepEqual(householdIndex(storage).read(), fallback, text);
  }
});

test('household index: keeps the written households and the open one; an unknown open one falls back to the first', () => {
  const storage = memoryStorage();
  const index = householdIndex(storage);
  const keys = [HOUSEHOLD_KEY, HOUSEHOLD_KEY + '-b'];
  index.write({ keys, active: keys[1] });
  assert.deepEqual(index.read(), { keys, active: keys[1] });
  index.write({ keys, active: 'daymile-household-gone' });
  assert.deepEqual(index.read().active, keys[0]);
});

test('household index: a full or blocked storage does not throw on write or remove', () => {
  const blocked = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('denied'); } };
  const index = householdIndex(blocked);
  assert.doesNotThrow(() => index.write({ keys: [HOUSEHOLD_KEY], active: HOUSEHOLD_KEY }));
  assert.doesNotThrow(() => index.remove(HOUSEHOLD_KEY));
  assert.deepEqual(index.read().keys, [HOUSEHOLD_KEY]);
});

test('household index: content gives valid households, null for missing, damaged or invalid ones; remove deletes the document', () => {
  const storage = memoryStorage();
  const index = householdIndex(storage);
  stored(storage, HOUSEHOLD_KEY, household);
  storage.setItem('daymile-household-bad', '{nope');
  stored(storage, 'daymile-household-invalid', { name: 5 });
  assert.deepEqual(index.content(HOUSEHOLD_KEY), household);
  assert.equal(index.content('daymile-household-bad'), null);
  assert.equal(index.content('daymile-household-invalid'), null);
  assert.equal(index.content('daymile-household-missing'), null);
  index.remove(HOUSEHOLD_KEY);
  assert.equal(storage.getItem(HOUSEHOLD_KEY), null);
  assert.equal(index.isIndexKey(HOUSEHOLDS_KEY), true);
  assert.equal(index.isIndexKey(HOUSEHOLD_KEY), false);
});

test('trips storage: the content for a backup is null when missing or damaged', () => {
  const storage = memoryStorage();
  const trips = tripsStorage(storage);
  assert.equal(trips.contentForBackup(), null);
  storage.setItem(TRIPS_KEY, '{broken');
  assert.equal(trips.contentForBackup(), null);
  storage.setItem(TRIPS_KEY, '{"revision":2}');
  assert.equal(trips.contentForBackup(), null);
  const content = { trips: [{ id: 't' }] };
  stored(storage, TRIPS_KEY, content);
  assert.deepEqual(trips.contentForBackup(), content);
});

test('trips storage: the former trip planner is taken over from the first usable key, damaged ones are skipped', () => {
  const storage = memoryStorage();
  const trips = tripsStorage(storage);
  assert.equal(trips.readLegacy(), null);
  storage.setItem('trip-planner-v1', '{broken');
  storage.setItem('packliste-v2', '"text"');
  assert.equal(trips.readLegacy(), null);
  storage.setItem('packliste-v2', '{"destination":"Rom"}');
  assert.deepEqual(trips.readLegacy(), { destination: 'Rom' });
  storage.setItem('trip-planner-v1', '{"destination":"Wien"}');
  assert.deepEqual(trips.readLegacy(), { destination: 'Wien' });
});

test('backup archive: without a database it is unavailable and lists nothing', async () => {
  for (const factory of [undefined, null]) {
    const archive = backupArchive(factory);
    assert.equal(archive.available, false);
    assert.deepEqual(await archive.list(), []);
  }
});

test('backup archive: stores one copy per day, replaces the same day, lists newest first with the size', async () => {
  const { factory, rows } = fakeIndexedDb();
  const archive = backupArchive(factory);
  assert.equal(archive.available, true);
  await archive.save(copy('2026-12-30', '12345'));
  await archive.save(copy('2027-01-02', '1'));
  await archive.save(copy('2026-12-30', '123'));
  assert.equal(rows.size, 2);
  assert.deepEqual(await archive.list(), [{ date: '2027-01-02', savedAt: 1, size: 1 }, { date: '2026-12-30', savedAt: 1, size: 3 }]);
  assert.equal((await archive.read('2026-12-30')).json, '123');
  assert.equal(await archive.read('2020-01-01'), undefined);
});

test('backup archive: keeps only the last seven days and drops the oldest', async () => {
  const { factory, rows } = fakeIndexedDb();
  const archive = backupArchive(factory);
  assert.equal(KEEP_DAYS, 7);
  // Across the turn of the year; saved out of order.
  const days = ['2027-01-03', '2026-12-28', '2026-12-31', '2027-01-01', '2026-12-29', '2027-01-02', '2026-12-30', '2027-01-04', '2027-01-05'];
  for (const date of days) await archive.save(copy(date));
  assert.deepEqual([...rows.keys()].sort(), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']);
  assert.equal(rows.size, 7);
  assert.equal(rows.has('2026-12-28'), false);
  assert.equal(rows.has('2026-12-29'), false);
  assert.equal(rows.has('2026-12-30'), true);
  assert.equal((await archive.list())[0].date, '2027-01-05');
  assert.equal(factory.closed, factory.opened, 'every opened database is closed again');
});

test('backup archive: a database that cannot be opened rejects instead of hanging, and a custom number of days is respected', async () => {
  await assert.rejects(backupArchive(fakeIndexedDb({ failOpen: true }).factory).save(copy('2026-12-13')), /blocked/);
  const { factory, rows } = fakeIndexedDb();
  const archive = backupArchive(factory, 2);
  for (const date of ['2026-12-11', '2026-12-12', '2026-12-13']) await archive.save(copy(date));
  assert.deepEqual([...rows.keys()].sort(), ['2026-12-12', '2026-12-13']);
});
