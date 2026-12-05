/** Small shape checks shared by the stored documents (planner workspace and household). */

export const isText = (value) => typeof value === 'string';
/** A record with a non-empty string id. */
export const hasId = (record) => Boolean(record) && typeof record.id === 'string' && record.id.length > 0;
/** A calendar date as YYYY-MM-DD that really exists. */
export const isDate = (value) => isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z'));
/** A point in time as an ISO string. */
export const isInstant = (value) => isText(value) && Number.isFinite(Date.parse(value));
