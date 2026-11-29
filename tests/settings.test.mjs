import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { migrate, openDatabase, sqliteRepository } from '../src/data/sqlite-repository.mjs';
import { plannerService } from '../src/model/planner.mjs';

async function planner(instant) {
  const repository = sqliteRepository(await openDatabase(':memory:'));
  const service = plannerService(repository, () => new Date(instant));
  await service.change('me', { action: 'clearExamples' });
  return service;
}

test('the planner day follows the configured time zone', async () => {
  // 23:30 UTC is already the next day in Berlin, but still the same day in New York.
  const service = await planner('2026-11-10T23:30:00Z');
  assert.equal((await service.read('me')).timeZone, 'Europe/Berlin');
  assert.equal((await service.read('me')).today, '2026-11-11');
  const changed = await service.change('me', { action: 'saveSettings', settings: { timeZone: 'America/New_York' } });
  assert.equal(changed.timeZone, 'America/New_York');
  assert.equal(changed.today, '2026-11-10');
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { timeZone: 'Mars/Base' } }), { status: 400 });
});

test('settings are validated together and unknown settings are rejected', async () => {
  const service = await planner('2026-11-10T12:00:00Z');
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { dueSoon: 40, dayStart: '25:00' } }),
    { status: 400 });
  assert.equal((await service.read('me')).dueSoon, 25);
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { theme: 'dark' } }), { status: 400 });
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: {} }), { status: 400 });
  const saved = await service.change('me', { action: 'saveSettings', settings: { dueSoon: 40, dayStart: '03:00' } });
  assert.equal(saved.dueSoon, 40);
  assert.equal(saved.dayStart, '03:00');
});

test('categories can carry a color that can be changed and cleared', async () => {
  const service = await planner('2026-11-10T12:00:00Z');
  const { categories: [category] } = await service.change('me', { action: 'saveCategory', name: 'Work', color: 'blue' });
  assert.equal(category.color, 'blue');
  const renamed = await service.change('me', { action: 'saveCategory', id: category.id, name: 'Office' });
  assert.deepEqual(renamed.categories, [{ id: category.id, name: 'Office', color: 'blue' }]);
  const cleared = await service.change('me', { action: 'saveCategory', id: category.id, name: 'Office', color: '' });
  assert.deepEqual(cleared.categories, [{ id: category.id, name: 'Office' }]);
  await assert.rejects(service.change('me', { action: 'saveCategory', name: 'Home', color: 'neon' }), { status: 400 });
});

test('migrations upgrade databases created before versioning and are idempotent', async () => {
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE workspaces (user_id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL)');
  database.prepare('INSERT INTO workspaces (user_id, content) VALUES (?, ?)').run('owner', '{"tasks":[],"routines":[],"goals":[]}');
  await migrate(database);
  await migrate(database);
  assert.equal(database.prepare('PRAGMA user_version').get().user_version, 1);
  assert.deepEqual((await sqliteRepository(database).find('owner')).content.tasks, []);
});
