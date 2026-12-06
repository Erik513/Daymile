/**
 * Changes to the trips. Every change is a command (`{ action, tripId, ... }`) applied to the
 * stored content, the same way the planner and the household work; a later sync sends the
 * same commands to the database.
 *
 * Rules:
 * - A leg added to a journey starts where the one before ended (or at the meeting point), at its
 *   arrival rounded up to five minutes (or after its stopover).
 * - A stopover's end is its start plus its duration; the next leg follows it while its departure
 *   was not set to something else.
 * - "Return from outbound" reverses the legs, swaps start and destination and keeps the stopovers
 *   between the same legs (without times, which differ on the way back).
 * - "Suggestions" adds the usual packing categories and items that are missing, never twice.
 */
import { isTrip, JOURNEYS, TRIP_DATE_FIELDS, TRIP_LISTS, TRIP_TEXT_FIELDS, TRIP_TIME_FIELDS } from '../../data/trips-schema.mjs';
import { invalid, notFound, PlannerError } from '../errors.mjs';
import * as field from '../fields.mjs';
import { newId } from '../ids.mjs';
import { newTrip, PACKING_SUGGESTIONS, ENGLISH_NAMES } from './defaults.mjs';
import { arrivals, nextDeparture, nextStart, roundedUp } from './journey.mjs';

const TEXT_MAX = 200;
const NOTES_MAX = 4000;
const TITLE_MAX = 200;
const QUANTITY_MAX = 12;
const MAX_TRIPS = 50;
const MAX_LEGS = 30;
const MAX_ITEMS = 500;
const MAX_DURATION = 14 * 24 * 60;

const gone = () => notFound('This has already been removed.', 'Das wurde bereits entfernt.');

function tripOf(content, id) {
  const trip = content.trips.find((candidate) => candidate.id === id);
  if (!trip) throw notFound('This trip has already been deleted.', 'Diese Reise wurde bereits gelöscht.');
  return trip;
}

function journeyOf(trip, name) {
  if (!JOURNEYS.includes(name)) throw invalid();
  return trip[name];
}

function legOf(journey, id) {
  const leg = journey.legs.find((candidate) => candidate.id === id);
  if (!leg) throw gone();
  return leg;
}

const text = (value, label, max = TEXT_MAX) => field.text(value ?? '', max, label);
const time = (value, label) => field.time(value ?? '', label);

function duration(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_DURATION) {
    throw new PlannerError('Enter the duration as hours and minutes, e.g. 1:30.', 'Gib die Dauer in Stunden und Minuten ein, z. B. 1:30.');
  }
  return value;
}

/** Copies the allowed fields of `input` onto `target`, each checked by its own rule. */
function assign(target, input, rules) {
  if (!input || typeof input !== 'object') throw invalid();
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(rules, key)) throw invalid();
    target[key] = rules[key](value);
  }
}

const done = (value) => {
  if (typeof value !== 'boolean') throw invalid();
  return value;
};

const LEG_RULES = {
  mode: (value) => text(value, ['The transport', 'Das Verkehrsmittel'], 60),
  from: (value) => text(value, ['The start', 'Der Start']),
  to: (value) => text(value, ['The destination', 'Das Ziel']),
  time: (value) => time(value, ['The departure', 'Die Abfahrt']),
  duration,
  done
};

const MEET_RULES = {
  place: (value) => text(value, ['The meeting point', 'Der Treffpunkt']),
  time: (value) => time(value, ['The time', 'Die Uhrzeit']),
  duration,
  done
};

const STOP_RULES = {
  place: (value) => text(value, ['The place', 'Der Ort']),
  from: (value) => time(value, ['The arrival', 'Die Ankunft']),
  duration,
  done
};

/** The list `name` of a trip; packing entries live in their categories. */
function listOf(trip, name) {
  if (!TRIP_LISTS.includes(name)) throw invalid();
  return name;
}

/** The array an entry is in (a to-do list, the shopping list or one packing category) and the entry. */
function itemOf(trip, list, id) {
  const arrays = list === 'packing' ? trip.packing.map((category) => category.items) : [trip[list]];
  for (const items of arrays) {
    const item = items.find((candidate) => candidate.id === id);
    if (item) return { items, item };
  }
  throw gone();
}

