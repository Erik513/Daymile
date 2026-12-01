import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisTicks, lastDays, loggingStreak, monthlySummary, movingAverage, projectedDate, summary, weekdayDeviation, weeklySummary, weeklyTrend, weightSeries } from '../src/model/weight-stats.mjs';

// Mondays 2026-11-02 … : one value per day, falling by 0.1 kg a day from 82.
const weights = {};
for (let day = 0; day < 35; day++) weights[new Date(Date.UTC(2026, 10, 2 + day)).toISOString().slice(0, 10)] = Math.round((82 - day * 0.1) * 100) / 100;
const points = weightSeries(weights);

test('the series is sorted and summarised', () => {
  assert.equal(points.length, 35);
  assert.equal(points[0].date, '2026-11-02');
  const stats = summary(points);
  assert.equal(stats.count, 35);
  assert.equal(stats.first.value, 82);
  assert.equal(stats.last.value, 78.6);
  assert.ok(Math.abs(stats.change + 3.4) < 1e-9);
  assert.equal(stats.min.date, '2026-12-06');
  assert.equal(stats.max.date, '2026-11-02');
  assert.equal(stats.coverage, 1);
  assert.ok(Math.abs(stats.average - 80.3) < 1e-9);
  assert.equal(summary([]), null);
});

test('a gap lowers the share of days with an entry', () => {
  const stats = summary(weightSeries({ '2026-12-01': 80, '2026-12-05': 81 }));
  assert.equal(stats.span, 5);
  assert.equal(stats.coverage, 0.4);
  assert.equal(stats.median, 80.5);
});

test('the range keeps the last days and the moving average smooths them', () => {
  assert.equal(lastDays(points, '2026-12-06', 7).length, 7);
  assert.equal(lastDays(points, '2026-12-06', 0).length, 35);
  const average = movingAverage(points, 7);
  assert.equal(average[0].value, 82);
  assert.ok(Math.abs(average[6].value - 81.7) < 1e-9);
  assert.ok(Math.abs(average.at(-1).value - 78.9) < 1e-9);
});

test('the trend per week follows the line and projects the target date', () => {
  const trend = weeklyTrend(points);
  assert.ok(Math.abs(trend + 0.7) < 1e-9);
  assert.equal(weeklyTrend(points.slice(0, 3)), null);
  const latest = points.at(-1);
  // 1.6 kg to go at 0.7 kg a week: 16 days.
  assert.equal(projectedDate(latest, 77, trend), '2026-12-22');
  assert.equal(projectedDate(latest, 80, trend), null);
  assert.equal(projectedDate(latest, 77, 0.3), null);
  assert.equal(projectedDate(latest, 77, null), null);
});

test('months, weeks and weekdays are grouped', () => {
  const months = monthlySummary(points);
  assert.deepEqual(months.map(({ month, count }) => [month, count]), [['2026-11', 29], ['2026-12', 6]]);
  assert.equal(months[1].last.value, 78.6);
  const weeks = weeklySummary(points, 1);
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0].change, null);
  assert.ok(Math.abs(weeks[1].change + 0.7) < 1e-9);
  const sunday = weeklySummary(weightSeries({ '2026-12-05': 80, '2026-12-06': 82, '2026-12-07': 84 }), 7);
  assert.deepEqual(sunday.map(({ from, count }) => [from, count]), [['2026-11-29', 1], ['2026-12-06', 2]]);
  const days = weekdayDeviation(points);
  assert.equal(days.length, 7);
  assert.equal(days[0].count, 5);
  assert.ok(Math.abs(days.reduce((sum, { deviation, count }) => sum + deviation * count, 0)) < 1e-9);
});

test('the logging streak counts back from today or yesterday', () => {
  assert.equal(loggingStreak(weights, '2026-12-06'), 35);
  assert.equal(loggingStreak(weights, '2026-12-07'), 35);
  assert.equal(loggingStreak(weights, '2026-12-08'), 0);
  assert.equal(loggingStreak({}, '2026-12-08'), 0);
});

test('axis ticks are round numbers that cover the data', () => {
  const { ticks, min, max } = axisTicks(78.6, 82);
  assert.ok(min <= 78.6 && max >= 82);
  assert.ok(ticks.length >= 3 && ticks.length <= 8);
  assert.deepEqual(axisTicks(0, 100, 5).ticks, [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(axisTicks(80, 80).ticks.length > 1, true);
});

test('the axis always covers the data on both sides', () => {
  for (const [low, high] of [[-0.34, 0.42], [-0.5, 0.34], [78.6, 82], [0.1, 0.1], [81.7, 92.9], [-3, 3.01], [60, 100]]) {
    const { ticks, min, max } = axisTicks(low, high);
    assert.ok(min <= low && max >= high, low + '…' + high + ' → ' + min + '…' + max);
    assert.ok(ticks.length >= 2 && ticks.length <= 9, String(ticks.length));
  }
});

test('the axis ends even for unusable or extreme input', () => {
  for (const [low, high] of [[NaN, 5], [1, NaN], [Infinity, Infinity], [-Infinity, 3], [5, 1], [1e16, 1e16 + 1], [1e300, 1e301], [0, 1e-12], [-1e9, 1e9]]) {
    const { ticks } = axisTicks(low, high);
    assert.ok(ticks.length >= 2 && ticks.length <= 101 && ticks.every(Number.isFinite), low + '…' + high + ' gave ' + ticks.length + ' ticks');
  }
});
