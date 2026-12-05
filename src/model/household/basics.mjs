/**
 * The basic stock: things almost every household keeps. A new household starts with them
 * (stock 0, no target), so you only enter how much you have and can remove what you do not
 * need. `key` marks an untouched basic article, so the UI can show it in English.
 */
import { newId } from '../ids.mjs';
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
  ['salt', 'Salz', 'Salt', 'pantry', 'cupboard', 'pack'],
  ['pepper', 'Pfeffer', 'Pepper', 'pantry', 'cupboard', 'pack'],
  ['oil', 'Speiseöl', 'Cooking oil', 'pantry', 'cupboard', 'piece'],
  ['vinegar', 'Essig', 'Vinegar', 'pantry', 'cupboard', 'piece'],
  ['tomatoes', 'Dosentomaten', 'Canned tomatoes', 'pantry', 'cupboard', 'piece'],
  ['stock', 'Gemüsebrühe', 'Vegetable stock', 'pantry', 'cupboard', 'pack'],
  ['coffee', 'Kaffee', 'Coffee', 'pantry', 'cupboard', 'pack'],
  ['tea', 'Tee', 'Tea', 'pantry', 'cupboard', 'pack'],
  ['muesli', 'Müsli', 'Muesli', 'pantry', 'cupboard', 'pack'],
  ['jam', 'Marmelade', 'Jam', 'pantry', 'cupboard', 'piece'],
  ['honey', 'Honig', 'Honey', 'pantry', 'cupboard', 'piece'],
  ['mustard', 'Senf', 'Mustard', 'pantry', 'cupboard', 'piece'],
  ['ketchup', 'Ketchup', 'Ketchup', 'pantry', 'cupboard', 'piece'],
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
  ['kitchenroll', 'Küchenrolle', 'Kitchen roll', 'household', 'cupboard', 'pack'],
  ['foil', 'Alufolie', 'Aluminium foil', 'household', 'cupboard', 'piece'],
  ['bakingpaper', 'Backpapier', 'Baking paper', 'household', 'cupboard', 'piece']
]);

/** English names of untouched basic articles, by key. */
export const BASIC_NAMES_EN = Object.freeze(Object.fromEntries(BASICS.map(([key, , english]) => [key, english])));

/**
 * Adds the basic articles that the household does not have yet (by name), kept by amount with
 * stock 0 and no target, so nothing lands on the shopping list. Returns how many were added.
 */
export function addBasics(household, stamp) {
  const group = (list, key) => household[list].find((entry) => entry.key === key)?.id ?? '';
  let added = 0;
  for (const [key, name, , category, location, unit] of BASICS) {
    if (household.articles.some((article) => article.key === key || sameName(article.name, name))) continue;
    household.articles.push({
      id: newId(), key, name, categoryId: group('categories', category), locationId: location ? group('locations', location) : '',
      unit, stockMode: 'amount', stock: 0, notes: '', changedAt: stamp
    });
    added++;
  }
  return added;
}

/** An untouched basic article nobody has used yet: no stock, no target, not on the list. */
export const isUnusedBasic = (household, article) => Boolean(article.key) && article.stockMode === 'amount' &&
  article.stock === 0 && article.minStock == null && !household.shopping.some((entry) => entry.articleId === article.id);
