/**
 * Reads body weights, steps and day marks from pasted or exported text, one day per line.
 *
 * Plain lines: a date and a weight, e.g.
 *   2023-04-24;74,30        24.04.2023 74,3        24.4.23<TAB>74.3
 * With a header line (the same file Daymile exports): columns separated by ; a tab or a comma, named
 *   Datum;Gewicht;Trainiert;Alkohol;Krank;Schritte      (English names work too)
 * The marks are filled with x, 1, ja or yes; for trainings every x counts (xx = two trainings) or a number. The weight may be empty on days that only have marks.
 *
 * The date is an ISO date or day.month.year (two-digit years count as 20xx); the weight is a number
 * between 10 and 700 with a comma or point.
 */
import { MAX_BODY_WEIGHT, MAX_STEPS, MIN_BODY_WEIGHT } from './limits.mjs';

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

/** The cells of a line; a comma separates only outside "quotes", which then hold decimal commas. */
function cellsOf(line, separator) {
  if (separator !== ',') return line.split(separator).map(unquote);
  return (line.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g) ?? []).slice(0, -1).map((cell) => unquote(cell.replace(/,$/, '')));
}
const unquote = (cell) => cell.trim().replace(/^"(.*)"$/, '$1').replaceAll('""', '"').trim();

/** `{ line, separator, columns, ignored }` when the first line with content is a header, `{ unknown: true }` for a header Daymile cannot read, else null. */
function headerOf(lines) {
  const line = lines.findIndex((each) => each.trim());
  const first = lines[line];
  if (first === undefined) return null;
  const separator = /;/.test(first) ? ';' : /\t/.test(first) ? '\t' : /,/.test(first) ? ',' : null;
  // A header names its columns: it has letters and no date.
  if (!/\p{L}/u.test(first) || validDate(first)) return null;
  const names = separator ? cellsOf(first, separator) : [first.trim()];
  const columns = {};
  for (const [key, pattern] of Object.entries(COLUMNS)) {
    const index = names.findIndex((name, position) => pattern.test(name) && !Object.values(columns).includes(position));
    if (index >= 0) columns[key] = index;
  }
  if (!separator || columns.date === undefined || Object.keys(columns).length < 2) return { line, unknown: true };
  return { line, separator, columns, ignored: names.filter((name, position) => name && !Object.values(columns).includes(position)) };
}

/**
 * Returns `{ weights: { 'YYYY-MM-DD': kg }, steps: { 'YYYY-MM-DD': count }, marks: { 'YYYY-MM-DD': { trained?, alcohol?, sick? } }, skipped, problems, ignored, unknownHeader }`.
 * `skipped` counts lines that look like entries but are not taken; `problems` says for each which line it is and why:
 * 'date' (none or not a real one), 'future', 'weight' or 'steps'. `ignored` are the column names that are not read.
 */
export function parseWeights(text, today) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = headerOf(lines);
  const columns = header?.columns;
  const weights = {};
  const marks = {};
  const steps = {};
  const problems = [];

  lines.forEach((line, index) => {
    if (!/\d/.test(line) || index === header?.line) return;
    const problem = (reason) => problems.push({ line: index + 1, text: line.trim().slice(0, 40), reason });
    if (columns && line.includes(header.separator)) {
      const cells = cellsOf(line, header.separator);
      const date = validDate(cells[columns.date] ?? '');
      const weightText = (cells[columns.weight] ?? '').trim();
      const weight = weightText ? weightIn(weightText) : undefined;
      const set = Object.fromEntries(['trained', 'alcohol', 'sick'].filter((key) => columns[key] !== undefined && (key === 'trained' ? trainings(cells[columns[key]]) > 0 : isSet(cells[columns[key]])))
        .map((key) => [key, key === 'trained' ? trainings(cells[columns[key]]) : true]));
      // Thousands may be written with a point or a space.
      const stepsText = (cells[columns.steps] ?? '').replace(/[.\s]/g, '');
      const count = /^\d+$/.test(stepsText) && Number(stepsText) <= MAX_STEPS ? Number(stepsText) : undefined;
      if (!date) problem('date');
      else if (date.iso > today) problem('future');
      else if (weightText && weight === undefined) problem('weight');
      else if (stepsText && count === undefined) problem('steps');
      else if (weight !== undefined || count || Object.keys(set).length) {
        if (count) steps[date.iso] = count;
        if (weight !== undefined) weights[date.iso] = weight;
        if (Object.keys(set).length) marks[date.iso] = set;
      }
      return;
    }
    const date = validDate(line);
    const weight = date && weightIn(line.slice(date.end));
    if (!date) problem('date');
    else if (date.iso > today) problem('future');
    else if (weight === undefined) problem('weight');
    else weights[date.iso] = weight;
  });
  // What there is nothing to say about is left out.
  return { weights, steps, marks, skipped: problems.length, ...(problems.length ? { problems } : {}),
    ...(header?.ignored?.length ? { ignored: header.ignored } : {}), ...(header?.unknown ? { unknownHeader: true } : {}) };
}
