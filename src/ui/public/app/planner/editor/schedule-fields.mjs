/** When an entry is due: rhythm, times of day, pauses, dates and the day window. */
import { isoWeekday } from '../../../../../model/calendar.mjs';
import { isLastWeekday } from '../../../../../model/events.mjs';
import { flag, html, orderedWeekdays, raw, unitLabel, weekdayName } from '../../core/format.mjs';
import { t } from '../../core/i18n.mjs';
import { icon } from '../../core/icons.mjs';
import { preferences } from '../../core/preferences.mjs';
import { store } from '../../core/store.mjs';
import { dialog, form, optional, optionRow, toggleFields } from './parts.mjs';
import { toggle } from '../../ui/blocks.mjs';

export const INTERVAL_CADENCES = ['days', 'weeks', 'months', 'years'];

/** Which cadence the editor shows for an existing routine. */
function cadenceOf(entry) {
  if (entry?.weekdays?.length) return 'weekdays';
  if (entry?.monthDays?.length) return 'monthdays';
  if (entry?.monthWeekday) return 'monthweekday';
  return entry?.unit ?? 'days';
}

/** Unit shown next to "Every N" for a cadence. */
/** "Jede"/"Jeden"/"Jedes" before the number (by the gender of the unit in German). */
const everyPrefixWord = (unit) => t('Every', { days: 'Jeden', weeks: 'Jede', months: 'Jeden', years: 'Jedes' }[unit]);
/** The unit after the number: an ordinal in German ("2. Woche"), a plural in English ("2 weeks"). */
const everyUnitWord = (unit, count) => t(unitLabel(unit, count), '. ' + unitLabel(unit, 1));

