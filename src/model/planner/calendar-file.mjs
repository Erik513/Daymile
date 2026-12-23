/**
 * Events as a calendar file (iCalendar, .ics) and back, so appointments can move between Daymile and a phone or
 * computer calendar. Times are written as local ("floating") times; read times with a zone are turned into the
 * planner's zone. A repetition Daymile does not know (e.g. every second day) is read as its first date only.
 */
import { addDays, isoWeekday, plannerCalendar } from '../shared/calendar.mjs';
import { eventOccurrences, isLastWeekday } from './events.mjs';

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FREQUENCIES = { weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };

/* ----- Writing ----- */

const escape = (text) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const day = (date) => date.replaceAll('-', '');
const moment = (date, time) => day(date) + 'T' + time.replace(':', '') + '00';
const value = (name, date, time) => time ? name + ':' + moment(date, time) : name + ';VALUE=DATE:' + day(date);

/** Lines longer than 75 bytes continue on the next line after a space. */
function fold(line) {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) { out += '\r\n '; size = 1; }
    out += char;
    size += bytes;
  }
  return out;
}

/** The last day of the month that is meant by a date in the 29th–31st: Daymile takes the last day of short months. */
const lateDays = (date) => {
  const wanted = Number(date.slice(8));
  return wanted > 28 ? ';BYMONTHDAY=' + Array.from({ length: wanted - 27 }, (_, index) => 28 + index).join(',') + ';BYSETPOS=-1' : '';
};

function rule(event) {
  let text = 'RRULE:FREQ=' + FREQUENCIES[event.recurrence];
  if ((event.every ?? 1) > 1) text += ';INTERVAL=' + event.every;
  if (event.recurrence === 'weekly' && event.weekdays) text += ';BYDAY=' + event.weekdays.map((weekday) => WEEKDAYS[weekday - 1]).join(',') + ';WKST=MO';
  if (event.recurrence === 'monthly' && event.monthlyBy) {
    const nth = event.monthlyBy === 'lastWeekday' ? -1 : Math.ceil(Number(event.date.slice(8)) / 7);
    text += ';BYDAY=' + nth + WEEKDAYS[isoWeekday(event.date) - 1];
  } else if (event.recurrence === 'monthly') text += lateDays(event.date);
  else if (event.recurrence === 'yearly' && event.date.slice(5) === '02-29') text += ';BYMONTH=2' + lateDays(event.date);
  if (event.until) text += ';UNTIL=' + (event.startTime ? moment(event.until, '23:59') : day(event.until));
  return text;
}

function vevent(event, stamp, { date = event.date, recurrenceId } = {}) {
  const length = event.endDate ? Math.round((Date.parse(event.endDate) - Date.parse(event.date)) / 86_400_000) : 0;
  const lines = ['BEGIN:VEVENT', 'UID:' + event.id + '@daymile', 'DTSTAMP:' + stamp, value('DTSTART', date, event.startTime)];
  // The end of an all-day event is the day after its last day.
  if (!event.startTime) lines.push(value('DTEND', addDays(date, length + 1)));
  else if (event.endTime) lines.push(value('DTEND', addDays(date, length), event.endTime));
  lines.push('SUMMARY:' + escape(event.title));
  if (event.location) lines.push('LOCATION:' + escape(event.location));
  if (event.notes) lines.push('DESCRIPTION:' + escape(event.notes));
  if (recurrenceId) lines.push(value('RECURRENCE-ID', recurrenceId, event.startTime));
  else if (event.recurrence) {
    lines.push(rule(event));
    for (const skip of event.skips ?? []) lines.push(value('EXDATE', skip, event.startTime));
  }
  return [...lines, 'END:VEVENT'];
}

