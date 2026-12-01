/**
 * Reads body weights from pasted or exported text, one entry per line, e.g.
 *   2023-04-24;74,30        24.04.2023 74,3        24.4.23<TAB>74.3
 * The date is an ISO date or day.month.year (two-digit years count as 20xx);
 * the weight is the first number after it between 10 and 700 (comma or point).
 */
import { MAX_BODY_WEIGHT, MIN_BODY_WEIGHT } from './fitness.mjs';

const pad = (value) => String(value).padStart(2, '0');

function dateOf(line) {
  let match = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(line);
  if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), end: match.index + match[0].length };
  match = /(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?!\d)/.exec(line);
  if (!match) return null;
  const year = Number(match[3]);
  return { year: year < 100 ? 2000 + year : year, month: Number(match[2]), day: Number(match[1]), end: match.index + match[0].length };
}

/**
 * Returns `{ weights: { 'YYYY-MM-DD': kg }, skipped }`. `skipped` counts lines that look like entries
 * (they contain a digit) but have no valid date, no usable weight or lie after `today`.
 */
export function parseWeights(text, today) {
  const weights = {};
  let skipped = 0;
  for (const line of String(text).split(/\r?\n/)) {
    if (!/\d/.test(line)) continue;
    const date = dateOf(line);
    const iso = date && `${date.year}-${pad(date.month)}-${pad(date.day)}`;
    const valid = iso && date.month >= 1 && date.month <= 12 && date.day >= 1 &&
      new Date(iso + 'T00:00:00Z').getUTCDate() === date.day && date.year >= 1900;
    const weight = valid && [...line.slice(date.end).matchAll(/\d{1,3}(?:[.,]\d{1,3})?/g)]
      .map(([number]) => Number(number.replace(',', '.'))).find((number) => number >= MIN_BODY_WEIGHT && number <= MAX_BODY_WEIGHT);
    if (!valid || weight === undefined || iso > today) {
      skipped++;
      continue;
    }
    weights[iso] = weight;
  }
  return { weights, skipped };
}
