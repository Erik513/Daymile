/**
 * The figures behind the detail view of body weight and steps: the days of a range, the marks in it and the statistics.
 * Pure; the UI passes in `order` (the marks it shows, e.g. ['sick', 'trained']) and formats the numbers.
 */
import { addDays, daysBetween } from '../calendar.mjs';
import { loggedDates, marksOf } from './fitness.mjs';
import { lastDays, loggingStreak, movingAverage, summary, weeklyTrend, weightSeries } from './weight-stats.mjs';

/** How often each mark was set in these day sets; training counts every session. */
export const markCounts = (sets, order) => Object.fromEntries(order.map((mark) => [mark, mark === 'trained' ? sets.reduce((sum, set) => sum + set.trained, 0) : sets.filter((set) => set[mark]).length]));

/** The marked days from `first` to `today`, with how often each mark was set (trainings per session, alcohol and sick per day). */
export function marksIn(fitness, first, today, order) {
  const marks = new Map(loggedDates(fitness).filter((date) => date >= first && date <= today).map((date) => [date, marksOf(fitness, date)])
    .filter(([, set]) => order.some((mark) => set[mark])));
  return { marks, counts: markCounts([...marks.values()], order), trainedDays: [...marks.values()].filter((set) => set.trained).length };
}

/** The days of a view: those with a value, and those that only have marks. */
export function listedDates(fitness, values, order) {
  const marked = loggedDates(fitness).filter((date) => order.some((mark) => marksOf(fitness, date)[mark]));
  return [...new Set([...Object.keys(values), ...marked])].sort();
}

/** Every day from the first one with anything to `today`, so a day without an entry can be seen and filled in. */
export function everyDate(fitness, values, order, today) {
  const [first] = listedDates(fitness, values, order);
  return first ? Array.from({ length: daysBetween(first, today) + 1 }, (_, index) => addDays(first, index)) : [];
}

/**
 * Everything the detail view needs for the last `range` days (0 or null = all entries) of `values` (date → value):
 * the points of the range, the 7-day average per date, the marks and the number of days (`span`).
 * `data` is the planner snapshot with the Fitness day as `today`.
 */
export function detailsDataset({ data, values, range, order }) {
  const { fitness, today } = data;
  const all = weightSeries(values);
  const first = range ? addDays(today, -(range - 1)) : (listedDates(fitness, values, order)[0] ?? today);
  return {
    range, data, fitness, values, all, first, span: daysBetween(first, today) + 1,
    points: lastDays(all, today, range),
    average: new Map(movingAverage(all, 7).map(({ date, value }) => [date, value])),
    ...marksIn(fitness, first, today, order)
  };
}

/**
 * The numbers of the figure cells: `stats` of the range (null without entries), the weekly `trend` (null without enough
 * entries), the `overallChange` of all entries, the logging `streak`, the share of days of each mark in `span`
 * (percent) and the trainings per week.
 */
export function figureStats({ data, values, all, points, counts, span }) {
  const stats = summary(points);
  const share = (count) => Math.round(count / span * 100);
  return {
    stats,
    trend: stats ? weeklyTrend(all) : null,
    overallChange: stats ? summary(all).change : null,
    streak: stats ? loggingStreak(values, data.today) : null,
    shares: { alcohol: share(counts.alcohol ?? 0), sick: share(counts.sick ?? 0) },
    trainedPerWeek: Math.round((counts.trained ?? 0) / span * 70) / 10
  };
}
