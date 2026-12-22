/**
 * Takes over the trip of the former stand-alone trip planner (stored in this browser under
 * `trip-planner-v1`, older versions `packliste-v2`), once, when the trips are first opened.
 * Anything that cannot be read is left out instead of stopping the takeover.
 */
import { isDate } from '../../data/checks.mjs';
import { newId } from '../shared/ids.mjs';
import { newTrip, PACKING_SUGGESTIONS } from './defaults.mjs';
import { parseDuration, toMinutes } from './journey.mjs';

/** German field names of the oldest versions → the names used later. */
const OLD_NAMES = { ziel: 'destination', unterkunft: 'lodging', adresse: 'address', cin: 'checkin', cinz: 'checkinTime', cout: 'checkout',
  coutz: 'checkoutTime', notiz: 'notes', ab: 'outDate', rueck: 'retDate', hinMeet: 'outMeet', rueckMeet: 'retMeet', legs: 'outLegs', rlegs: 'retLegs' };

const object = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const array = (value) => Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object') : [];
const string = (value, max = 200) => typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, max) : '';
const time = (value) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(string(value)) ? string(value) : '';
const day = (value) => isDate(string(value)) ? string(value) : '';

/** A duration as the old planner kept it: text like "1:30", or a number in hours (or minutes with `unit: 'min'`). */
function minutes(value, unit) {
  const text = string(value);
  if (unit === 'min' && /^\d+([.,]\d+)?$/.test(text)) return Math.round(parseFloat(text.replace(',', '.')));
  const parsed = parseDuration(text);
  return parsed === null || parsed > 14 * 24 * 60 ? null : parsed;
}

function stopOf(stop) {
  if (!stop || typeof stop !== 'object') return null;
  let duration = minutes(stop.dur);
  // Older stopovers kept "from" and "until" instead of a duration.
  if (duration === null && time(stop.from) && time(stop.until)) duration = (toMinutes(time(stop.until)) - toMinutes(time(stop.from)) + 1440) % 1440;
  return { place: string(stop.place), from: time(stop.from), duration, done: Boolean(stop.d) };
}

function journeyOf(date, meet, legs) {
  const oldMeet = meet && typeof meet === 'object' ? meet : null;
  return {
    date: day(date),
    meet: oldMeet ? { place: string(oldMeet.place ?? oldMeet.ort), time: time(oldMeet.time), duration: minutes(oldMeet.dur), done: Boolean(oldMeet.d) } : null,
    legs: array(legs).slice(0, 30).map((leg) => ({
      id: newId(), mode: string(leg.mode, 60), from: string(leg.from), to: string(leg.to), time: time(leg.time),
      duration: minutes(leg.dur, leg.unit), done: Boolean(leg.d), stop: stopOf(leg.stop)
    }))
  };
}

const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** The key of a default category or item that a name stands for, in either language. */
function keyOf(prefix, name) {
  for (const [key, german, english, items] of PACKING_SUGGESTIONS) {
    if (prefix === 'category:' && (sameName(german, name) || sameName(english, name))) return { key, german };
    if (prefix === 'item:') {
      const match = items.find(([, itemGerman, itemEnglish]) => sameName(itemGerman, name) || sameName(itemEnglish, name));
      if (match) return { key: match[0], german: match[1] };
    }
  }
  return null;
}

const itemOf = (entry, packing = false) => {
  const title = string(entry.t, 200);
  const known = packing ? keyOf('item:', title) : null;
  const item = { id: newId(), title: known ? known.german : title, done: Boolean(entry.d) };
  if (known) item.key = known.key;
  const quantity = packing ? string(entry.q, 12) : '';
  if (quantity) item.quantity = quantity;
  return item;
};

/** The old planner's state as a trip, or null when it holds nothing worth keeping. */
export function tripFromLegacy(state, stamp) {
  if (!state || typeof state !== 'object') return null;
  const info = { ...object(state.info) };
  for (const [old, name] of Object.entries(OLD_NAMES)) if (old in info && !(name in info)) info[name] = info[old];
  if (!info.outMeet && (info.tort || info.tzeit)) info.outMeet = { place: info.tort, time: info.tzeit };
  const trip = newTrip(stamp);
  for (const name of ['destination', 'lodging', 'address']) trip[name] = string(info[name]);
  trip.lodgingUrl = string(info.lodgingUrl, 2000);
  trip.notes = string(info.notes, 4000);
  trip.checkin = day(info.checkin);
  trip.checkout = day(info.checkout);
  trip.checkinTime = time(info.checkinTime);
  trip.checkoutTime = time(info.checkoutTime);
  trip.outbound = journeyOf(info.outDate, info.outMeet, info.outLegs);
  trip.return = journeyOf(info.retDate, info.retMeet, info.retLegs);
  trip.todos = array(state.todos).map((entry) => itemOf(entry)).filter((item) => item.title);
  trip.shopping = array(state.shop).map((entry) => itemOf(entry)).filter((item) => item.title);
  const categories = array(state.cats);
  if (categories.length) {
    trip.packing = categories.map((category) => {
      const name = string(category.name, 60);
      const known = keyOf('category:', name);
      return { id: newId(), ...(known ? { key: known.key } : {}), name: known ? known.german : name,
        items: array(category.items).map((entry) => itemOf(entry, true)).filter((item) => item.title) };
    }).filter((category) => category.name || category.items.length).map((category) => ({ ...category, name: category.name || 'Sonstiges' }));
  }
  const hasContent = ['destination', 'lodging', 'lodgingUrl', 'address', 'notes', 'checkin', 'checkout'].some((name) => trip[name]) ||
    [trip.outbound, trip.return].some((journey) => journey.date || journey.meet || journey.legs.length) ||
    trip.todos.length || trip.shopping.length || trip.packing.some((category) => category.items.length);
  return hasContent ? trip : null;
}