function categoryOf(trip, id) {
  const category = trip.packing.find((candidate) => candidate.id === id);
  if (!category) throw gone();
  return category;
}

const itemTitle = (value) => field.text(value ?? '', TITLE_MAX, ['The entry', 'Der Eintrag'], true);
const quantity = (value) => field.text(value ?? '', QUANTITY_MAX, ['The quantity', 'Die Anzahl']);
const categoryName = (value) => field.text(value ?? '', 60, ['The name', 'Der Name'], true);
const itemCount = (trip) => trip.todos.length + trip.shopping.length + trip.packing.reduce((sum, category) => sum + category.items.length, 0);

/** Moves an element of `array` one place up (-1) or down (1). */
function move(array, element, direction) {
  if (direction !== -1 && direction !== 1) throw invalid();
  const index = array.indexOf(element);
  const target = index + direction;
  if (target < 0 || target >= array.length) return;
  [array[index], array[target]] = [array[target], array[index]];
}

/** A typed name equals a default ("socken" = "Socken" = "Socks"). */
const sameName = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
const isDefault = (entry, prefix, key, german) => entry.key === key || sameName(entry.name ?? entry.title, german) ||
  sameName(entry.name ?? entry.title, ENGLISH_NAMES[prefix + key]);

/**
 * Which times of a journey were taken over from the step before (or are still empty): a leg's departure
 * that equals when the journey can go on, and a stopover's arrival that equals the leg's arrival.
 * Those follow when an earlier time changes; a time typed by hand stays.
 */
function followingTimes(journey) {
  const times = arrivals(journey);
  return new Map(journey.legs.map((leg, index) => [leg.id, {
    time: !leg.time || leg.time === nextDeparture(journey, index - 1),
    stop: Boolean(leg.stop) && (!leg.stop.from || (times[index] !== null && leg.stop.from === roundedUp(times[index])))
  }]));
}

