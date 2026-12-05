/**
 * A new household: one member (the owner), the usual shop sections in the order of a
 * supermarket and the usual storage locations. Names are stored in German; `key` marks
 * an untouched default, so the UI can show it in English (renaming removes the key).
 */
import { newId } from '../ids.mjs';

const DEFAULT_CATEGORIES = Object.freeze([
  ['produce', 'Obst & Gemüse'], ['bakery', 'Brot & Backwaren'], ['chilled', 'Kühlregal'], ['meat', 'Fleisch & Fisch'],
  ['frozen', 'Tiefkühl'], ['pantry', 'Vorrat & Konserven'], ['spices', 'Gewürze'], ['sauces', 'Saucen'], ['drinks', 'Getränke'],
  ['drugstore', 'Drogerie'], ['household', 'Haushalt'], ['electronics', 'Elektronik'], ['other', 'Sonstiges']
]);

const DEFAULT_LOCATIONS = Object.freeze([
  ['kitchen', 'Küche'], ['fridge', 'Kühlschrank'], ['freezer', 'Tiefkühler'], ['cupboard', 'Vorratsschrank'], ['sink', 'Unter der Spüle'],
  ['cellar', 'Keller'], ['bathroom', 'Bad']
]);

/**
 * Which defaults a household has been offered: version 2 added kitchen, spices, sauces and
 * electronics (and "under the sink", which older households had not got yet). Older households get those once (at their place in the order); groups the user
 * removed later are not brought back.
 */
const DEFAULTS_VERSION = 2;
const ADDED_IN_2 = ['kitchen', 'sink', 'spices', 'sauces', 'electronics'];

/** Adds the defaults a household has not been offered yet. Returns whether anything changed. */
export function updateDefaults(household) {
  if ((household.defaultsVersion ?? 1) >= DEFAULTS_VERSION) return false;
  for (const [list, defaults] of [['categories', DEFAULT_CATEGORIES], ['locations', DEFAULT_LOCATIONS]]) {
    defaults.forEach(([key, name], index) => {
      if (!ADDED_IN_2.includes(key) || household[list].some((group) => group.key === key || group.name.toLowerCase() === name.toLowerCase())) return;
      // Right before the next default that is still there, else at the end.
      const next = defaults.slice(index + 1).map(([other]) => household[list].findIndex((group) => group.key === other)).find((position) => position >= 0);
      household[list].splice(next ?? household[list].length, 0, { id: newId(), key, name });
    });
  }
  household.defaultsVersion = DEFAULTS_VERSION;
  return true;
}

const groups = (list) => list.map(([key, name]) => ({ id: newId(), key, name }));

export function newHousehold(name = 'Zuhause') {
  return {
    id: newId(),
    name,
    members: [{ id: newId(), name: 'Ich', role: 'owner' }],
    categories: groups(DEFAULT_CATEGORIES),
    locations: groups(DEFAULT_LOCATIONS),
    articles: [],
    shopping: [],
    defaultsVersion: DEFAULTS_VERSION
  };
}
