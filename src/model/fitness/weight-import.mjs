/**
 * Reads body weights, steps and day marks from pasted or exported text, one day per line.
 *
 * Plain lines: a date and a weight, e.g.
 *   2023-04-24;74,30        24.04.2023 74,3        24.4.23<TAB>74.3
 * With a header line (the same file Daymile exports): columns separated by ; or a tab, named
 *   Datum;Gewicht;Trainiert;Alkohol;Krank;Schritte      (English names work too)
 * The marks are filled with x, 1, ja or yes; for trainings every x counts (xx = two trainings) or a number. The weight may be empty on days that only have marks.
 *
 * The date is an ISO date or day.month.year (two-digit years count as 20xx); the weight is a number
 * between 10 and 700 with a comma or point.
 */
import { MAX_BODY_WEIGHT, MAX_STEPS, MIN_BODY_WEIGHT } from './fitness.mjs';

const pad = (value) => String(value).padStart(2, '0');

function dateOf(text) {
  let match = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), end: match.index + match[0].length };
  match = /(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?!\d)/.exec(text);
  if (!match) return null;
  const year = Number(match[3]);
  return { year: year < 100 ? 2000 + year : year, month: Number(match[2]), day: Number(match[1]), end: match.index + match[0].length };
}

/** `{ iso, end }` for a valid calendar date in `text`, else null. */
function validDate(text) {
  const date = dateOf(text);
  if (!date || date.month < 1 || date.month > 12 || date.day < 1 || date.year < 1900) return null;
  const iso = `${date.year}-${pad(date.month)}-${pad(date.day)}`;
  return new Date(iso + 'T00:00:00Z').getUTCDate() === date.day ? { iso, end: date.end } : null;
}

/** A weight in a line: a number of at most three digits, rounded to two decimal places. Longer numbers (5000) are refused, not cut short. */
const weightIn = (text) => [...text.matchAll(/(?<![\d.,])\d{1,3}(?:[.,]\d+)?(?!\d|[.,]\d)/g)]
  .map(([number]) => Math.round(Number(number.replace(',', '.')) * 100) / 100).find((number) => number >= MIN_BODY_WEIGHT && number <= MAX_BODY_WEIGHT);

const COLUMNS = {
  date: /^(datum|date|tag|day)$/i,
  weight: /gewicht|weight/i,
  trained: /trainiert|training|workout|sport/i,
  alcohol: /alkohol|alcohol/i,
  sick: /krank|^sick|^ill$/i,
  steps: /schritte|steps/i
};
const isSet = (cell) => String(cell ?? '').trim() !== '' && !/^(0|nein|no|false|-|–)$/i.test(String(cell).trim());

/** Number of trainings in a cell: xx = 2, 3 = 3, any other mark = 1, empty or 0 = 0. */
function trainings(cell) {
  const text = String(cell ?? '').trim();
  if (/^\d+$/.test(text)) return Math.min(9, Number(text));
  if (/^x+$/i.test(text)) return Math.min(9, text.length);
  return isSet(text) ? 1 : 0;
}

/** Column positions when the first line with content is a header, else null. */
function headerOf(lines) {
  const first = lines.find((line) => line.trim());
  if (!first || !/[;\t]/.test(first)) return null;
  const names = first.split(/[;\t]/).map((cell) => cell.trim());
  const columns = {};
  for (const [key, pattern] of Object.entries(COLUMNS)) {
    const index = names.findIndex((name, position) => pattern.test(name) && !Object.values(columns).includes(position));
    if (index >= 0) columns[key] = index;
  }
  return columns.date !== undefined && Object.keys(columns).length > 1 ? columns : null;
}

/**
 * Returns `{ weights: { 'YYYY-MM-DD': kg }, steps: { 'YYYY-MM-DD': count }, marks: { 'YYYY-MM-DD': { trained?, alcohol?, sick? } }, skipped }`.
 * `skipped` counts lines that look like entries but have no valid date or weight, or lie after `today`.
 */
export function parseWeights(text, today) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  const columns = headerOf(lines);
  const weights = {};
  const marks = {};
  const steps = {};
  let skipped = 0;
  const header = columns && lines.findIndex((line) => line.trim());

  lines.forEach((line, index) => {
    if (!/\d/.test(line) || index === header) return;
    if (columns && /[;	]/.test(line)) {
      const cells = line.split(/[;\t]/);
      const date = validDate(cells[columns.date] ?? '');
      const weightText = (cells[columns.weight] ?? '').trim();
      const weight = weightText ? weightIn(weightText) : undefined;
      const set = Object.fromEntries(['trained', 'alcohol', 'sick'].filter((key) => columns[key] !== undefined && (key === 'trained' ? trainings(cells[columns[key]]) > 0 : isSet(cells[columns[key]])))
        .map((key) => [key, key === 'trained' ? trainings(cells[columns[key]]) : true]));
      // Thousands may be written with a point or a space.
      const stepsText = (cells[columns.steps] ?? '').replace(/[.\s]/g, '');
      const count = /^\d+$/.test(stepsText) && Number(stepsText) <= MAX_STEPS ? Number(stepsText) : undefined;
      if (!date || date.iso > today || (weightText && weight === undefined) || (stepsText && count === undefined)) {
        skipped++;
      } else if (weight !== undefined || count || Object.keys(set).length) {
        if (count) steps[date.iso] = count;
        if (weight !== undefined) weights[date.iso] = weight;
        if (Object.keys(set).length) marks[date.iso] = set;
      }
      return;
    }
    const date = validDate(line);
    const weight = date && weightIn(line.slice(date.end));
    if (!date || weight === undefined || date.iso > today) {
      skipped++;
      return;
    }
    weights[date.iso] = weight;
  });
  return { weights, steps, marks, skipped };
}