/** Moves the following times along after a change, leg by leg, so a later delay reaches the end of the journey. */
function follow(journey, following, edited = {}) {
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

const tripCommands = {
  setField(trip, { field: name, value }) {
    if (TRIP_TEXT_FIELDS.includes(name)) trip[name] = text(value, ['The field', 'Das Feld'], name === 'notes' ? NOTES_MAX : name === 'lodgingUrl' ? 2000 : TEXT_MAX);
    else if (TRIP_DATE_FIELDS.includes(name)) trip[name] = field.date(value ?? '', ['The date', 'Das Datum']);
    else if (TRIP_TIME_FIELDS.includes(name)) trip[name] = time(value, ['The time', 'Die Uhrzeit']);
    else throw invalid();
  },

  setJourneyDate(trip, command) {
    journeyOf(trip, command.journey).date = field.date(command.date ?? '', ['The date', 'Das Datum']);
  },

  addMeet(trip, command) {
    const journey = journeyOf(trip, command.journey);
    if (!journey.meet) journey.meet = { place: '', time: '', duration: null, done: false };
  },

  updateMeet(trip, command) {
    const journey = journeyOf(trip, command.journey);
    if (!journey.meet) throw gone();
    const following = followingTimes(journey);
    assign(journey.meet, command.fields, MEET_RULES);
    follow(journey, following);
  },

  removeMeet(trip, command) {
    journeyOf(trip, command.journey).meet = null;
  },

  addLeg(trip, command) {
    const journey = journeyOf(trip, command.journey);
    if (journey.legs.length >= MAX_LEGS) throw new PlannerError('A journey can have at most ' + MAX_LEGS + ' legs.', 'Eine Fahrt kann höchstens ' + MAX_LEGS + ' Etappen haben.');
    const index = command.after ? journey.legs.findIndex(({ id }) => id === command.after) : -1;
    if (command.after && index < 0) throw gone();
    journey.legs.splice(index + 1, 0, {
      id: typeof command.id === 'string' && command.id ? command.id : newId(),
      mode: '', from: nextStart(journey, index), to: '', time: nextDeparture(journey, index), duration: null, done: false, stop: null
    });
  },

  updateLeg(trip, command) {
    const journey = journeyOf(trip, command.journey);
    const leg = legOf(journey, command.legId);
    const following = followingTimes(journey);
    assign(leg, command.fields, LEG_RULES);
    follow(journey, following, { time: Object.hasOwn(command.fields, 'time') ? leg.id : undefined });
  },

  removeLeg(trip, command) {
    const journey = journeyOf(trip, command.journey);
    journey.legs.splice(journey.legs.indexOf(legOf(journey, command.legId)), 1);
  },

  moveLeg(trip, command) {
    const journey = journeyOf(trip, command.journey);
    move(journey.legs, legOf(journey, command.legId), command.direction);
  },

  /** A stopover after a leg: at its destination, from its arrival (rounded up to five minutes). */
  addStop(trip, command) {
    const journey = journeyOf(trip, command.journey);
    const leg = legOf(journey, command.legId);
    if (leg.stop) return;
    const arrival = arrivals(journey)[journey.legs.indexOf(leg)];
    leg.stop = { place: leg.to, from: arrival === null ? '' : roundedUp(arrival), duration: null, done: false };
  },

  updateStop(trip, command) {
    const journey = journeyOf(trip, command.journey);
    const leg = legOf(journey, command.legId);
    if (!leg.stop) throw gone();
    const following = followingTimes(journey);
    const next = journey.legs[journey.legs.indexOf(leg) + 1];
    // A departure equal to the stopover's arrival was set before the stay was known: it follows too.
    if (next && next.time === leg.stop.from) following.get(next.id).time = true;
    assign(leg.stop, command.fields, STOP_RULES);
    // The next leg leaves when the stopover ends, unless its departure was set to something else.
    follow(journey, following, { stop: Object.hasOwn(command.fields, 'from') ? leg.id : undefined });
  },

  removeStop(trip, command) {
    legOf(journeyOf(trip, command.journey), command.legId).stop = null;
  },

  /** The way back: the legs of the outbound journey reversed, start and destination swapped, times left open. */
  returnFromOutbound(trip) {
    const legs = trip.outbound.legs;
    trip.return.legs = legs.slice().reverse().map((leg, index) => {
      const stopBefore = legs[legs.length - 2 - index]?.stop;
      return { id: newId(), mode: leg.mode, from: leg.to, to: leg.from, time: '', duration: leg.duration, done: false,
        stop: stopBefore?.place ? { place: stopBefore.place, from: '', duration: null, done: false } : null };
    });
  },

  addItem(trip, command) {
    const list = listOf(trip, command.list);
    if (itemCount(trip) >= MAX_ITEMS) throw new PlannerError('A trip can have at most ' + MAX_ITEMS + ' entries.', 'Eine Reise kann höchstens ' + MAX_ITEMS + ' Einträge haben.');
    const item = { id: typeof command.id === 'string' && command.id ? command.id : newId(), title: itemTitle(command.title), done: false };
    if (list === 'packing') {
      const qty = quantity(command.quantity);
      if (qty) item.quantity = qty;
      categoryOf(trip, command.categoryId).items.push(item);
    } else trip[list].push(item);
  },

  updateItem(trip, command) {
    const list = listOf(trip, command.list);
    const { items, item } = itemOf(trip, list, command.itemId);
    const fields = command.fields;
    if (!fields || typeof fields !== 'object') throw invalid();
    if (Object.hasOwn(fields, 'title')) {
      const title = itemTitle(fields.title);
      if (title !== item.title) delete item.key;
      item.title = title;
    }
    if (list === 'packing' && Object.hasOwn(fields, 'quantity')) {
      const qty = quantity(fields.quantity);
      if (qty) item.quantity = qty;
      else delete item.quantity;
    }
    if (list === 'packing' && Object.hasOwn(fields, 'categoryId')) {
      const category = categoryOf(trip, fields.categoryId);
      if (category.items !== items) {
        items.splice(items.indexOf(item), 1);
        category.items.push(item);
      }
    }
  },

  checkItem(trip, command) {
    itemOf(trip, listOf(trip, command.list), command.itemId).item.done = done(command.done);
  },

  removeItem(trip, command) {
    const { items, item } = itemOf(trip, listOf(trip, command.list), command.itemId);
    items.splice(items.indexOf(item), 1);
  },

  moveItem(trip, command) {
    const { items, item } = itemOf(trip, listOf(trip, command.list), command.itemId);
    move(items, item, command.direction);
  },

  /** Empties a list; the packing list keeps its categories. */
  clearList(trip, command) {
    const list = listOf(trip, command.list);
    if (list === 'packing') for (const category of trip.packing) category.items = [];
    else trip[list] = [];
  },

  addCategory(trip, command) {
    const name = categoryName(command.name);
    if (trip.packing.some((category) => sameName(category.name, name) || (category.key && sameName(ENGLISH_NAMES['category:' + category.key], name)))) {
      throw new PlannerError('This category already exists.', 'Diese Kategorie gibt es schon.');
    }
    trip.packing.push({ id: typeof command.id === 'string' && command.id ? command.id : newId(), name, items: [] });
  },

  renameCategory(trip, command) {
    const category = categoryOf(trip, command.categoryId);
    const name = categoryName(command.name);
    if (name === category.name) return;
    if (trip.packing.some((other) => other !== category && sameName(other.name, name))) {
      throw new PlannerError('This category already exists.', 'Diese Kategorie gibt es schon.');
    }
    category.name = name;
    delete category.key;
  },

  removeCategory(trip, command) {
    trip.packing.splice(trip.packing.indexOf(categoryOf(trip, command.categoryId)), 1);
  },

  moveCategory(trip, command) {
    move(trip.packing, categoryOf(trip, command.categoryId), command.direction);
  },

  /** Adds the usual categories and items that are missing (a category the user renamed still counts by its key). */
  addSuggestions(trip) {
    PACKING_SUGGESTIONS.forEach(([key, name, , items], index) => {
      let category = trip.packing.find((candidate) => isDefault(candidate, 'category:', key, name));
      if (!category) {
        category = { id: newId(), key, name, items: [] };
        // Right before the next default category that is there, else at the end.
        const next = PACKING_SUGGESTIONS.slice(index + 1).map(([other, otherName]) => trip.packing.findIndex((candidate) => isDefault(candidate, 'category:', other, otherName))).find((position) => position >= 0);
        trip.packing.splice(next ?? trip.packing.length, 0, category);
      }
      for (const [itemKey, title] of items) {
        if (trip.packing.some((other) => other.items.some((item) => isDefault(item, 'item:', itemKey, title)))) continue;
        category.items.push({ id: newId(), key: itemKey, title, done: false });
      }
    });
  }
};

const commands = {
  createTrip(content, command, stamp) {
    if (content.trips.length >= MAX_TRIPS) throw new PlannerError('You can keep at most ' + MAX_TRIPS + ' trips.', 'Du kannst höchstens ' + MAX_TRIPS + ' Reisen anlegen.');
    const id = typeof command.id === 'string' && command.id ? command.id : newId();
    if (content.trips.some((trip) => trip.id === id)) throw invalid();
    content.trips.push(newTrip(stamp, { id, destination: text(command.destination, ['The destination', 'Das Reiseziel']) }));
  },

  deleteTrip(content, command) {
    content.trips.splice(content.trips.indexOf(tripOf(content, command.tripId)), 1);
  },

  /** Puts a whole trip back as it was (undo after deleting or clearing), at its old place. */
  restoreTrip(content, command) {
    const trip = structuredClone(command.trip);
    if (!isTrip(trip)) throw invalid();
    const index = content.trips.findIndex(({ id }) => id === trip.id);
    if (index >= 0) content.trips[index] = trip;
    else content.trips.splice(Math.min(Number.isInteger(command.index) ? command.index : content.trips.length, content.trips.length), 0, trip);
  }
};

/** Applies `command` to the stored trips. `context.now` is the time of the change. */
export function applyTripsChange(content, command, { now }) {
  if (!command || typeof command !== 'object') throw invalid();
  const stamp = now.toISOString();
  if (Object.hasOwn(commands, command.action)) {
    commands[command.action](content, command, stamp);
    return;
  }
  if (!Object.hasOwn(tripCommands, command.action)) throw invalid();
  const trip = tripOf(content, command.tripId);
  tripCommands[command.action](trip, command);
  trip.changedAt = stamp;
}
