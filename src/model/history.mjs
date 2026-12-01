/**
 * Date-keyed history logs: `{ 'YYYY-MM-DD': value }`, kept to the most recent
 * `HISTORY_LIMIT` entries so the stored planner stays small.
 */
export const HISTORY_LIMIT = 400;

/** Sets (or, for `null`, removes) the value for `date` and drops the oldest entries over the limit. */
export function writeLog(log, date, value, limit = HISTORY_LIMIT) {
  const next = { ...(log ?? {}) };
  if (value === null) delete next[date];
  else next[date] = value;
  const dates = Object.keys(next).sort();
  for (const old of dates.slice(0, Math.max(0, dates.length - limit))) delete next[old];
  return next;
}
