/**
 * New trips and what they start with: the packing categories and the typical things to pack
 * ("+ Suggestions"). Names are stored in German; `key` marks an untouched default, so the UI
 * can show it in English (renaming removes the key), the same way the household does.
 */
import { newId } from '../shared/ids.mjs';

export const TRIPS_VERSION = 1;

/** Packing categories with their suggested items: [key, German, English, [[key, German, English], …]]. */
export const PACKING_SUGGESTIONS = Object.freeze([
  ['clothing', 'Kleidung', 'Clothing', [
    ['underwear', 'Unterhosen', 'Underwear'], ['socks', 'Socken', 'Socks'], ['shirts', 'T-Shirts / Oberteile', 'T-shirts / tops'],
    ['sweater', 'Pullover / Hoodie', 'Sweater / hoodie'], ['trousers', 'Hosen', 'Trousers'], ['sleepwear', 'Schlafsachen', 'Sleepwear'],
    ['jacket', 'Jacke (wetterfest)', 'Jacket (weatherproof)'], ['shoes', 'Bequeme Schuhe', 'Comfortable shoes']]],
  ['toiletries', 'Hygiene & Bad', 'Toiletries', [
    ['toothbrush', 'Zahnbürste & Zahnpasta', 'Toothbrush & toothpaste'], ['shower', 'Duschgel / Shampoo', 'Shower gel / shampoo'],
    ['deodorant', 'Deo', 'Deodorant'], ['hairbrush', 'Haarbürste / Kamm', 'Hairbrush / comb'], ['razor', 'Rasierer', 'Razor'], ['towel', 'Handtuch', 'Towel']]],
  ['health', 'Gesundheit', 'Health', [
    ['medication', 'Eigene Medikamente', 'Own medication'], ['painkillers', 'Schmerztabletten', 'Painkillers'], ['plasters', 'Pflaster', 'Plasters']]],
  ['tech', 'Technik', 'Tech', [
    ['phone', 'Handy + Ladekabel', 'Phone + charging cable'], ['powerbank', 'Powerbank', 'Power bank'], ['headphones', 'Kopfhörer', 'Headphones']]],
  ['documents', 'Dokumente & Geld', 'Documents & money', [
    ['id', 'Personalausweis', 'ID card / passport'], ['money', 'Bankkarte & etwas Bargeld', 'Bank card & some cash'],
    ['insurance', 'Krankenkassenkarte', 'Health insurance card'], ['booking', 'Buchungsbestätigung', 'Booking confirmation'],
    ['licence', 'Führerschein', "Driver's licence"]]],
  ['food', 'Lebensmittel', 'Food', [
    ['snacks', 'Snacks für die Fahrt', 'Snacks for the trip'], ['drinks', 'Wasserflasche / Getränke', 'Water bottle / drinks'], ['fruit', 'Obst', 'Fruit'],
    ['lunchbox', 'Brotdose / Proviant', 'Lunch box / packed meal'], ['coffee', 'Kaffee / Tee', 'Coffee / tea'], ['breakfast', 'Frühstücksvorrat', 'Breakfast supplies']]],
  ['handLuggage', 'Handgepäck', 'Hand luggage', [
    ['liquids', 'Flüssigkeiten im Klarsichtbeutel (max. 100 ml)', 'Liquids in a clear bag (max. 100 ml)'], ['pillow', 'Nackenkissen', 'Neck pillow'],
    ['sleepmask', 'Schlafmaske & Ohrstöpsel', 'Sleep mask & earplugs'], ['spareClothes', 'Wechselkleidung', 'Spare clothes'],
    ['bottle', 'Leere Trinkflasche', 'Empty water bottle'], ['book', 'Buch / E-Reader', 'Book / e-reader']]],
  ['misc', 'Sonstiges', 'Misc', [
    ['daypack', 'Tagesrucksack', 'Daypack'], ['laundryBag', 'Beutel für Schmutzwäsche', 'Bag for dirty laundry'], ['umbrella', 'Regenschirm', 'Umbrella']]]
]);

/** Ways to travel, offered for the transport of a leg: [German, English]. */
export const TRAVEL_MODES = Object.freeze([['Auto', 'Car'], ['Bahn', 'Train'], ['Bus', 'Bus'], ['Flugzeug', 'Plane'], ['Fähre', 'Ferry'],
  ['Taxi', 'Taxi'], ['Mitfahrgelegenheit', 'Carpool'], ['Fahrrad', 'Bike'], ['Zu Fuß', 'On foot']]);

/** The English name of a default category or suggested item, by its key. */
export const ENGLISH_NAMES = Object.freeze(Object.fromEntries(PACKING_SUGGESTIONS.flatMap(([key, , english, items]) =>
  [['category:' + key, english], ...items.map(([itemKey, , itemEnglish]) => ['item:' + itemKey, itemEnglish])])));

export const newJourney = () => ({ date: '', meet: null, legs: [] });

/** An empty trip with the packing categories, still without anything to pack. */
export function newTrip(stamp, { id = newId(), destination = '' } = {}) {
  return {
    id, destination, lodging: '', lodgingUrl: '', address: '', checkin: '', checkinTime: '', checkout: '', checkoutTime: '', notes: '',
    outbound: newJourney(), return: newJourney(),
    todos: [], shopping: [],
    packing: PACKING_SUGGESTIONS.map(([key, name]) => ({ id: newId(), key, name, items: [] })),
    changedAt: stamp
  };
}

export const newTrips = () => ({ id: newId(), trips: [], version: TRIPS_VERSION });