/** A calendar file with these events. */
export function toCalendarFile(events, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daymile//Daymile//EN', 'CALSCALE:GREGORIAN',
    ...events.flatMap((event) => [...vevent(event, stamp),
      ...(event.moves ?? []).flatMap((move) => vevent(event, stamp, { date: move.to, recurrenceId: move.from }))]),
    'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/* ----- Reading ----- */

const unescape = (text) => text.replace(/\\([\\;,nN])/g, (_, char) => char.toLowerCase() === 'n' ? '\n' : char);

/** The VEVENT blocks of a file as lists of `{ name, params, value }`; alarms and other inner blocks are left out. */
function blocks(text) {
  const found = [];
  let block = null;
  let inner = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const match = /^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(line);
    if (!match) continue;
    const name = match[1].toUpperCase();
    const content = match[3];
    if (name === 'BEGIN' && content.toUpperCase() === 'VEVENT' && !block) block = [];
    else if (name === 'BEGIN' && block) inner++;
    else if (name === 'END' && block && inner) inner--;
    else if (name === 'END' && block) { found.push(block); block = null; }
    else if (block && !inner) {
      const params = Object.fromEntries([...match[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:]*)/g)].map(([, key, param]) => [key.toUpperCase(), param.replaceAll('"', '')]));
      block.push({ name, params, value: content });
    }
  }
  return found;
}

/** `{ date, time }` in the planner's zone; `time` is '' for a whole day. */
function readMoment(property, timeZone) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/.exec(property?.value.trim() ?? '');
  if (!match) return null;
  const [, year, month, dayOfMonth, hour, minute, utc] = match;
  const date = year + '-' + month + '-' + dayOfMonth;
  if (Number.isNaN(Date.parse(date))) return null;
  if (hour === undefined) return { date, time: '' };
  const time = hour + ':' + minute;
  const zone = utc ? 'UTC' : property.params.TZID;
  if (!zone || zone === timeZone) return { date, time };
  try {
    const instant = plannerCalendar({ timeZone: zone, dayStart: '00:00' }).inPlannerDay(date, time);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(instant).map((part) => [part.type, part.value]));
    return { date: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour + ':' + parts.minute };
  } catch {
    // A zone name this device does not know: keep the time as written.
    return { date, time };
  }
}

/** The repetition as event fields, `{}` for a single date, or null when Daymile does not have this kind. */
function readRule(text, start) {
  const parts = Object.fromEntries(text.split(';').map((part) => part.split('=')).map(([key, part]) => [key.toUpperCase(), part ?? '']));
  const every = Number(parts.INTERVAL || 1);
  const days = parts.BYDAY ? parts.BYDAY.split(',') : [];
  const weekday = isoWeekday(start.date);
  if (parts.FREQ === 'DAILY' && every === 1 && !days.length) return { recurrence: 'weekly', weekdays: [1, 2, 3, 4, 5, 6, 7] };
  if (parts.FREQ === 'WEEKLY' && every <= 52) {
    const weekdays = days.map((each) => WEEKDAYS.indexOf(each) + 1).filter(Boolean);
    return { recurrence: 'weekly', every, ...(weekdays.length > 1 ? { weekdays } : {}) };
  }
  if (parts.FREQ === 'MONTHLY' && every <= 12) {
    if (!days.length) return { recurrence: 'monthly', every };
    const [, nth, code] = /^([+-]?\d)?([A-Z]{2})$/.exec(days[0]) ?? [];
    const position = Number(nth ?? parts.BYSETPOS ?? 0);
    if (days.length > 1 || WEEKDAYS.indexOf(code) + 1 !== weekday) return null;
    if (position === -1 && isLastWeekday(start.date)) return { recurrence: 'monthly', every, monthlyBy: 'lastWeekday' };
    return position === Math.ceil(Number(start.date.slice(8)) / 7) ? { recurrence: 'monthly', every, monthlyBy: 'weekday' } : null;
  }
  if (parts.FREQ === 'YEARLY' && every <= 12 && !days.length) return { recurrence: 'yearly', every };
  return null;
}

/** The last date of a repetition given by UNTIL or COUNT, '' for none. */
function readEnd(text, fields, timeZone) {
  const until = /(?:^|;)UNTIL=([0-9TZ]+)/i.exec(text)?.[1];
  if (until) return readMoment({ value: until, params: {} }, timeZone)?.date ?? '';
  const count = Number(/(?:^|;)COUNT=(\d+)/i.exec(text)?.[1] ?? 0);
  if (!count) return '';
  const dates = eventOccurrences(fields, fields.date, '9999-12-31').slice(0, count);
  return dates.at(-1)?.start ?? '';
}

