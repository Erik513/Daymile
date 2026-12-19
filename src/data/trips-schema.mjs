/**
 * Structural validation of the stored trips.
 *
 * The trips are their own document next to the planner workspace and the household
 * (`daymile-trips`), so a later database can keep them per user and share single trips.
 * Every trip, leg, list entry and packing category has its own id. Durations are whole
 * minutes, times "HH:MM", dates "YYYY-MM-DD" (or '' when not set). Business rules live in the model.
 */
import { hasId, isDate, isInstant, isText } from './checks.mjs';

export const TRIP_LISTS = Object.freeze(['todos', 'shopping', 'packing']);
export const JOURNEYS = Object.freeze(['outbound', 'return']);
/** The text fields of a trip (dates and times are checked as such, see below). */
export const TRIP_TEXT_FIELDS = Object.freeze(['destination', 'lodging', 'lodgingUrl', 'address', 'notes']);
export const TRIP_DATE_FIELDS = Object.freeze(['checkin', 'checkout']);
export const TRIP_TIME_FIELDS = Object.freeze(['checkinTime', 'checkoutTime']);

const isTime = (value) => value === '' || (isText(value) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
const isDay = (value) => value === '' || isDate(value);
const isDuration = (value) => value === null || (Number.isSafeInteger(value) && value >= 0);
const listOf = (check) => (value) => Array.isArray(value) && value.every(check);
const optionalText = (value) => value === undefined || isText(value);

const isStop = (stop) => stop === null || (Boolean(stop) && typeof stop === 'object' && isText(stop.place) && isTime(stop.from) &&
  isDuration(stop.duration) && typeof stop.done === 'boolean');

const isMeet = (meet) => meet === null || (Boolean(meet) && typeof meet === 'object' && isText(meet.place) && isTime(meet.time) &&
  isDuration(meet.duration) && typeof meet.done === 'boolean');

const isLeg = (leg) => hasId(leg) && isText(leg.mode) && isText(leg.from) && isText(leg.to) && isTime(leg.time) &&
  isDuration(leg.duration) && typeof leg.done === 'boolean' && optionalText(leg.note) && isStop(leg.stop);

const isJourney = (journey) => Boolean(journey) && typeof journey === 'object' && isDay(journey.date) && isMeet(journey.meet) && listOf(isLeg)(journey.legs);

/** A to-do, shopping or packing entry; `key` marks an untouched suggestion (shown in the app's language). */
const isItem = (item) => hasId(item) && isText(item.title) && typeof item.done === 'boolean' && optionalText(item.key) && optionalText(item.quantity);

const isCategory = (category) => hasId(category) && isText(category.name) && optionalText(category.key) && listOf(isItem)(category.items);

export function isTrip(trip) {
  return hasId(trip) && TRIP_TEXT_FIELDS.every((field) => isText(trip[field])) &&
    TRIP_DATE_FIELDS.every((field) => isDay(trip[field])) && TRIP_TIME_FIELDS.every((field) => isTime(trip[field])) &&
    isJourney(trip.outbound) && isJourney(trip.return) &&
    listOf(isItem)(trip.todos) && listOf(isItem)(trip.shopping) && listOf(isCategory)(trip.packing) && isInstant(trip.changedAt);
}

export function isTripsContent(content) {
  return Boolean(content) && typeof content === 'object' && hasId(content) && listOf(isTrip)(content.trips) &&
    new Set(content.trips.map(({ id }) => id)).size === content.trips.length &&
    Number.isInteger(content.version) && content.version > 0;
}
