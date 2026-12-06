/**
 * The trips as the UI shows them: the stored content plus what is derived from it
 * (first and last day, how much of the to-do, shopping and packing lists is ticked).
 */
import { isDate } from '../../data/checks.mjs';
import { isTripsContent } from '../../data/trips-schema.mjs';

/** Ticked and all entries of the to-do, shopping and packing lists of a trip. */
export function tripProgress(trip) {
  const items = [...trip.todos, ...trip.shopping, ...trip.packing.flatMap((category) => category.items)];
  return { done: items.filter((item) => item.done).length, total: items.length };
}

/** First and last day of a trip from its journeys and its stay ('' when none is set). */
export function tripDates(trip) {
  const dates = [trip.outbound.date, trip.checkin, trip.return.date, trip.checkout].filter(isDate).sort();
  return { start: dates[0] ?? '', end: dates.at(-1) ?? '' };
}

export function buildTripsSnapshot({ revision, content }) {
  return {
    revision,
    id: content.id,
    version: content.version,
    trips: content.trips.map((trip) => ({ ...trip, progress: tripProgress(trip), ...tripDates(trip) }))
  };
}

/** The stored form of the trips of a backup (a snapshot as above). Throws if it is not one. */
export function tripsContentFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new Error('These are not Daymile trips.');
  const content = { id: snapshot.id, version: snapshot.version, trips: (snapshot.trips ?? []).map(({ progress, start, end, ...trip }) => trip) };
  if (!isTripsContent(content)) throw new Error('These are not Daymile trips.');
  return content;
}
