/**
 * The basic stock: things almost every household keeps. A new household starts with them
 * (stock 0, no target), so you only enter how much you have and can remove what you do not
 * need. `key` marks an untouched basic article, so the UI can show it in English.
 */
import { newId } from '../shared/ids.mjs';
import { sameName } from './units.mjs';

/** [key, German name, English name, category key, location key, unit] */
export const BASICS = Object.freeze([
  // Fridge
  ['milk', 'Milch', 'Milk', 'chilled', 'fridge', 'pack'],
  ['butter', 'Butter', 'Butter', 'chilled', 'fridge', 'pack'],
  ['eggs', 'Eier', 'Eggs', 'chilled', 'fridge', 'piece'],
  ['cheese', 'Käse', 'Cheese', 'chilled', 'fridge', 'pack'],
  ['yoghurt', 'Joghurt', 'Yoghurt', 'chilled', 'fridge', 'piece'],
  ['cream', 'Sahne', 'Cream', 'chilled', 'fridge', 'pack'],
  ['coldcuts', 'Aufschnitt', 'Cold cuts', 'chilled', 'fridge', 'pack'],
  // Freezer
  ['frozenveg', 'Tiefkühlgemüse', 'Frozen vegetables', 'frozen', 'freezer', 'pack'],
  ['pizza', 'Tiefkühlpizza', 'Frozen pizza', 'frozen', 'freezer', 'piece'],
  // Cupboard
  ['pasta', 'Nudeln', 'Pasta', 'pantry', 'cupboard', 'pack'],
  ['rice', 'Reis', 'Rice', 'pantry', 'cupboard', 'pack'],
  ['flour', 'Mehl', 'Flour', 'pantry', 'cupboard', 'pack'],
  ['sugar', 'Zucker', 'Sugar', 'pantry', 'cupboard', 'pack'],
  ['oil', 'Speiseöl', 'Cooking oil', 'pantry', 'cupboard', 'piece'],
  ['vinegar', 'Essig', 'Vinegar', 'pantry', 'cupboard', 'piece'],
  ['tomatoes', 'Dosentomaten', 'Canned tomatoes', 'pantry', 'cupboard', 'piece'],
  ['stock', 'Gemüsebrühe', 'Vegetable stock', 'pantry', 'cupboard', 'pack'],
  ['coffee', 'Kaffee', 'Coffee', 'pantry', 'cupboard', 'pack'],
  ['tea', 'Tee', 'Tea', 'pantry', 'cupboard', 'pack'],
  ['muesli', 'Müsli', 'Muesli', 'pantry', 'cupboard', 'pack'],
  ['jam', 'Marmelade', 'Jam', 'pantry', 'cupboard', 'piece'],
  ['honey', 'Honig', 'Honey', 'pantry', 'cupboard', 'piece'],
  // Spices
  ['salt', 'Salz', 'Salt', 'spices', 'kitchen', 'pack'],
  ['pepper', 'Pfeffer', 'Pepper', 'spices', 'kitchen', 'pack'],
  ['paprika', 'Paprikapulver', 'Paprika', 'spices', 'kitchen', 'piece'],
  ['oregano', 'Oregano', 'Oregano', 'spices', 'kitchen', 'piece'],
  // Sauces
  ['ketchup', 'Ketchup', 'Ketchup', 'sauces', 'cupboard', 'piece'],
  ['mustard', 'Senf', 'Mustard', 'sauces', 'cupboard', 'piece'],
  ['mayo', 'Mayonnaise', 'Mayonnaise', 'sauces', 'fridge', 'piece'],
  ['soysauce', 'Sojasauce', 'Soy sauce', 'sauces', 'cupboard', 'piece'],
  // Fruit and vegetables (kept where they are, so without a location)
  ['potatoes', 'Kartoffeln', 'Potatoes', 'produce', '', 'pack'],
  ['onions', 'Zwiebeln', 'Onions', 'produce', '', 'piece'],
  ['garlic', 'Knoblauch', 'Garlic', 'produce', '', 'piece'],
  // Drinks
  ['water', 'Mineralwasser', 'Mineral water', 'drinks', 'cellar', 'piece'],
  ['juice', 'Saft', 'Juice', 'drinks', 'cellar', 'piece'],
  // Bathroom
  ['toiletpaper', 'Toilettenpapier', 'Toilet paper', 'drugstore', 'bathroom', 'pack'],
  ['toothpaste', 'Zahnpasta', 'Toothpaste', 'drugstore', 'bathroom', 'piece'],
  ['showergel', 'Duschgel', 'Shower gel', 'drugstore', 'bathroom', 'piece'],
  ['shampoo', 'Shampoo', 'Shampoo', 'drugstore', 'bathroom', 'piece'],
  ['handsoap', 'Handseife', 'Hand soap', 'drugstore', 'bathroom', 'piece'],
  ['deodorant', 'Deo', 'Deodorant', 'drugstore', 'bathroom', 'piece'],
  // Cleaning
  ['dishsoap', 'Spülmittel', 'Washing-up liquid', 'household', 'sink', 'piece'],
  ['dishwasher', 'Spülmaschinentabs', 'Dishwasher tabs', 'household', 'sink', 'pack'],
  ['detergent', 'Waschmittel', 'Laundry detergent', 'household', 'sink', 'pack'],
  ['cleaner', 'Allzweckreiniger', 'All-purpose cleaner', 'household', 'sink', 'piece'],
  ['sponges', 'Schwämme', 'Sponges', 'household', 'sink', 'pack'],
  ['binbags', 'Müllbeutel', 'Bin bags', 'household', 'sink', 'pack'],
  ['kitchenroll', 'Küchenrolle', 'Kitchen roll', 'household', 'kitchen', 'pack'],
  ['foil', 'Alufolie', 'Aluminium foil', 'household', 'kitchen', 'piece'],
  ['bakingpaper', 'Backpapier', 'Baking paper', 'household', 'kitchen', 'piece'],
  // Electronics
  ['batteriesaa', 'Batterien AA', 'AA batteries', 'electronics', 'kitchen', 'pack'],
  ['batteriesaaa', 'Batterien AAA', 'AAA batteries', 'electronics', 'kitchen', 'pack'],
  ['bulbs', 'Glühbirnen', 'Light bulbs', 'electronics', 'cellar', 'piece']
]);

