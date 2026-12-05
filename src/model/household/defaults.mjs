/**
 * A new household: one member (the owner), the usual shop sections in the order of a
 * supermarket and the usual storage locations. Names are stored in German; `key` marks
 * an untouched default, so the UI can show it in English (renaming removes the key).
 */
import { newId } from '../ids.mjs';

export const DEFAULT_CATEGORIES = Object.freeze([
  ['produce', 'Obst & Gemüse'], ['bakery', 'Brot & Backwaren'], ['chilled', 'Kühlregal'], ['meat', 'Fleisch & Fisch'],
  ['frozen', 'Tiefkühl'], ['pantry', 'Vorrat & Konserven'], ['drinks', 'Getränke'], ['drugstore', 'Drogerie'],
  ['household', 'Haushalt'], ['other', 'Sonstiges']
]);

export const DEFAULT_LOCATIONS = Object.freeze([
  ['fridge', 'Kühlschrank'], ['freezer', 'Tiefkühler'], ['cupboard', 'Vorratsschrank'], ['sink', 'Unter der Spüle'], ['cellar', 'Keller'], ['bathroom', 'Bad']
]);

const groups = (list) => list.map(([key, name]) => ({ id: newId(), key, name }));

export function newHousehold(name = 'Zuhause') {
  return {
    id: newId(),
    name,
    members: [{ id: newId(), name: 'Ich', role: 'owner' }],
    categories: groups(DEFAULT_CATEGORIES),
    locations: groups(DEFAULT_LOCATIONS),
    articles: [],
    shopping: []
  };
}
