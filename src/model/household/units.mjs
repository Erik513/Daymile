/**
 * Units of the household and the quick input of the shopping list
 * ("2 Milch", "500 g Hack", "1,5 l Wasser").
 */
import { QUANTITY_SCALE } from '../shared/fields.mjs';

/** How many of the base unit one unit is: only grams/kilograms and millilitres/litres convert. */
const BASE = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000] };

/** Converts an amount (thousandths) from one unit to another; null if they do not convert. */
export function convert(amount, from, to) {
  if (from === to) return amount;
  const [fromBase, fromFactor] = BASE[from] ?? [];
  const [toBase, toFactor] = BASE[to] ?? [];
  if (!fromBase || fromBase !== toBase) return null;
  return Math.round(amount * fromFactor / toFactor);
}

/** The words the quick input understands for each unit (German and English, lower case). */
const UNIT_WORDS = {
  piece: ['x', '×', 'stk', 'stk.', 'stück', 'st.', 'pc', 'pcs', 'piece', 'pieces'],
  pack: ['pck', 'pck.', 'pkg', 'packung', 'packungen', 'pack', 'packs', 'pk'],
  g: ['g', 'gr', 'gramm', 'gram', 'grams'],
  kg: ['kg', 'kilo'],
  ml: ['ml'],
  l: ['l', 'liter', 'litre', 'litres', 'liters']
};
const UNIT_OF_WORD = new Map(Object.entries(UNIT_WORDS).flatMap(([unit, words]) => words.map((word) => [word, unit])));

/**
 * Splits a quick input into a name and an optional quantity and unit.
 * A leading number is the quantity ("2 Milch", "2x Milch"); a unit word may follow it ("500 g Hack").
 * Without a leading one, a number at the end counts too ("Milch 2", "Milch x2", "Hack 500 g").
 * Returns `{ name, quantity, unit }` with `quantity` in thousandths, or null for both when none is given.
 */
export function parseItemInput(text) {
  const input = String(text ?? '').trim().replace(/\s+/g, ' ');
  const match = /^(\d{1,9}(?:[.,]\d{1,3})?)(\s*)(?:([a-zäöüß×.]+)\s+)?(.+)$/i.exec(input);
  if (!match) return trailingAmount(input);
  const [, number, gap, word, rest] = match;
  const unit = word ? UNIT_OF_WORD.get(word.toLowerCase()) : null;
  // A number stuck to letters is only an amount when a unit follows ("500g Hack", "2x Milch"), not in a name like "7up".
  if (!gap && !unit) return { name: input, quantity: null, unit: null };
  // A word after the number that is not a unit belongs to the name ("2 rote Paprika").
  const name = word && !unit ? word + ' ' + rest : rest;
  const quantity = Math.round(Number(number.replace(',', '.')) * QUANTITY_SCALE);
  if (!(quantity > 0)) return { name: input, quantity: null, unit: null };
  return { name: name.trim(), quantity, unit: unit ?? null };
}

/** Words after which a number belongs to the name ("Mehl Type 405", "Omega 3", "Vitamin B 12"). */
const NUMBERED_NAME = /(?:^|\s)(?:type|typ|nr\.?|no\.?|gr\.?|größe|size|vitamin|omega|\p{L})$/iu;

/**
 * The amount written after the name. With a unit any number counts ("Hack 500 g"); without one only a whole number
 * up to 99, so that "Milch 1,5" (fat) or "Mehl 405" (type) keep their number.
 */
function trailingAmount(input) {
  const none = { name: input, quantity: null, unit: null };
  const match = /^(.*\p{L}.*?)\s+([x×]\s*)?(\d{1,9}(?:[.,]\d{1,3})?)(?:\s*([a-zäöüß×.]+))?$/iu.exec(input);
  if (!match) return none;
  const [, name, times, number, word] = match;
  const unit = word ? UNIT_OF_WORD.get(word.toLowerCase()) : times ? 'piece' : null;
  if (word && (!unit || times)) return none;
  if (!unit && (!/^\d{1,2}$/.test(number) || NUMBERED_NAME.test(name))) return none;
  const quantity = Math.round(Number(number.replace(',', '.')) * QUANTITY_SCALE);
  return quantity > 0 ? { name, quantity, unit } : none;
}

/** The same name, ignoring case and spaces at the ends: articles are matched by it. */
export const sameName = (a, b) => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');