/** English names of untouched basic articles, by key. */
export const BASIC_NAMES_EN = Object.freeze(Object.fromEntries(BASICS.map(([key, , english]) => [key, english])));

/**
 * Adds the basic articles that the household does not have yet (by name), kept by level and "in stock":
 * nobody counts spices or foil, you mark what runs low, and nothing lands on the shopping list at first.
 * They stay `fresh` until changed, so unused ones can be removed at once. Returns how many were added.
 */
export function addBasics(household, stamp) {
  const group = (list, key) => household[list].find((entry) => entry.key === key)?.id ?? '';
  let added = 0;
  for (const [key, name, , category, location, unit] of BASICS) {
    if (household.articles.some((article) => article.key === key || sameName(article.name, name))) continue;
    household.articles.push({
      id: newId(), key, name, categoryId: group('categories', category), locationId: location ? group('locations', location) : '',
      unit, stockMode: 'level', level: 'ok', fresh: true, notes: '', changedAt: stamp
    });
    added++;
  }
  return added;
}

/** A basic article nobody has changed since it was added, and not on the list. */
export const isUnusedBasic = (household, article) => Boolean(article.key && article.fresh) && !article.bought &&
  !household.shopping.some((entry) => entry.articleId === article.id);

/**
 * Basic articles used to be kept by amount, starting at 0. Those still untouched (0, no target, not on the
 * list) are kept by level from now on, "in stock", like new ones. Counted or changed ones stay as they are.
 */
export function keepBasicsByLevel(household) {
  for (const article of household.articles) {
    const untouched = article.key && article.stockMode === 'amount' && article.stock === 0 && article.minStock == null &&
      !household.shopping.some((entry) => entry.articleId === article.id);
    if (!untouched) continue;
    article.stockMode = 'level';
    article.level = 'ok';
    article.fresh = true;
    delete article.stock;
  }
}

/**
 * After the new defaults came (kitchen, under the sink, spices, sauces, electronics): untouched basic
 * articles that still sit in their old default group move to the new one, e.g. salt from "Pantry" to
 * "Spices", washing-up liquid from no location to "Under the sink".
 */
export function moveBasicsToNewGroups(household) {
  const keyOf = (list, id) => household[list].find((group) => group.id === id)?.key;
  const idOf = (list, key) => household[list].find((group) => group.key === key)?.id;
  const OLD = { salt: ['pantry', 'cupboard'], pepper: ['pantry', 'cupboard'], mustard: ['pantry', 'cupboard'], ketchup: ['pantry', 'cupboard'],
    kitchenroll: [null, 'cupboard'], foil: [null, 'cupboard'], bakingpaper: [null, 'cupboard'],
    // Added while "under the sink" was missing, so they have no location yet.
    ...Object.fromEntries(['dishsoap', 'dishwasher', 'detergent', 'cleaner', 'sponges', 'binbags'].map((key) => [key, [null, '']])) };
  for (const article of household.articles) {
    const old = OLD[article.key];
    const basic = old && BASICS.find(([key]) => key === article.key);
    if (!basic) continue;
    const [, , , category, location] = basic;
    if (old[0] && keyOf('categories', article.categoryId) === old[0] && idOf('categories', category)) article.categoryId = idOf('categories', category);
    const fromLocation = article.locationId ? keyOf('locations', article.locationId) : '';
    if (old[1] !== null && fromLocation === old[1] && idOf('locations', location)) article.locationId = idOf('locations', location);
  }
}
