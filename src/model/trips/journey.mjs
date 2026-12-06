/**
 * Times on the way: durations, arrival of each leg, when a meeting point or a stopover
 * is left, and the summary of a journey ("10:40 – about 14:28, 3 h 48 min").
 * Times are "HH:MM"; calculations use minutes since midnight and may pass midnight
 * (the UI shows "+1 day").
 */

const pad = (number) => String(number).padStart(2, '0');

/**
 * Reads a duration as typed: "4:05" = 4 h 5 min, "1,5" or "1.5" = 1.5 h, "90m" = 90 min,
 * "2h 15m", "2 Std". Returns whole minutes, or null for empty or unreadable input.
 */
export function parseDuration(text) {
  const value = String(text ?? '').trim().toLowerCase();
  if (!value) return null;
  let match;
  if ((match = value.match(/^(\d+):(\d{1,2})$/))) return Number(match[1]) * 60 + Math.min(59, Number(match[2]));
  if (/^\d+([.,]\d+)?$/.test(value)) return Math.round(parseFloat(value.replace(',', '.')) * 60);
  match = value.match(/^(?:(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|hours?|std\.?|stunden?))?\s*(?:(\d+)\s*(?:m|mins?|minutes?|minuten?))?$/);
  if (match && (match[1] || match[2])) return Math.round(parseFloat((match[1] || '0').replace(',', '.')) * 60) + (Number(match[2]) || 0);
  return null;
}

/** 225 → "3:45" (the form a duration is shown in a field). */
export const formatDuration = (minutes) => minutes == null ? '' : Math.floor(minutes / 60) + ':' + pad(minutes % 60);

export const toMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Minutes (possibly past midnight) as "HH:MM" of their day and how many days later that is. */
export const clockOf = (minutes) => ({ time: pad(Math.floor((minutes % 1440) / 60)) + ':' + pad(minutes % 60), days: Math.floor(minutes / 1440) });

/** "HH:MM" plus minutes, on the clock (wrapping at midnight). */
export const addMinutes = (time, minutes) => clockOf((((toMinutes(time) + minutes) % 1440) + 1440) % 1440).time;

/** A time rounded up to the next five minutes, as a next departure is usually planned. */
export const roundedUp = (minutes) => clockOf(Math.ceil(minutes / 5) * 5 % 1440).time;

/** When the meeting point is left: its time plus how long you wait there. */
export const meetEnd = (meet) => !meet?.time ? '' : meet.duration ? addMinutes(meet.time, meet.duration) : meet.time;

/** When the journey goes on after a stopover: arrival there plus the stay. */
export const stopUntil = (stop) => stop?.from && stop.duration ? addMinutes(stop.from, stop.duration) : '';

/** Arrival of each leg in minutes from the midnight of its departure day (null where it cannot be calculated). */
export function arrivals(journey) {
  return journey.legs.map((leg) => leg.time && leg.duration ? toMinutes(leg.time) + leg.duration : null);
}

/**
 * The time a leg added after `index` starts at: after the stopover of the leg before, at that leg's
 * arrival (rounded up to five minutes), or when the meeting point is left (first leg).
 */
export function nextDeparture(journey, index) {
  if (index < 0) return meetEnd(journey.meet);
  const before = journey.legs[index];
  if (!before) return '';
  const until = stopUntil(before.stop);
  if (until) return until;
  const arrival = arrivals(journey)[index];
  return arrival === null ? '' : roundedUp(arrival);
}

/** Where a leg added after `index` starts: the stopover, the end of the leg before, or the meeting point. */
export function nextStart(journey, index) {
  if (index < 0) return journey.meet?.place ?? '';
  const before = journey.legs[index];
  return before ? before.stop?.place || before.to : '';
}

/**
 * Summary of a journey: the first departure and the last arrival with the time in between
 * (stopovers included), or, without times, the travel time of all legs added up.
 * `{ start, arrival: { time, days }, elapsed, travel }`; fields are missing when unknown.
 */
export function journeySummary(journey) {
  const { legs } = journey;
  const summary = {};
  const travel = legs.reduce((sum, leg) => sum + (leg.duration ?? 0), 0);
  if (travel) summary.travel = travel;
  if (!legs.length) return summary;
  const last = arrivals(journey).at(-1);
  if (last === null) return summary;
  summary.arrival = clockOf(last);
  if (legs[0].time) {
    let elapsed = last - toMinutes(legs[0].time);
    // A leg that starts before the one before it ended runs on the next day.
    let day = 0;
    for (let index = 1; index < legs.length; index++) {
      if (legs[index].time && legs[index - 1].time && toMinutes(legs[index].time) < toMinutes(legs[index - 1].time)) day++;
    }
    elapsed += day * 1440;
    while (elapsed < 0) elapsed += 1440;
    summary.start = legs[0].time;
    summary.elapsed = elapsed;
    summary.arrival = clockOf(toMinutes(legs[0].time) + elapsed);
  }
  return summary;
}