/** What the repeat settings mean, as one sentence. */
function rhythmSentence({ cadence, every, afterCompletion, weekdays, monthDays, nth, weekday }) {
  const unit = everyUnit(cadence);
  const each = every === 1
    ? t({ days: 'every day', weeks: 'every week', months: 'every month', years: 'every year' }[unit], { days: 'jeden Tag', weeks: 'jede Woche', months: 'jeden Monat', years: 'jedes Jahr' }[unit])
    : t('every ' + every + ' ' + unitLabel(unit, every), everyPrefixWord(unit).toLowerCase() + ' ' + every + '. ' + unitLabel(unit, 1));
  const list = (items) => items.length > 1 ? items.slice(0, -1).join(', ') + t(' and ', ' und ') + items.at(-1) : items[0] ?? '';
  let sentence = each;
  if (cadence === 'weekdays') {
    const days = orderedWeekdays(preferences().weekStart).filter((day) => weekdays.includes(day));
    sentence += days.length ? ' ' + t('on ', '') + list(days.map((day) => t(weekdayName(day, 'long'), weekdayName(day, 'long').toLowerCase() + 's'))) : t(' – choose the weekdays', ' – wähle die Wochentage');
  } else if (cadence === 'monthdays') {
    const days = [...monthDays].sort((a, b) => (a === -1 ? 99 : a) - (b === -1 ? 99 : b)).map((day) => day === -1 ? t('the last day', 'letzten Tag') : day + '.');
    sentence += days.length ? ' ' + t('on day ', 'am ') + list(days) : t(' – choose the days', ' – wähle die Tage');
  } else if (cadence === 'monthweekday') {
    const which = nth === -1 ? t('last', 'letzten') : t(['first', 'second', 'third', 'fourth'][nth - 1], ['ersten', 'zweiten', 'dritten', 'vierten'][nth - 1]);
    sentence += ' ' + t('on the ', 'am ') + which + ' ' + weekdayName(weekday, 'long');
  } else if (afterCompletion) {
    sentence += t(', counted from the day it was last done', ', gezählt ab der letzten Erledigung');
  }
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

const everyUnit = (cadence) => INTERVAL_CADENCES.includes(cadence) ? cadence : cadence === 'weekdays' ? 'weeks' : 'months';

export function cadenceFields(entry) {
  const cadence = cadenceOf(entry);
  const interval = INTERVAL_CADENCES.includes(cadence);
  const every = entry?.every ?? 1;
  const afterCompletion = entry?.repeat === 'afterCompletion';
  const part = (name, shown) => raw(' data-cadence-part="' + name + '"' + (shown ? '' : ' hidden'));
  const option = (value, label) => html`<option value="${value}"${flag('selected', cadence === value)}>${label}</option>`;
  const weekdayChips = orderedWeekdays(preferences().weekStart).map((day) => html`<label class="chip"><input type="checkbox" name="weekdays" value="${day}" aria-label="${weekdayName(day, 'long')}"${flag('checked', entry?.weekdays?.includes(day))}${flag('disabled', cadence !== 'weekdays')}><span aria-hidden="true">${weekdayName(day, 'short')}</span></label>`).join('');
  const monthDays = entry?.monthDays ?? [];
  const dayChips = [...Array.from({ length: 31 }, (_, index) => index + 1), -1].map((day) => html`<label class="chip day"><input type="checkbox" name="monthDays" value="${day}"${flag('checked', monthDays.includes(day))}${flag('disabled', cadence !== 'monthdays')}><span>${day === -1 ? t('Last', 'Letzter') : day + '.'}</span></label>`).join('');
  const nth = entry?.monthWeekday?.nth ?? 1;
  const nthOptions = [[1, t('First', 'Ersten')], [2, t('Second', 'Zweiten')], [3, t('Third', 'Dritten')], [4, t('Fourth', 'Vierten')], [-1, t('Last', 'Letzten')]]
    .map(([value, label]) => html`<option value="${value}"${flag('selected', nth === value)}>${label}</option>`).join('');
  const weekdayOptions = orderedWeekdays(preferences().weekStart)
    .map((day) => html`<option value="${day}"${flag('selected', (entry?.monthWeekday?.weekday ?? 1) === day)}>${weekdayName(day, 'long')}</option>`).join('');
  const due = entry?.due ?? 'end';
  const repeatChoice = (value, label, isChecked) => html`<label><input type="radio" name="repeat" value="${value}"${flag('checked', isChecked)}${flag('disabled', !interval)}><span>${label}</span></label>`;
  return html`<div class="grid-every" id="routine-cadence">
      <div class="field"><label for="routine-unit">${t('Repeats', 'Wiederholung')}</label>
        <select id="routine-unit" name="cadence">
          <optgroup label="${t('Interval', 'Im Abstand')}">
            ${raw(option('days', t('Daily / every few days', 'Täglich / alle X Tage')))}
            ${raw(option('weeks', t('Weekly / every few weeks', 'Wöchentlich / alle X Wochen')))}
            ${raw(option('months', t('Monthly / every few months', 'Monatlich / alle X Monate')))}
            ${raw(option('years', t('Yearly / every few years', 'Jährlich / alle X Jahre')))}
          </optgroup>
          <optgroup label="${t('On set days', 'An festen Tagen')}">
            ${raw(option('weekdays', t('On weekdays (e.g. Tue + Thu)', 'An Wochentagen (z. B. Di + Do)')))}
            ${raw(option('monthdays', t('On days of the month (e.g. 1st and 15th)', 'An Monatstagen (z. B. 1. und 15.)')))}
            ${raw(option('monthweekday', t('On a weekday of the month (e.g. 1st Monday)', 'An einem Wochentag im Monat (z. B. 1. Montag)')))}
          </optgroup>
        </select></div>
      <div class="field" id="routine-count">
        <span class="input-unit"><span id="every-prefix">${everyPrefixWord(everyUnit(cadence))}</span><input name="every" type="number" min="1" max="365" inputmode="numeric" required value="${every}" aria-label="${t('Rhythm', 'Rhythmus')}"><span id="every-unit">${everyUnitWord(everyUnit(cadence), every)}</span></span></div>
    </div>
    <div class="times-per-week"${part('weeks', cadence === 'weeks')}>
      <span class="hint">${t('Several times a week, on any days?', 'Mehrmals pro Woche, egal an welchen Tagen?')}</span>
      <button type="button" class="add-row" data-times-per-week>${raw(icon('plus'))}${t('Count the times', 'Anzahl mitzählen')}</button>
    </div>
    <fieldset class="field"${part('weekdays', cadence === 'weekdays')}><legend>${t('Weekdays', 'Wochentage')}</legend>
      <div class="chips week-row">${raw(weekdayChips)}</div></fieldset>
    <fieldset class="field"${part('monthdays', cadence === 'monthdays')}><legend>${t('Days of the month', 'Tage im Monat')}</legend>
      <div class="chips month-days">${raw(dayChips)}</div>
      <span class="hint">${t('Days that a month does not have fall on its last day.', 'Tage, die ein Monat nicht hat, fallen auf seinen letzten Tag.')}</span></fieldset>
    <div class="grid-pair"${part('monthweekday', cadence === 'monthweekday')}>
      <label class="field">${t('On the', 'Am')}<select name="monthNth"${flag('disabled', cadence !== 'monthweekday')}>${raw(nthOptions)}</select></label>
      <label class="field">${t('Weekday', 'Wochentag')}<select name="monthWeekdayDay"${flag('disabled', cadence !== 'monthweekday')}>${raw(weekdayOptions)}</select></label>
    </div>
    <p class="hint cadence-summary" id="cadence-summary" aria-live="polite"></p>
    <div class="option-list"${part('interval', interval)}>${raw(optionRow('repeatmode', 'routine', t('Next date', 'Nächster Termin'), html`
      <div class="segmented choice-switch" role="group" aria-label="${t('Next date', 'Nächster Termin')}">
        ${raw(repeatChoice('fixed', t('Fixed rhythm', 'Fester Rhythmus'), !afterCompletion))}
        ${raw(repeatChoice('afterCompletion', t('After completion', 'Nach Erledigung'), afterCompletion))}
      </div>
      <p class="hint">${t('“After completion” restarts the rhythm when you finish it, e.g. a filter every 14 days.', '„Nach Erledigung“ startet den Rhythmus neu, sobald du sie erledigst, z. B. Filter alle 14 Tage.')}</p>
      <div class="field"${part('due', interval && !afterCompletion)}><label for="routine-due">${t('Due', 'Fällig')}</label>
        <select id="routine-due" name="due"${flag('disabled', !interval || afterCompletion)}>
          <option value="end"${flag('selected', due === 'end')}>${t('By the end of the period', 'Bis Ende des Zeitraums')}</option>
          <option value="start"${flag('selected', due === 'start')}>${t('On the date itself', 'Am Stichtag selbst')}</option>
        </select></div>`))}</div>`;
}

/** Shows the fields that belong to the chosen cadence and repeat mode. */
/** "3 times a week": counts the times of each week, set up as an amount that only needs the number. */
export function countTimesPerWeek() {
  const active = form.elements.trackQuantity;
  if (!active.checked) {
    active.checked = true;
    form.elements.targetAmount.value = '3';
    form.elements.stepAmount.value = '1';
    form.elements.measurementUnit.value = t('times', 'mal');
    active.dispatchEvent(new Event('change', { bubbles: true }));
  }
  form.elements.every.value = '1';
  active.closest('details').open = true;
  form.elements.targetAmount.focus();
  form.elements.targetAmount.select();
}

export function applyCadence() {
  const cadence = form.elements.cadence.value;
  const interval = INTERVAL_CADENCES.includes(cadence);
  const fixed = form.querySelector('input[name="repeat"][value="fixed"]').checked;
  const shown = { weekdays: cadence === 'weekdays', monthdays: cadence === 'monthdays', monthweekday: cadence === 'monthweekday',
    weeks: cadence === 'weeks', interval, due: interval && fixed };
  for (const element of dialog.querySelectorAll('[data-cadence-part]')) toggleFields(element, shown[element.dataset.cadencePart]);
  const every = form.elements.every;
  every.max = cadence === 'weekdays' ? 52 : ['monthdays', 'monthweekday'].includes(cadence) ? 12 : 365;
  updateEveryUnit();
}

export function timeRow(time) {
  return html`<div class="time-row">
    <input name="timeOfDay" type="time" required value="${time ?? ''}" aria-label="${t('Time of day', 'Uhrzeit')}">
    <button type="button" class="icon-button" data-remove-time aria-label="${t('Remove time', 'Uhrzeit entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

export function timesOption(entry) {
  const times = entry?.times ?? [];
  return optionRow('times', 'clock', t('Several times a day', 'Mehrmals am Tag'), html`
    <p class="hint">${t('Tick each time separately, e.g. pills at 08:00 and 20:00. Done once all are ticked.', 'Jede Uhrzeit wird einzeln abgehakt, z. B. Tabletten um 08:00 und 20:00. Erledigt, wenn alle abgehakt sind.')}</p>
    <div class="time-rows">${raw(times.map(timeRow).join(''))}</div>
    <button type="button" class="add-row" data-add-time>${raw(icon('plus'))}${t('Add time', 'Uhrzeit hinzufügen')}</button>`);
}

export function pauseRow(pause) {
  return html`<div class="pause-row">
    <label class="field">${t('From', 'Von')}<input name="pauseFrom" type="date" required value="${pause?.from ?? store.data.today}"></label>
    <label class="field">${t('To', 'Bis')}<input name="pauseTo" type="date" required value="${pause?.to ?? ''}"></label>
    <button type="button" class="icon-button" data-remove-pause aria-label="${t('Remove pause', 'Pause entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

export function pauseOption(entry) {
  const pauses = entry?.pauses ?? [];
  return optionRow('pauses', 'pause', t('Pauses & vacations', 'Pausen & Urlaub'), html`
    <p class="hint">${t('Nothing is due while paused, and streaks continue afterwards.', 'Während einer Pause ist nichts fällig, Serien laufen danach weiter.')}</p>
    <div class="pause-rows">${raw(pauses.map(pauseRow).join(''))}</div>
    <button type="button" class="add-row" data-add-pause>${raw(icon('plus'))}${t('Add pause', 'Pause hinzufügen')}</button>`);
}

export function dueFields(kind, entry) {
  const date = entry?.date ?? (kind === 'task' ? store.data.today : '');
  const mode = kind !== 'task' || !entry?.onDay ? '' : entry.start ? 'range' : '1';
  const field = (label, name, type, value, extra = '') => html`<label class="field${raw(extra ? ' ' + extra : '')}"><span data-label="${name}">${label}</span>
      <input name="${name}" type="${type}" value="${value}"></label>`;
  // The order in the page is the one of a range: from date and time, then until date and time.
  return html`${raw(kind === 'task' ? modeChoice(mode) : '')}<div class="grid-pair due-grid" data-mode="${mode}">
      ${raw(kind === 'task' ? field(t('From', 'Von'), 'fromDate', 'date', mode === 'range' ? entry.start : '', 'from-date') +
        field(t('Time', 'Uhrzeit'), 'fromTime', 'time', mode ? entry.startTime ?? '' : '', 'from-time') : '')}
      ${raw(field(kind === 'goal' ? t('Target date', 'Zieldatum') : t('Due date', 'Fällig am'), 'date', 'date', date, 'due-date'))}
      <label class="field"><span data-label="dueTime">${t('Time', 'Uhrzeit')}</span>
        <input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"${flag('disabled', !date)}></label>
    </div>`;
}

/** Labels and shown fields of the chosen kind of date: by a day, on one day, or from a day to a day. */
export function applyDueMode(mode) {
  const grid = dialog.querySelector('.due-grid');
  grid.dataset.mode = mode;
  dialog.querySelector('[data-mode-hint]').textContent = modeHint(mode);
  const names = {
    '': { date: t('Due date', 'Fällig am'), dueTime: t('Time', 'Uhrzeit') },
    1: { date: t('Day', 'Tag'), fromTime: t('From', 'Von'), dueTime: t('Until', 'Bis') },
    range: { fromDate: t('From', 'Von'), fromTime: t('Time', 'Uhrzeit'), date: t('Until', 'Bis'), dueTime: t('Time', 'Uhrzeit') }
  }[mode];
  for (const [name, text] of Object.entries(names)) grid.querySelector('[data-label="' + name + '"]').textContent = text;
  const { date, fromDate, dueTime } = dialog.querySelector('form').elements;
  if (mode && !date.value) date.value = store.data.today;
  if (mode === 'range' && !fromDate.value) fromDate.value = store.data.today < date.value ? store.data.today : date.value;
  date.required = Boolean(mode);
  fromDate.required = mode === 'range';
  dueTime.disabled = !date.value;
}

const modeHint = (mode) => ({
  '': t('Can also be done before that.', 'Geht auch schon vorher.'),
  1: t('Only on that day, e.g. a phone call.', 'Geht nur an dem Tag, z.\u00a0B. ein Anruf.'),
  range: t('From the first to the last day, not before.', 'Vom ersten bis zum letzten Tag, nicht vorher.')
})[mode];

function modeChoice(mode) {
  const choice = (value, label) => html`<label><input type="radio" name="onDay" value="${value}"${flag('checked', value === mode)}><span>${label}</span></label>`;
  return html`<div class="field">
      <div class="segmented choice-switch" role="group" aria-label="${t('When is it due?', 'Wann ist es dran?')}">
        ${raw(choice('', t('Deadline', 'Frist')))}
        ${raw(choice('1', t('One day', 'Ein Tag')))}
        ${raw(choice('range', t('Period', 'Zeitraum')))}
      </div>
      <span class="hint" data-mode-hint>${modeHint(mode)}</span>
    </div>`;
}

export function routineDateFields(entry) {
  const start = entry?.start ?? store.data.today;
  return html`<div class="grid-pair">
      <label class="field">${t('Starts', 'Beginnt am')}<input name="start" type="date" required value="${start}"></label>
      <label class="field">${t('Ends', 'Endet am')}${raw(optional())}<input name="end" type="date" min="${start}" value="${entry?.end ?? ''}"></label>
    </div>
    <fieldset class="field time-window"><legend>${t('Time of day', 'Uhrzeit')}${raw(optional())}</legend>
      <div class="grid-pair">
        <label class="field">${t('From', 'Von')}<input name="startTime" type="time" value="${entry?.startTime ?? ''}"></label>
        <label class="field">${t('Until', 'Bis')}<input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"></label>
      </div>
      <span class="hint">${t('A window on each day, e.g. 12:00 to 16:00. “Until” alone is a deadline: after it the routine is overdue.', 'Ein Zeitfenster an jedem Tag, z. B. 12:00 bis 16:00. „Bis“ allein ist eine Frist: danach ist die Routine überfällig.')}</span>
    </fieldset>`;
}

/** From when to when the day of this entry runs: planner day, calendar day, or one end at midnight. */
export function dayWindowOption(entry) {
  const planner = store.data?.dayStart ?? '00:00';
  if (planner === '00:00') return '';
  const current = entry?.dayWindow ?? (entry?.dayEnd === 'midnight' ? 'calendar' : 'planner');
  const hour = planner.replace(/^0(?=\d)/, '').replace(/:00$/, ''); // "04:00" → "4", "04:30" → "4:30"
  const choices = [
    ['planner', t(planner + ' to ' + planner + ' (planner day)', hour + ' bis ' + hour + ' Uhr (Planertag)')],
    ['calendar', t('00:00 to 24:00 (calendar day)', '0 bis 24 Uhr (Kalendertag)')],
    ['evening', t(planner + ' to 24:00', hour + ' bis 24 Uhr')],
    ['night', t('00:00 to ' + planner + ' the next night', '0 bis ' + hour + ' Uhr der nächsten Nacht')]
  ];
  return optionRow('daywindow', 'moon', t('Time of day', 'Tageszeitraum'), html`<select name="dayWindow" aria-label="${t('Time of day', 'Tageszeitraum')}">${raw(choices.map(([value, label]) => html`<option value="${value}"${flag('selected', current === value)}>${label}</option>`).join(''))}</select>
    <p class="hint">${t('From when the entry counts for a day and until when it can be done.', 'Ab wann der Eintrag für einen Tag gilt und bis wann er erledigt werden kann.')}</p>`);
}

/** The unit after "every N" of an event: "Woche(n)" / "week(s)" and so on. */
const EVENT_UNITS = { weekly: ['week', 'weeks', 'Woche', 'Wochen'], monthly: ['month', 'months', 'Monat', 'Monate'], yearly: ['year', 'years', 'Jahr', 'Jahre'] };
const eventUnit = (recurrence, count) => { const [one, many, einzahl, mehrzahl] = EVENT_UNITS[recurrence] ?? EVENT_UNITS.weekly; return t(count === 1 ? one : many, count === 1 ? einzahl : mehrzahl); };

/** When an event takes place: the day, all day or from–to, optionally until a later day, and how it repeats. */
export function eventDateFields(entry) {
  const allDay = !entry?.startTime;
  const date = entry?.date ?? store.data.today;
  const recurrence = entry?.recurrence ?? '';
  const every = entry?.every ?? 1;
  const repeat = (value, label) => html`<option value="${value}"${flag('selected', recurrence === value)}>${label}</option>`;
  return html`<div class="grid-pair">
      <label class="field">${t('Date', 'Datum')}<input name="date" type="date" required value="${date}"></label>
      <label class="field">${t('Ends', 'Endet am')}${raw(optional())}<input name="endDate" type="date" min="${date}" value="${entry?.endDate ?? ''}"></label>
    </div>
    ${raw(toggle({ attributes: 'name="allDay"', checked: allDay, text: t('All day', 'Ganztägig') }))}
    <div class="grid-pair" id="event-times"${flag('hidden', allDay)}>
      <label class="field">${t('From', 'Von')}<input name="startTime" type="time" required value="${entry?.startTime ?? ''}"${flag('disabled', allDay)}></label>
      <label class="field">${t('To', 'Bis')}${raw(optional())}<input name="endTime" type="time" value="${entry?.endTime ?? ''}"${flag('disabled', allDay)}></label>
    </div>
    <label class="field">${t('Repeat', 'Wiederholung')}<select name="recurrence">${raw(repeat('', t('Never', 'Nie')) + repeat('weekly', t('Every week', 'Jede Woche')) + repeat('monthly', t('Every month', 'Jeden Monat')) + repeat('yearly', t('Every year', 'Jedes Jahr')))}</select></label>
    <fieldset class="field" id="event-weekdays"${flag('hidden', recurrence !== 'weekly')}><legend>${t('On', 'Am')}</legend>
      <div class="chips week-row">${raw(orderedWeekdays(preferences().weekStart).map((day) => html`<label class="chip"><input type="checkbox" name="weekdays" value="${day}"${flag('checked', entry?.weekdays ? entry.weekdays.includes(day) : day === isoWeekday(date))}><span>${weekdayName(day)}</span></label>`).join(''))}</div></fieldset>
    <label class="field" id="event-monthly"${flag('hidden', recurrence !== 'monthly')}>${t('On', 'Am')}
      <select name="monthlyBy">${raw(monthlyOptions(date, entry?.monthlyBy ?? ''))}</select></label>
    <div class="grid-pair" id="event-repeat"${flag('hidden', !recurrence)}>
      <div class="field"><span class="field-label">${t('Every', 'Alle')}</span>
        <span class="input-unit"><input name="every" type="number" min="1" max="${recurrence === 'weekly' || !recurrence ? 52 : 12}" inputmode="numeric" value="${every}" aria-label="${t('Interval', 'Abstand')}"${flag('disabled', !recurrence)}><span id="event-every-unit">${eventUnit(recurrence, every)}</span></span></div>
      <label class="field">${t('Until', 'Bis')}${raw(optional())}<input name="until" type="date" min="${date}" value="${entry?.until ?? ''}"${flag('disabled', !recurrence)}></label>
      <span class="hint pair-hint">${t('Without “Until” the event repeats for ever.', 'Ohne „Bis“ wiederholt sich der Termin für immer.')}</span>
    </div>
    <label class="field">${t('Place', 'Ort')}${raw(optional())}<input name="location" maxlength="110" placeholder="${t('e.g. Main Street 5', 'z. B. Hauptstraße 5')}" value="${entry?.location ?? ''}"></label>`;
}

/** The ways a monthly event can follow its first date: the day of the month, or its weekday ("2nd Tuesday"). */
function monthlyOptions(date, chosen) {
  if (!date) return '';
  const day = Number(date.slice(8));
  const weekday = weekdayName(isoWeekday(date), 'long');
  const nth = Math.ceil(day / 7);
  const option = (value, label) => html`<option value="${value}"${flag('selected', chosen === value)}>${label}</option>`;
  return option('', t('the ' + ordinal(day) + ' of the month', day + '. Tag des Monats')) +
    (day <= 28 ? option('weekday', t('the ' + ordinal(nth) + ' ' + weekday + ' of the month', nth + '. ' + weekday + ' im Monat')) : '') +
    (isLastWeekday(date) ? option('lastWeekday', t('the last ' + weekday + ' of the month', 'letzten ' + weekday + ' im Monat')) : '');
}

const ordinal = (number) => number + (['th', 'st', 'nd', 'rd'][number % 100 > 10 && number % 100 < 14 ? 0 : number % 10] ?? 'th');

/** The weekday of the first date is one of the days; while only one day is ticked it moves with the date. */
export function applyEventWeekday() {
  const boxes = [...dialog.querySelectorAll('#event-weekdays input')];
  const date = form.elements.date.value;
  if (!date || boxes.filter((box) => box.checked).length > 1) return;
  for (const box of boxes) box.checked = Number(box.value) === isoWeekday(date);
}

/** The monthly choices follow the chosen date. */
export function applyMonthlyChoice() {
  const select = form.elements.monthlyBy;
  if (!select) return;
  select.innerHTML = monthlyOptions(form.elements.date.value, select.value);
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

/** Shows the interval and last day only for a repeating event, and keeps the unit and limits in step. */
export function applyEventRepeat() {
  const recurrence = form.elements.recurrence.value;
  toggleFields(dialog.querySelector('#event-repeat'), Boolean(recurrence));
  dialog.querySelector('#event-weekdays').hidden = recurrence !== 'weekly';
  dialog.querySelector('#event-monthly').hidden = recurrence !== 'monthly';
  form.elements.every.max = recurrence === 'weekly' ? 52 : 12;
  updateEventUnit();
}

export function updateEventUnit() {
  const label = dialog.querySelector('#event-every-unit');
  if (label) label.textContent = eventUnit(form.elements.recurrence.value, form.elements.every.valueAsNumber);
}

export function updateEveryUnit() {
  const label = dialog.querySelector('#every-unit');
  if (!label) return;
  const unit = everyUnit(form.elements.cadence.value);
  label.textContent = everyUnitWord(unit, form.elements.every.valueAsNumber);
  dialog.querySelector('#every-prefix').textContent = everyPrefixWord(unit);
}

/** The sentence below the repeat fields, e.g. "→ Every 2nd week on Tuesday and Thursday". */
export function updateRhythm() {
  const line = dialog.querySelector('#cadence-summary');
  if (!line) return;
  const elements = form.elements;
  const checkedValues = (name) => [...form.querySelectorAll('input[name="' + name + '"]:checked')].map((input) => Number(input.value));
  line.textContent = '→ ' + rhythmSentence({
    cadence: elements.cadence.value, every: Math.max(1, elements.every.valueAsNumber || 1),
    afterCompletion: form.querySelector('input[name="repeat"][value="afterCompletion"]')?.checked,
    weekdays: checkedValues('weekdays'), monthDays: checkedValues('monthDays'),
    nth: Number(elements.monthNth?.value ?? 1), weekday: Number(elements.monthWeekdayDay?.value ?? 1)
  });
}
