/**
 * Statistics over the logged body weights. Pure functions on `{ 'YYYY-MM-DD': kg }`;
 * the UI turns them into numbers, charts and tables.
 */
import { addDays, dayNumber, daysBetween, isoWeekday } from '../shared/calendar.mjs';
import { weekStartOf } from './fitness.mjs';

/** The weights as `[{ date, value }]`, oldest first. */
export const weightSeries = (weights) => Object.keys(weights ?? {}).sort().map((date) => ({ date, value: weights[date] }));

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
export const roundTo = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Entries of the last `days` days up to and including `today` (0 keeps everything). */
export const lastDays = (points, today, days) => days ? points.filter(({ date }) => date > addDays(today, -days) && date <= today) : points;

/** For each point the average of the entries within the last `window` days (including the day itself). */
export function movingAverage(points, window = 7) {
  const result = [];
  let start = 0;
  let sum = 0;
  for (let index = 0; index < points.length; index++) {
    sum += points[index].value;
    while (daysBetween(points[start].date, points[index].date) >= window) sum -= points[start++].value;
    result.push({ date: points[index].date, value: sum / (index - start + 1) });
  }
  return result;
}

/** Count, first/last, change, average, extremes, standard deviation and the share of days with an entry. */
export function summary(points) {
  if (!points.length) return null;
  const values = points.map(({ value }) => value);
  const average = mean(values);
  const sorted = [...values].sort((a, b) => a - b);
  const extreme = (pick) => points.find(({ value }) => value === pick);
  const span = daysBetween(points[0].date, points.at(-1).date) + 1;
  return {
    count: points.length,
    first: points[0],
    last: points.at(-1),
    change: points.at(-1).value - points[0].value,
    average,
    median: sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    min: extreme(sorted[0]),
    max: extreme(sorted.at(-1)),
    deviation: Math.sqrt(mean(values.map((value) => (value - average) ** 2))),
    span,
    coverage: points.length / span
  };
}

/**
 * Trend in kg per week: a straight line through the entries of the last `days` days before the newest one.
 * Needs at least five entries spread over ten days, otherwise null.
 */
export function weeklyTrend(points, days = 28) {
  if (!points.length) return null;
  const end = points.at(-1).date;
  const window = points.filter(({ date }) => daysBetween(date, end) < days);
  if (window.length < 5 || daysBetween(window[0].date, end) < 10) return null;
  const base = dayNumber(window[0].date);
  const xs = window.map(({ date }) => dayNumber(date) - base);
  const ys = window.map(({ value }) => value);
  const xMean = mean(xs);
  const yMean = mean(ys);
  const denominator = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
  return denominator ? xs.reduce((sum, x, index) => sum + (x - xMean) * (ys[index] - yMean), 0) / denominator * 7 : null;
}

/** The date the trend reaches `target`, at most two years ahead, or null (no trend, wrong direction or reached). */
export function projectedDate(latest, target, perWeek) {
  if (!latest || perWeek === null || perWeek === 0) return null;
  const remaining = target - latest.value;
  if (remaining === 0 || Math.sign(remaining) !== Math.sign(perWeek)) return null;
  const days = Math.ceil(remaining / perWeek * 7);
  return days > 730 ? null : addDays(latest.date, days);
}

/** Per calendar month: count, average, extremes and the last value, oldest first. */
export function monthlySummary(points) {
  const months = new Map();
  for (const point of points) {
    const key = point.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(point);
  }
  return [...months].map(([month, entries]) => {
    const values = entries.map(({ value }) => value);
    return { month, count: entries.length, average: mean(values), min: Math.min(...values), max: Math.max(...values), first: entries[0], last: entries.at(-1) };
  });
}

/** Per week (starting on `weekStart`, 1 = Monday): the average and its change to the previous week with entries. */
export function weeklySummary(points, weekStart = 1) {
  const weeks = new Map();
  for (const point of points) {
    const key = weekStartOf(point.date, weekStart);
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(point.value);
  }
  let previous = null;
  return [...weeks].map(([from, values]) => {
    const average = mean(values);
    const week = { from, count: values.length, average, change: previous === null ? null : average - previous };
    previous = average;
    return week;
  });
}

/** For each weekday (ISO 1–7) the average and how far it lies from the overall average. */
export function weekdayDeviation(points) {
  if (!points.length) return [];
  const overall = mean(points.map(({ value }) => value));
  return Array.from({ length: 7 }, (_, index) => {
    const values = points.filter(({ date }) => isoWeekday(date) === index + 1).map(({ value }) => value);
    return { weekday: index + 1, count: values.length, average: values.length ? mean(values) : null, deviation: values.length ? mean(values) - overall : null };
  });
}

/** Days in a row with an entry, counted back from `today` (or from yesterday while today has none yet). */
export function loggingStreak(weights, today) {
  let day = Object.hasOwn(weights, today) ? today : addDays(today, -1);
  let streak = 0;
  while (Object.hasOwn(weights, day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}

/** "Nice" axis ticks covering `low` … `high` with about `count` steps. */
export function axisTicks(low, high, count = 5) {
  // Unusable input (NaN, Infinity, reversed) gives a plain 0–1 axis instead of a loop that never ends.
  if (!Number.isFinite(low) || !Number.isFinite(high) || high < low) return { ticks: [0, 1], min: 0, max: 1 };
  const span = high - low || 1;
  const rough = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough);
  const first = Math.floor(low / step) * step;
  // The last tick lies at or above `high`, so the data never leaves the axis; the number of steps is bounded.
  const intervals = Math.min(100, Math.max(1, Math.ceil((high - first) / step - 0.001)));
  const ticks = Array.from({ length: intervals + 1 }, (_, index) => roundTo(first + index * step, 6));
  return { ticks, min: ticks[0], max: ticks.at(-1) };
}

