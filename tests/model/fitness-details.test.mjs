/** The figures behind the detail view of weight and steps (no browser needed). */
import { everyDate } from '../../src/model/fitness/details.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarPeriod, detailsDataset, figureStats, listedDates, markCounts } from '../../src/model/fitness/details.mjs';

const ORDER = ['sick', 'trained'];
const fitness = {
  weights: { '2026-12-01': 82, '2026-12-02': 81, '2026-12-04': 81.5 },
  steps: {},
  days: { '2026-12-03': { sick: true }, '2026-12-04': { trained: 2 } },
  sessions: {}
};
const data = { today: '2026-12-04', fitness };

test('the dataset covers the range, the 7-day average and the marks of the days in it', () => {
  const set = detailsDataset({ data, values: fitness.weights, range: 3, order: ORDER });
  assert.equal(set.first, '2026-12-02');
  assert.equal(set.span, 3);
  assert.deepEqual(set.points.map(({ date }) => date), ['2026-12-02', '2026-12-04']);
  assert.equal(set.average.get('2026-12-02'), 81.5);
  assert.deepEqual([...set.marks.keys()], ['2026-12-03', '2026-12-04']);
  assert.deepEqual(set.counts, { sick: 1, trained: 2 });
  assert.equal(set.trainedDays, 1);
});

test('without a range the dataset starts at the first listed day', () => {
  const set = detailsDataset({ data, values: fitness.weights, range: 0, order: ORDER });
  assert.equal(set.first, '2026-12-01');
  assert.equal(set.span, 4);
  assert.deepEqual(listedDates(fitness, fitness.weights, ORDER), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
});

test('the figures give the statistics, the share of marked days and the trainings per week', () => {
  const figures = figureStats(detailsDataset({ data, values: fitness.weights, range: 0, order: ORDER }));
  assert.equal(figures.stats.last.value, 81.5);
  assert.equal(figures.overallChange, figures.stats.change);
  assert.deepEqual(figures.shares, { alcohol: 0, sick: 25 });
  assert.equal(figures.trainedPerWeek, 3.5);
});

test('without entries there are no statistics', () => {
  const figures = figureStats(detailsDataset({ data: { today: '2026-12-04', fitness: { weights: {}, steps: {}, days: {}, sessions: {} } }, values: {}, range: 7, order: ORDER }));
  assert.equal(figures.stats, null);
  assert.equal(figures.trend, null);
  assert.equal(markCounts([], ORDER).trained, 0);
});

test('the day tables list every day, also those without an entry', () => {
  const fitness = { weights: {}, steps: { '2026-12-19': 100 }, days: {} };
  assert.deepEqual(everyDate(fitness, fitness.steps, ['sick', 'trained'], '2026-12-22'), ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
});

test('a calendar month or year can be shown, the current one up to today', () => {
  assert.deepEqual(calendarPeriod('2026-10', '2026-12-22'), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(calendarPeriod('2026-12', '2026-12-22'), { from: '2026-12-01', to: '2026-12-22' });
  assert.deepEqual(calendarPeriod('2025', '2026-12-22'), { from: '2025-01-01', to: '2025-12-31' });
  const data = { today: '2026-12-22', fitness: { weights: {}, steps: {}, days: {}, sessions: {} } };
  const values = { '2026-09-30': 1, '2026-10-01': 2, '2026-10-31': 3, '2026-11-01': 4 };
  const set = detailsDataset({ data, values, period: calendarPeriod('2026-10', data.today), order: ORDER });
  assert.deepEqual([set.points.map(({ value }) => value), set.span, set.last], [[2, 3], 31, '2026-10-31']);
});
