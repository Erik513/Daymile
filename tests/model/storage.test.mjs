/** The browser storage: revisions, damaged data and restoring a backup. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository, STORAGE_KEY } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { contentFromSnapshot } from '../../src/model/planner/snapshot.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

test('the browser repository keeps revisions and rejects stale writes', async () => {
  const storage = memoryStorage();
  const repository = browserRepository(storage);
  assert.equal(await repository.find(), null);
  assert.equal(await repository.create('owner', { tasks: [], routines: [], goals: [] }), true);
  assert.equal(await repository.create('owner', { tasks: [], routines: [], goals: [] }), false);
  assert.equal(await repository.update('owner', 0, { tasks: [], routines: [], goals: [], dueSoon: 40 }), true);
  assert.equal(await repository.update('owner', 0, { tasks: [], routines: [], goals: [] }), false, 'a stale tab cannot overwrite');
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).revision, 1);
});

test('damaged data is reported and can be replaced by a backup', async () => {
  const storage = memoryStorage();
  const planner = plannerService(browserRepository(storage));
  const backup = contentFromSnapshot(await planner.read('owner'));
  storage.setItem(STORAGE_KEY, '{ broken');
  await assert.rejects(planner.read('owner'), { message: 'invalid_workspace' });
  await browserRepository(storage).replace(backup);
  assert.equal((await planner.read('owner')).tasks.length, backup.tasks.length);
});
