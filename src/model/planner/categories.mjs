/** Categories group tasks, routines and goals. */
import { newId } from '../shared/ids.mjs';
import { CATEGORY_COLORS } from '../../data/workspace-schema.mjs';
import { ENTRY_KINDS } from './entries.mjs';
import { notFound, PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';

export { CATEGORY_COLORS };
const MAX_CATEGORIES = 100;

const missing = () => notFound('This category no longer exists.', 'Diese Kategorie gibt es nicht mehr.');
const validName = (value) => field.text(value, 48, ['The category name', 'Der Kategoriename'], true).normalize('NFC');
const byName = (categories, name) => categories.find((category) => category.name.toLowerCase() === name.toLowerCase());

function validColor(value) {
  if (value === undefined || value === '' || value === null) return undefined;
  if (!CATEGORY_COLORS.includes(value)) throw new PlannerError('Choose a valid color.', 'Wähle eine gültige Farbe.');
  return value;
}

function add(categories, name, color) {
  if (categories.length >= MAX_CATEGORIES) {
    throw new PlannerError('You can create up to ' + MAX_CATEGORIES + ' categories.',
      'Du kannst bis zu ' + MAX_CATEGORIES + ' Kategorien anlegen.');
  }
  const category = { id: newId(), name };
  if (color) category.color = color;
  categories.push(category);
  return category;
}

const MAX_CATEGORIES_PER_ENTRY = 10;

/** The categories of a stored entry; older entries store a single `categoryId`. */
export const categoryIdsOf = (entry) => entry?.categoryIds ?? (entry?.categoryId ? [entry.categoryId] : []);

/**
 * Resolves the categories of an entry from `categoryIds` (or the older single
 * `categoryId`) plus an optional `newCategoryName`, which is created on demand.
 */
export function categoriesForEntry(categories, input, entry) {
  let ids;
  if (Object.hasOwn(input, 'categoryIds')) ids = input.categoryIds;
  else if (Object.hasOwn(input, 'categoryId')) ids = input.categoryId ? [input.categoryId] : [];
  else ids = categoryIdsOf(entry);
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw missing();
  ids = [...new Set(ids.filter(Boolean))];
  for (const id of ids) if (!categories.some((category) => category.id === id)) throw missing();
  if (Object.hasOwn(input, 'newCategoryName') && String(input.newCategoryName ?? '').trim()) {
    const name = validName(input.newCategoryName);
    const category = byName(categories, name) ?? add(categories, name);
    if (!ids.includes(category.id)) ids.push(category.id);
  }
  if (ids.length > MAX_CATEGORIES_PER_ENTRY) {
    throw new PlannerError('An entry can have up to ' + MAX_CATEGORIES_PER_ENTRY + ' categories.',
      'Ein Eintrag kann bis zu ' + MAX_CATEGORIES_PER_ENTRY + ' Kategorien haben.');
  }
  return ids;
}

/** Stores `ids` on `entry` in the current format. */
export function setCategories(entry, ids) {
  delete entry.categoryId;
  if (ids.length) entry.categoryIds = ids;
  else delete entry.categoryIds;
}

/** Creates or renames a category (`{ id?, name, color? }`). */
export function saveCategory(state, { id, name, color }) {
  const category = id ? state.categories.find((entry) => entry.id === id) : undefined;
  if (id && !category) throw missing();
  const validated = validName(name);
  const existing = byName(state.categories, validated);
  if (existing && existing !== category) {
    throw new PlannerError('A category with that name already exists.', 'Eine Kategorie mit diesem Namen gibt es bereits.', 409);
  }
  const chosenColor = validColor(color);
  if (!category) return add(state.categories, validated, chosenColor);
  category.name = validated;
  if (color !== undefined) {
    if (chosenColor) category.color = chosenColor;
    else delete category.color;
  }
  return category;
}

/** Removes a category; its entries stay in the planner as uncategorized. */
export function deleteCategory(state, { id }) {
  const index = state.categories.findIndex((category) => category.id === id);
  if (index < 0) throw missing();
  state.categories.splice(index, 1);
  for (const collection of Object.values(ENTRY_KINDS)) {
    for (const entry of state[collection] ?? []) {
      const ids = categoryIdsOf(entry);
      if (ids.includes(id)) setCategories(entry, ids.filter((other) => other !== id));
    }
  }
}
