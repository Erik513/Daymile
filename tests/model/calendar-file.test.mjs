import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCalendarFile, toCalendarFile } from '../../src/model/planner/calendar-file.mjs';
import { eventOccurrences } from '../../src/model/planner/events.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { plannerOn } from '../helpers/planner.mjs';

const file = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const days = (event) => eventOccurrences(event, '2026-01-01', '2028-12-31').map(({ start, end }) => start + '/' + end);

async function planner() {
  const { repository } = await plannerOn();
  const service = plannerService(repository, () => new Date('2026-12-01T12:00:00Z'));
  await service.change('me', { action: 'clearExamples' });
  return (command) => service.change('me', command);
}

test('events written to a calendar file come back the same, also repeating ones with exceptions', async () => {
  const change = await planner();
  const inputs = [
    { title: 'Zahnarzt, links; oben', date: '2026-12-03', startTime: '09:30', endTime: '10:15', location: 'Praxis', notes: 'Karte\nmitbringen' },
    { title: 'Urlaub', date: '2026-12-20', endDate: '2027-01-02' },
    { title: 'Sport', date: '2026-12-07', startTime: '18:00', recurrence: 'weekly', weekdays: [1, 4], until: '2027-03-01' },
    { title: 'Treffen', date: '2026-12-08', recurrence: 'monthly', monthlyBy: 'weekday', every: 2 },
    { title: 'Miete', date: '2026-12-31', recurrence: 'monthly' },
    { title: 'Ein sehr langer Titel mit Umlauten äöü, der sicher über die fünfundsiebzig Zeichen einer Zeile hinausgeht', date: '2028-02-29', recurrence: 'yearly' }
  ];
  let data;
  for (const fields of inputs) data = await change({ action: 'save', kind: 'event', fields });
  const sport = data.events[2];
  data = await change({ action: 'skip', kind: 'event', id: sport.id, occurrence: '2026-12-10', skip: true });
  data = await change({ action: 'moveOccurrence', kind: 'event', id: sport.id, occurrence: '2026-12-14', to: '2026-12-15' });
  const text = toCalendarFile(data.events);
  assert.ok(text.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75));
  const read = readCalendarFile(text, data.timeZone);
  assert.equal(read.simplified, 0);
  const other = await planner();
  let copy = await other({ action: 'importEvents', events: read.events });
  assert.equal(copy.events.length, inputs.length);
  for (const [index, event] of data.events.entries()) {
    for (const key of ['title', 'date', 'endDate', 'startTime', 'endTime', 'location', 'notes']) assert.equal(copy.events[index][key] ?? '', event[key] ?? '', key);
    assert.deepEqual(days(copy.events[index]), days(event), event.title);
  }
  copy = await other({ action: 'importEvents', events: read.events });
  assert.equal(copy.events.length, inputs.length, 'reading a file twice adds nothing');
});

test('a calendar file of another program: time zones, counted and unknown repetitions, cancelled dates', () => {
  const { events, simplified } = readCalendarFile(file(
    ['UID:a', 'SUMMARY:Call', 'DTSTART:20261203T230000Z', 'DTEND:20261204T000000Z', 'BEGIN:VALARM', 'DESCRIPTION:Alarm', 'END:VALARM'],
    ['UID:b', 'SUMMARY:Kurs', 'DTSTART;TZID=Europe/London:20261207T180000', 'RRULE:FREQ=WEEKLY;COUNT=3', 'EXDATE;TZID=Europe/London:20261214T180000'],
    ['UID:c', 'SUMMARY:Alle zwei Tage', 'DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=DAILY;INTERVAL=2'],
    ['UID:d', 'SUMMARY:Abgesagt', 'DTSTART;VALUE=DATE:20261201', 'STATUS:CANCELLED']
  ), 'Europe/Berlin');
  assert.equal(simplified, 1);
  assert.deepEqual(events.map(({ title }) => title), ['Call', 'Kurs', 'Alle zwei Tage']);
  assert.deepEqual([events[0].date, events[0].startTime, events[0].endTime, events[0].notes], ['2026-12-04', '00:00', '01:00', '']);
  assert.deepEqual([events[1].startTime, events[1].until, events[1].skips], ['19:00', '2026-12-21', ['2026-12-14']]);
  assert.deepEqual(readCalendarFile('not a calendar', 'Europe/Berlin').events, []);
});
