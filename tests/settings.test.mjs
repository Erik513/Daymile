import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../src/data/browser-repository.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { memoryStorage } from './memory-storage.mjs';

async function planner(instant) {
  const repository = browserRepository(memoryStorage());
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
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { dueSoonDays: 5, dayStart: '25:00' } }),
    { status: 400 });
  assert.equal((await service.read('me')).dueSoonDays, 2);
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { theme: 'dark' } }), { status: 400 });
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: {} }), { status: 400 });
  const saved = await service.change('me', { action: 'saveSettings', settings: { dueSoonDays: 5, dayStart: '03:00' } });
  assert.equal(saved.dueSoonDays, 5);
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

