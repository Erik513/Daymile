/** The rules for changing a trip: limits, finding a part of it, the fields of a leg, meeting point or stop, and how later times follow an edited one. */
import * as field from '../shared/fields.mjs';
import { JOURNEYS, TRIP_LISTS } from '../../data/trips-schema.mjs';
import { invalid, notFound, PlannerError } from '../shared/errors.mjs';
import { ENGLISH_NAMES } from './defaults.mjs';
import { arrivals, nextDeparture, roundedUp } from './journey.mjs';

export const TEXT_MAX = 200;
export const NOTES_MAX = 4000;
const TITLE_MAX = 200;
const QUANTITY_MAX = 12;
export const MAX_TRIPS = 50;
export const MAX_LEGS = 30;
export const MAX_ITEMS = 500;
const MAX_DURATION = 14 * 24 * 60;

export const gone = () => notFound('This has already been removed.', 'Das wurde bereits entfernt.');

export function tripOf(content, id) {
  const trip = content.trips.find((candidate) => candidate.id === id);
  if (!trip) throw notFound('This trip has already been deleted.', 'Diese Reise wurde bereits gelöscht.');
  return trip;
}

export function journeyOf(trip, name) {
  if (!JOURNEYS.includes(name)) throw invalid();
  return trip[name];
}

export function legOf(journey, id) {
  const leg = journey.legs.find((candidate) => candidate.id === id);
  if (!leg) throw gone();
  return leg;
}

export const text = (value, label, max = TEXT_MAX) => field.text(value ?? '', max, label);
export const time = (value, label) => field.time(value ?? '', label);

function duration(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_DURATION) {
    throw new PlannerError('Enter the duration as hours and minutes, e.g. 1:30.', 'Gib die Dauer in Stunden und Minuten ein, z. B. 1:30.');
  }
  return value;
}

/** Copies the allowed fields of `input` onto `target`, each checked by its own rule. */
export function assign(target, input, rules) {
  if (!input || typeof input !== 'object') throw invalid();
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(rules, key)) throw invalid();
    target[key] = rules[key](value);
  }
}

export const done = (value) => {
  if (typeof value !== 'boolean') throw invalid();
  return value;
};

export const LEG_RULES = {
  mode: (value) => text(value, ['The transport', 'Das Verkehrsmittel'], 60),
  from: (value) => text(value, ['The start', 'Der Start']),
  to: (value) => text(value, ['The destination', 'Das Ziel']),
  note: (value) => text(value, ['The note', 'Die Notiz']),
  time: (value) => time(value, ['The departure', 'Die Abfahrt']),
  duration,
  done
};

export const MEET_RULES = {
  place: (value) => text(value, ['The meeting point', 'Der Treffpunkt']),
  time: (value) => time(value, ['The time', 'Die Uhrzeit']),
  duration,
  done
};

export const STOP_RULES = {
  place: (value) => text(value, ['The place', 'Der Ort']),
  from: (value) => time(value, ['The arrival', 'Die Ankunft']),
  duration,
  done
};

/** The list `name` of a trip; packing entries live in their categories. */
export function listOf(trip, name) {
  if (!TRIP_LISTS.includes(name)) throw invalid();
  return name;
}

/** The array an entry is in (a to-do list, the shopping list or one packing category) and the entry. */
export function itemOf(trip, list, id) {
  const arrays = list === 'packing' ? trip.packing.map((category) => category.items) : [trip[list]];
  for (const items of arrays) {
    const item = items.find((candidate) => candidate.id === id);
    if (item) return { items, item };
  }
  throw gone();
}

export function categoryOf(trip, id) {
  const category = trip.packing.find((candidate) => candidate.id === id);
  if (!category) throw gone();
  return category;
}

export const itemTitle = (value) => field.text(value ?? '', TITLE_MAX, ['The entry', 'Der Eintrag'], true);
export const quantity = (value) => field.text(value ?? '', QUANTITY_MAX, ['The quantity', 'Die Anzahl']);
export const categoryName = (value) => field.text(value ?? '', 60, ['The name', 'Der Name'], true);
export const itemCount = (trip) => trip.todos.length + trip.shopping.length + trip.packing.reduce((sum, category) => sum + category.items.length, 0);

/** Moves an element of `array` one place up (-1) or down (1). */
export function move(array, element, direction) {
  if (direction !== -1 && direction !== 1) throw invalid();
  const index = array.indexOf(element);
  const target = index + direction;
  if (target < 0 || target >= array.length) return;
  [array[index], array[target]] = [array[target], array[index]];
}

/** A typed name equals a default ("socken" = "Socken" = "Socks"). */
export const sameName = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
export const isDefault = (entry, prefix, key, german) => entry.key === key || sameName(entry.name ?? entry.title, german) ||
  sameName(entry.name ?? entry.title, ENGLISH_NAMES[prefix + key]);

/**
 * Which times of a journey were taken over from the step before (or are still empty): a leg's departure
 * that equals when the journey can go on, and a stopover's arrival that equals the leg's arrival.
 * Those follow when an earlier time changes; a time typed by hand stays.
 */
export function followingTimes(journey) {
  const times = arrivals(journey);
  return new Map(journey.legs.map((leg, index) => [leg.id, {
    time: !leg.time || leg.time === nextDeparture(journey, index - 1),
    stop: Boolean(leg.stop) && (!leg.stop.from || (times[index] !== null && leg.stop.from === roundedUp(times[index])))
  }]));
}

/** Moves the following times along after a change, leg by leg, so a later delay reaches the end of the journey. */
export function follow(journey, following, edited = {}) {
  journey.legs.forEach((leg, index) => {
    const auto = following.get(leg.id);
    if (!auto) return;
    if (auto.time && edited.time !== leg.id) {
      const time = nextDeparture(journey, index - 1);
      if (time) leg.time = time;
    }
    if (auto.stop && leg.stop && edited.stop !== leg.id) {
      const arrival = arrivals(journey)[index];
      if (arrival !== null) leg.stop.from = roundedUp(arrival);
    }
  });
}
