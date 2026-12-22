import assert from 'node:assert/strict';
import test from 'node:test';
import { lastDays, stepsTargetOn } from '../../src/model/fitness/last-days.mjs';

test('the step target only counts from the day it started', () => {
  const routine = { fitnessSource: { type: 'steps' }, start: '2026-11-29', measurement: { target: 5_000_000 } };
  const data = { today: '2026-12-01', routines: [routine], fitness: { weights: {}, days: {}, steps: { '2026-11-28': 9000, '2026-11-29': 9000, '2026-11-30': 100 } } };
  assert.equal(stepsTargetOn(data, '2026-11-28'), 0);
  assert.equal(stepsTargetOn(data, '2026-11-29'), 5000);
  assert.equal(lastDays(data).reached, 1);
});
