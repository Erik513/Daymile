import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { browserRepository, STORAGE_KEY } from '../src/data/browser-repository.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { contentFromSnapshot } from '../src/model/snapshot.mjs';
import { memoryStorage } from './memory-storage.mjs';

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

test('the build produces a self-contained page and an offline-ready web app', () => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'pipe' });
  const html = readFileSync('dist/index.html', 'utf8');
  assert.ok(html.includes('<link rel="manifest" href="./manifest.webmanifest">'));
  const worker = readFileSync('dist/sw.js', 'utf8');
  assert.doesNotMatch(worker, /__VERSION__/);
  new Script(worker);
  const manifest = JSON.parse(readFileSync('dist/manifest.webmanifest', 'utf8'));
  for (const { src } of manifest.icons) assert.ok(existsSync('dist/' + src), src);
  const trips = readFileSync('dist/trips/index.html', 'utf8');
  assert.doesNotMatch(trips, /(src|href)="https?:/, 'the trip planner loads nothing from the internet');
  for (const [, code] of trips.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(code);
  assert.ok(worker.includes("'./trips/index.html'"), 'the trip planner is cached for offline use');
  assert.doesNotMatch(html, /<script[^>]+src=|<link rel="stylesheet"|type="module"/);
  const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map((match) => match[1]);
  assert.equal(scripts.length, 2);
  for (const script of scripts) new Script(script);
});
