/** Small shape checks shared by the stored documents (planner workspace and household). */

export const isText = (value) => typeof value === 'string';
/** A record with a non-empty string id. */
export const hasId = (record) => Boolean(record) && typeof record.id === 'string' && record.id.length > 0;
/** A calendar date as YYYY-MM-DD that really exists. */
export const isDate = (value) => {
  if (!isText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // Date.parse rolls "2026-02-31" over to March; only a date that reads back the same exists.
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
/** A point in time as an ISO string. */
export const isInstant = (value) => isText(value) && Number.isFinite(Date.parse(value));
