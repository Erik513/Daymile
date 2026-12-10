/** Planner settings. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingsPlanner } from '../helpers/planner.mjs';

test('settings are validated together and unknown settings are rejected', async () => {
  const service = await settingsPlanner('2026-11-10T12:00:00Z');
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { dueSoonDays: 5, dayStart: '25:00' } }),
    { status: 400 });
  assert.equal((await service.read('me')).dueSoonDays, 2);
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: { theme: 'dark' } }), { status: 400 });
  await assert.rejects(service.change('me', { action: 'saveSettings', settings: {} }), { status: 400 });
  const saved = await service.change('me', { action: 'saveSettings', settings: { dueSoonDays: 5, dayStart: '03:00' } });
  assert.equal(saved.dueSoonDays, 5);
  assert.equal(saved.dayStart, '03:00');
});
