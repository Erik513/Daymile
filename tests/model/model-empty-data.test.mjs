/** The figures moved into src/model with empty data: nothing to show must not throw or invent numbers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detailsDataset, figureStats } from '../../src/model/fitness/details.mjs';
import { lastDays } from '../../src/model/fitness/last-days.mjs';
import { groupToday } from '../../src/model/planner/today.mjs';
import { tripToOpen } from '../../src/model/trips/active.mjs';
import { weekFigures } from '../../src/model/planner/week-review.mjs';

const fitness = () => ({ weights: {}, steps: {}, marks: {} });
const data = (today) => ({ today, tasks: [], routines: [], goals: [], fitness: fitness() });

test('last days without any entry: seven empty rows, no averages, no sums', () => {
  const result = lastDays(data('2027-01-02'));
  assert.deepEqual(result.rows.map(({ date }) => date), ['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30', '2026-12-29', '2026-12-28', '2026-12-27']);
  assert.equal(result.rows.every(({ value, delta, steps }) => value === undefined && delta === null && steps === undefined), true);
  assert.deepEqual([result.average, result.change, result.stepsAverage, result.reached], [null, null, null, null]);
  assert.deepEqual([result.trainings, result.alcohol, result.sick], [0, 0, 0]);
});

test('week figures without data (also without Fitness): empty lists, zero counts, no weight change', () => {
  for (const empty of [data('2026-12-31'), { ...data('2026-12-31'), fitness: undefined }]) {
    const week = weekFigures(empty, 0, 1);
    assert.deepEqual([week.from, week.to], ['2026-12-28', '2027-01-03']);
    assert.deepEqual([week.tasks, week.routines, week.goals], [[], [], []]);
    assert.deepEqual([week.total, week.kept, week.trainings, week.sickDays, week.weightChange], [0, 0, 0, 0, null]);
    assert.equal(week.best, undefined);
  }
});

test('Today grouping without entries is empty and counts zero', () => {
  const groups = groupToday(data('2026-12-31'));
  assert.deepEqual([groups.now, groups.soon, groups.later, groups.done, groups.next, groups.upcoming], [[], [], [], [], [], []]);
  assert.deepEqual([groups.remaining, groups.doneCount, groups.total, groups.overdue, groups.nextDate], [0, 0, 0, 0, undefined]);
});

test('detail view without entries: the range starts today, one day wide, no statistics', () => {
  const planner = data('2026-12-31');
  const all = detailsDataset({ data: planner, values: {}, range: 0, order: ['sick', 'trained'] });
  assert.deepEqual([all.first, all.span, all.points.length], ['2026-12-31', 1, 0]);
  const stats = figureStats(all);
  assert.deepEqual([stats.stats, stats.trend, stats.overallChange, stats.streak], [null, null, null, null]);
  const week = detailsDataset({ data: planner, values: {}, range: 7, order: ['sick', 'trained'] });
  assert.deepEqual([week.first, week.span], ['2026-12-25', 7]);
});

test('trip to open: the chosen one wins, a trip ending today still counts, without a day none is coming', () => {
  const trips = [{ id: 'a', start: '2026-12-01', end: '2026-12-10' }, { id: 'b', start: '2027-01-05', end: '2027-01-09' }, { id: 'c', start: '2026-12-31', end: '2027-01-02' }];
  assert.equal(tripToOpen(trips, 'a', '2026-12-31').id, 'a');
  assert.equal(tripToOpen(trips, '', '2027-01-02').id, 'c');
  assert.equal(tripToOpen(trips, '', '2027-01-03').id, 'b');
  assert.equal(tripToOpen(trips, '', '2027-02-01').id, 'c', 'all past: the last in the list');
  assert.equal(tripToOpen(trips, 'gone', undefined).id, 'c');
  assert.equal(tripToOpen([], 'a', '2026-12-31'), undefined);
});
