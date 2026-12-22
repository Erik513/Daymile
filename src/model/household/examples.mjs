/**
 * Example articles for a new household, so the shopping list and the stock are not empty on the
 * first visit. They are marked `sample` and go away with "Remove examples"; an edited one is kept.
 */
import { newId } from '../shared/ids.mjs';

/** Adds the examples to a new household (from `newHousehold()`); `stamp` is the time as ISO text. */
export function withExamples(household, stamp) {
  const group = (list, key) => household[list].find((entry) => entry.key === key)?.id ?? '';
  const article = (name, category, location, fields) => ({
    id: newId(), name, categoryId: group('categories', category), locationId: group('locations', location),
    unit: 'piece', notes: '', changedAt: stamp, sample: true, ...fields
  });
  const coffee = article('Kaffee', 'pantry', 'cupboard', { unit: 'g', stockMode: 'amount', stock: 200_000, minStock: 500_000 });
  const milk = article('Milch', 'chilled', 'fridge', { unit: 'l', stockMode: 'amount', stock: 2_000, minStock: 1_000 });
  const salt = article('Salz', 'pantry', 'cupboard', { stockMode: 'level', level: 'ok' });
  const soap = article('Spülmittel', 'household', '', { stockMode: 'level', level: 'low' });
  const apples = article('Äpfel', 'produce', '', { stockMode: 'none' });
  const entry = (item, source, fields = {}) => ({ id: newId(), articleId: item.id, source, changedAt: stamp, ...fields });
  return {
    ...household,
    articles: [coffee, milk, salt, soap, apples],
    shopping: [
      entry(coffee, 'lowStock', { quantity: 300_000, unit: 'g' }),
      entry(soap, 'lowStock'),
      entry(apples, 'manual', { quantity: 6_000, unit: 'piece' })
    ]
  };
}

/** English names of the examples, for showing them in English while they are untouched. */
export const EXAMPLE_NAMES_EN = { Kaffee: 'Coffee', Milch: 'Milk', Salz: 'Salt', Spülmittel: 'Washing-up liquid', Äpfel: 'Apples' };
