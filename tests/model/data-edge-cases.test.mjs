/** Odd stored data: dates that do not exist, null where an object is expected, a damaged household index, an archive without a database. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDate } from '../../src/data/checks.mjs';
import { isWorkspaceContent } from '../../src/data/workspace-schema.mjs';
import { backupArchive } from '../../src/data/backup-archive.mjs';
import { householdIndex, HOUSEHOLDS_KEY, HOUSEHOLD_KEY } from '../../src/data/household-index.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

test('a date must exist: no 31 February, 31 April or 29 February in a common year', () => {
  for (const date of ['2026-02-31', '2026-04-31', '2026-02-29', '2026-06-31']) assert.equal(isDate(date), false, date);
  for (const date of ['2026-02-28', '2028-02-29', '2026-12-31', '2026-01-01']) assert.equal(isDate(date), true, date);
});

test('null fitness parts are invalid content, not a crash', () => {
  const base = { tasks: [], routines: [], goals: [] };
  for (const key of ['days', 'sessions', 'steps', 'weights', 'plans']) {
    assert.doesNotThrow(() => isWorkspaceContent({ ...base, fitness: { [key]: null } }), key);
    assert.equal(isWorkspaceContent({ ...base, fitness: { [key]: null } }), false, key);
  }
  assert.equal(isWorkspaceContent({ ...base, fitness: { sessions: [] } }), false, 'a list is not a map of days');
});

test('an archive without a database is empty and never throws', async () => {
  const archive = backupArchive(undefined);
  assert.equal(archive.available, false);
  await archive.save({ date: '2026-12-15', savedAt: 1, json: '{}' });
  assert.deepEqual(await archive.list(), []);
  assert.equal(await archive.read('2026-12-15'), undefined);
});

test('the household index ignores itself and repeated keys', () => {
  const storage = memoryStorage();
  storage.setItem(HOUSEHOLDS_KEY, JSON.stringify({ active: HOUSEHOLDS_KEY, keys: [HOUSEHOLD_KEY, HOUSEHOLDS_KEY] }));
  assert.deepEqual(householdIndex(storage).read(), { keys: [HOUSEHOLD_KEY], active: HOUSEHOLD_KEY });
  storage.setItem(HOUSEHOLDS_KEY, JSON.stringify({ active: HOUSEHOLD_KEY + '-b', keys: [HOUSEHOLD_KEY, HOUSEHOLD_KEY + '-b', HOUSEHOLD_KEY] }));
  assert.deepEqual(householdIndex(storage).read(), { keys: [HOUSEHOLD_KEY, HOUSEHOLD_KEY + '-b'], active: HOUSEHOLD_KEY + '-b' });
});