function readEvent(block, timeZone) {
  const get = (name) => block.find((property) => property.name === name);
  const start = readMoment(get('DTSTART'), timeZone);
  if (!start) return null;
  const end = readMoment(get('DTEND'), timeZone);
  const clean = (name, length) => unescape(get(name)?.value ?? '').trim().slice(0, length);
  const fields = { title: clean('SUMMARY', 110).replace(/\s*\n\s*/g, ' ') || '(–)', notes: clean('DESCRIPTION', 1000),
    location: clean('LOCATION', 110).replace(/\s*\n\s*/g, ' '), date: start.date, allDay: !start.time };
  let endDate = end?.date ?? '';
  if (!start.time && endDate) endDate = addDays(endDate, -1);
  if (!end && !start.time) {
    const length = Number(/^P(\d+)D$/.exec(get('DURATION')?.value ?? '')?.[1] ?? 1);
    endDate = addDays(start.date, length - 1);
  }
  if (endDate > start.date) fields.endDate = endDate;
  if (start.time) {
    fields.startTime = start.time;
    if (end?.time && (fields.endDate || end.time > start.time)) fields.endTime = end.time;
  }
  return { fields, start };
}

/**
 * The events of a calendar file as input for the command `importEvents`. `simplified` counts the repetitions that
 * could only be read as one date.
 */
export function readCalendarFile(text, timeZone) {
  if (!/BEGIN:VCALENDAR/i.test(text)) return { events: [], simplified: 0 };
  const all = blocks(text);
  const events = [];
  const series = new Map();
  let simplified = 0;
  const uidOf = (block) => block.find((property) => property.name === 'UID')?.value ?? '';
  const cancelled = (block) => block.some((property) => property.name === 'STATUS' && property.value.toUpperCase() === 'CANCELLED');
  const changed = (block) => block.some((property) => property.name === 'RECURRENCE-ID');
  for (const block of all.filter((each) => !changed(each) && !cancelled(each))) {
    const read = readEvent(block, timeZone);
    if (!read) continue;
    const { fields, start } = read;
    const text = block.find((property) => property.name === 'RRULE')?.value;
    if (text) {
      const repeat = readRule(text, start);
      if (repeat && !(repeat.recurrence === 'weekly' && fields.endDate && Date.parse(fields.endDate) - Date.parse(fields.date) >= 7 * 86_400_000)) {
        Object.assign(fields, repeat);
        const until = readEnd(text, fields, timeZone);
        if (until && until >= fields.date) fields.until = until;
        fields.skips = block.filter((property) => property.name === 'EXDATE')
          .flatMap((property) => property.value.split(',').map((each) => readMoment({ ...property, value: each }, timeZone)?.date)).filter(Boolean);
        fields.moves = [];
        series.set(uidOf(block), fields);
      } else simplified++;
    }
    events.push(fields);
  }
  // Single dates of a series that were changed or cancelled.
  for (const block of all.filter(changed)) {
    const fields = series.get(uidOf(block));
    const from = readMoment(block.find((property) => property.name === 'RECURRENCE-ID'), timeZone)?.date;
    if (!fields || !from) continue;
    const read = cancelled(block) ? null : readEvent(block, timeZone);
    if (read && read.fields.title === fields.title && (read.fields.startTime ?? '') === (fields.startTime ?? '')) {
      if (read.fields.date !== from) fields.moves.push({ from, to: read.fields.date });
    } else {
      fields.skips.push(from);
      if (read) events.push(read.fields);
    }
  }
  return { events, simplified };
}

/** Whether an event is entirely before `today`. */
export const isPast = (event, today) => event.recurrence ? Boolean(event.until) && event.until < today : (event.endDate ?? event.date) < today;

/** What makes two events the same appointment, so that reading a file twice adds nothing. */
export const eventKey = (event) => [event.title.trim().toLowerCase(), event.date, event.startTime ?? ''].join('|');
