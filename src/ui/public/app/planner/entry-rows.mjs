/** The rows of tasks, routines and events, with their progress and the details that fold out. */
import { addDays, daysBetween } from '../../../../model/shared/calendar.mjs';
import { eventOccurrences } from '../../../../model/planner/events.mjs';
import { todayOf } from '../../../../model/planner/today.mjs';
import { DECIMAL_PATTERN, flag, formatAmount, formatDate, formatDecimal, html, intervalLabel, raw, weekdayName, weekdayOf, ordinal } from '../core/format.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { actionAttributes, categoryBadge, expandedAttributes, isExpanded, moveButtons, statusBadge } from './entry-parts.mjs';
import { amountBar } from './history.mjs';
import { noteBadges } from '../notes/notes.mjs';
import { levelSwitch } from '../ui/levels.mjs';

/* ----- Entry rows ----- */

/** The title: a tap opens the entry (its editor); with an amount or steps it folds them out instead. */
export function entryTitle(entry, kind, expandable) {
  // Only the three dots open the editor; a title with nothing to fold out is just text.
  if (!expandable) return html`<span class="entry-title"><span>${entry.title}</span></span>`;
  return html`<button type="button" class="entry-title expandable"${actionAttributes('expand', kind, entry.id)}${expandedAttributes(kind, entry.id)}><span>${entry.title}</span>${raw(icon('chevron'))}</button>`;
}

export function editButton(entry, kind) {
  return moveButtons(entry, kind) + html`<button type="button" class="icon-button"${actionAttributes('menu', kind, entry.id)} aria-haspopup="dialog" aria-label="${t('Actions for ', 'Aktionen für ') + entry.title}" title="${t('Postpone, pause, edit …', 'Verschieben, pausieren, bearbeiten …')}">${raw(icon('more'))}</button>`;
}

const recordedAmount = (entry) => entry.schedule?.amount ?? entry.measurement.amount;
const measuredTarget = (entry) => entry.schedule?.target ?? entry.measurement.target;
/** A compact progress line: the bar on the left, the value (e.g. "1/2 L") on the right. */
export function miniProgress(value, max, label, name) {
  const done = value >= max;
  return html`<div class="mini-progress${raw(done ? ' is-full' : '')}"><progress value="${Math.min(value, max)}" max="${max}" aria-label="${name}"></progress><span class="mini-value">${label}</span></div>`;
}

const amountFraction = (entry) => formatDecimal(recordedAmount(entry) / 1000) + '/' + formatAmount(measuredTarget(entry), entry.measurement.unit);

/** Progress editor in one line: quick ± step, then a free amount to add or subtract; `past`: for a day that is over. */
export function measuredProgress(entry, kind, { amount = recordedAmount(entry), past = false } = {}) {
  const { id, measurement: { step, unit } } = entry;
  const portion = formatAmount(step, unit);
  const quick = (direction, label, text) => html`<button type="button" class="button secondary small"${actionAttributes(past ? 'past-adjust' : 'adjust', kind, id)} data-direction="${direction}" aria-label="${label}"${flag('disabled', direction < 0 && amount === 0)}>${text}</button>`;
  return html`<form autocomplete="off" class="progress-editor" data-progress-form="${kind}" data-id="${id}"${flag('data-past', past)}>
    ${raw(quick(-1, t('Subtract ', 'Abziehen ') + portion, '−' + portion))}
    ${raw(quick(1, t('Add ', 'Hinzufügen ') + portion, '+' + portion))}
    <span class="divider" aria-hidden="true"></span>
    <label class="sr-only" for="progress-${id}">${t('Amount', 'Menge')}</label>
    <input id="progress-${id}" name="amount" type="number" min="0.001" max="100000000" step="0.001" inputmode="decimal" placeholder="${t('Amount', 'Menge')}" title="${unit ? t('Amount in ', 'Menge in ') + unit : t('Amount', 'Menge')}" required>
    <button type="submit" class="icon-button solid" value="1" aria-label="${t('Add amount', 'Menge hinzufügen')}" title="${t('Add', 'Hinzufügen')}">${raw(icon('plus'))}</button>
    <button type="submit" class="icon-button" value="-1" aria-label="${t('Subtract amount', 'Menge abziehen')}" title="${t('Subtract', 'Abziehen')}">${raw(icon('minus'))}</button>
  </form>`;
}

function goalProgressForm(goal) {
  return html`<form autocomplete="off" class="amount-form" data-progress-form="goal" data-id="${goal.id}">
    <label class="sr-only" for="progress-${goal.id}">${t('Current value', 'Aktueller Stand')}</label>
    <input id="progress-${goal.id}" name="amount" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${String(goal.progress).replace('.', t('.', ','))}" placeholder="${t('Current value', 'Aktueller Stand')}" required>
    <button type="submit" class="button primary small">${t('Save', 'Speichern')}</button>
  </form>`;
}

function milestoneUnit(entry) {
  const unit = entry.measurement?.unit ?? entry.unit;
  return unit ? ' ' + unit : '';
}

/** The current level with buttons to the one below and above (only for entries with levels). */
export function milestoneSummary(entry, routine = false) {
  if (!entry.milestones?.length) return '';
  return levelSwitch({ kind: routine ? 'routine' : 'goal', id: entry.id, milestones: entry.milestones,
    active: (routine ? entry.schedule.activeMilestone : entry.activeMilestone) ?? undefined,
    final: routine ? entry.measurement.target / 1000 : entry.target, unit: milestoneUnit(entry), decrease: entry.direction === 'decrease', routine });
}

/** "1/2 steps" with a small bar: how far the preparation is. */
function checklistProgress(steps, title) {
  const done = steps.filter((step) => step.done).length;
  return miniProgress(done, steps.length, done + '/' + steps.length + ' ' + (steps.length === 1 ? t('step', 'Schritt') : t('steps', 'Schritte')),
    t('Steps for ', 'Zwischenschritte für ') + title);
}

function checklistDetails(entry, kind) {
  return html`<ul class="checklist">${raw(entry.checklist.map((item) => html`<li><button type="button" class="check small${raw(item.done ? ' is-done' : '')}"${actionAttributes('check-item', kind, entry.id)} data-item="${item.id}" aria-pressed="${item.done}"><span class="check-box">${raw(item.done ? icon('check') : '')}</span><span class="checklist-title">${item.title}</span></button></li>`).join(''))}</ul>`;
}

export function entryDetails(entry, kind, today) {
  if (!isExpanded(kind, entry.id)) return '';
  const body = kind === 'goal' ? goalProgressForm(entry) : entry.checklist?.length ? checklistDetails(entry, kind) : measuredProgress(entry, kind);
  const notes = entry.notes ? html`<p class="entry-notes">${entry.notes}</p>` : '';
  const chart = kind === 'routine' && entry.measurement && today ? amountBar(entry, today) : '';
  return html`<div class="entry-details" id="details-${entry.id}">${raw(body)}${raw(chart)}${raw(notes)}</div>`;
}

/** "Example" on a built-in example that has not been edited. */
export const sampleBadge = (entry) => entry.sample ? html`<span class="badge" data-status="sample">${t('Example', 'Beispiel')}</span>` : '';
export const importantFlag = (entry) => entry.important ?
  html`<span class="important-flag" title="${t('Important', 'Wichtig')}">${raw(icon('flag'))}<span class="sr-only">${t('Important', 'Wichtig')}</span></span>` : '';
export const kindIcon = (kind) => html`<span class="kind-icon ${kind}" title="${{ task: t('Task', 'Aufgabe'), routine: t('Routine', 'Routine'), event: t('Event', 'Termin') }[kind]}">${raw(icon(kind))}</span>`;

/** A filled badge for open entries due today, so they stand out from the rest. */
/** "Due today"; for an entry already on the new date (between midnight and the planner day change) "Due from midnight". */
/** Under "Do today" the section already says it: there only a time is shown, and nothing without one. */
const dueTodayBadge = (time, newDay) => html`<span class="badge due-today${raw(time ? ' has-time' : '')}">${raw(icon('today'))}<span class="due-label">${(newDay ? t('Due from midnight', 'Fällig ab 0 Uhr') : t('Due today', 'Heute fällig')) + (time ? ' · ' : '')}</span>${time}</span>`;

/** Whether an open task or routine is due on its planner day: the same rule for the lists and the search. */
function isDueToday(data, entry, kind) {
  const shown = displayEntry(entry);
  const today = todayOf(data, shown);
  if (kind === 'task') return shown.date === today;
  if (kind === 'routine') return Boolean(shown.schedule.current) && shown.schedule.dueOn === today && !shown.schedule.done;
  return false;
}

/** The badge of an entry: "Due today" (filled) for an open entry due today, otherwise its status. */
function entryBadge(data, entry, kind, { done = false, dueToday = isDueToday(data, entry, kind), dueTime = routineTime(entry) } = {}) {
  return dueToday && !done && entry.status !== 'overdue' ? dueTodayBadge(dueTime, todayOf(data, entry) > data.today) : statusBadge(entry.status);
}
export const searchBadge = (data, entry, kind) => entryBadge(data, displayEntry(entry), kind, { done: Boolean(entry.completedOn) });

/** A small count of the days until a due date ("in 3 d"), or since it ("2 d late"); nothing on the day itself. */
export function daysChip(data, entry, date) {
  if (!date) return '';
  const days = daysBetween(todayOf(data, entry), date);
  if (!days) return '';
  return html`<span class="days-chip" data-late="${days < 0}">${days > 0 ? t('in ' + days + ' d', 'in ' + days + ' T.') : t(-days + ' d late', 'seit ' + -days + ' T.')}</span>`;
}

function listRow(data, entry, kind, { due = '', meta, notes = '', done, checkable = true, extra = '', showKind = false, dueToday = false, dueTime = '' }) {
  // Steps fold out under the title; the task itself keeps its own tick.
  const checklist = checkable && entry.checklist?.length ? entry.checklist : null;
  const measured = checkable && Boolean(entry.measurement);
  const expandable = measured || Boolean(checklist);
  const check = checkable ? html`<button type="button" class="check${raw(done ? ' is-done' : '')}"${actionAttributes(measured ? 'expand' : 'toggle', kind, entry.id)} data-control="check" aria-label="${(measured ? t('Progress for ', 'Fortschritt für ') : '') + entry.title}"${raw(measured ? expandedAttributes(kind, entry.id) : ' aria-pressed="' + done + '"')}><span class="check-box">${raw(done ? icon('check') : measured ? icon('plus') : '')}</span></button>` :
    html`<span class="check placeholder">${raw(icon(kind === 'event' ? 'event' : 'calendar'))}</span>`;
  return html`<li class="row${raw(done ? ' is-done' : '')}${raw(dueToday && !done ? ' is-due-today' : '')}" data-status="${entry.status}">
    ${raw(check)}
    <div class="row-body">
      ${raw(entryTitle(entry, kind, expandable))}
      <div class="row-meta">${raw(sampleBadge(entry))}${raw(importantFlag(entry))}${raw(showKind ? kindIcon(kind) : '')}${raw(entryBadge(data, entry, kind, { done, dueToday, dueTime }))}${raw(done ? '' : daysChip(data, entry, due))}${raw(meta ? html`<span class="row-text">${meta}</span>` : '')}${raw(categoryBadge(data, entry))}${raw(noteBadges(data, kind, entry.id))}</div>
      ${raw(notes ? html`<p class="row-notes">${notes}</p>` : '')}
      ${raw(checklist ? checklistProgress(checklist, entry.title) :
        measured ? miniProgress(recordedAmount(entry), measuredTarget(entry), amountFraction(entry), t('Progress for ', 'Fortschritt für ') + entry.title) : '')}
      ${raw(extra)}
    </div>
    ${raw(editButton(entry, kind))}
    ${raw(expandable ? entryDetails(entry, kind, data.today) : '')}
  </li>`;
}

function taskDate(data, task) {
  if (!task.date) return t('No due date', 'Ohne Termin');
  const today = todayOf(data, task);
  const date = task.date === today ? t('Today', 'Heute') : formatDate(task.date);
  if (task.onDay && task.start) {
    const at = (time) => time ? ' ' + time : '';
    return (task.date < today ? t('Was from ', 'War von ') : t('From ', 'Von ')) + formatDate(task.start) + at(task.startTime) +
      t(' to ', ' bis ') + (task.date === today ? t('today', 'heute') : date) + at(task.dueTime);
  }
  // A deadline reads "By Mon, 21 Dec, 12:00" or "Today by 12:00", never "at".
  const lead = !task.onDay && task.date > today;
  const time = task.onDay ? (routineTime(task) ? ' · ' + routineTime(task) : '') :
    task.dueTime ? (lead ? ', ' : t(' by ', ' bis ')) + task.dueTime : '';
  // Says which of the two the date is: the deadline, or the one day.
  if (!task.onDay) return (lead ? t('By ', 'Bis ') : '') + date + time;
  return (task.date < today ? t('Was for ', 'War für ') : t('Only ', 'Nur ')) + date + time;
}

export function taskRow(data, entry, showKind = false) {
  const task = displayEntry(entry);
  const dueToday = isDueToday(data, task, 'task');
  const window = task.onDay && !task.start && task.startTime ? ' · ' + routineTime(task) : '';
  const when = !dueToday || (task.onDay && task.start) ? taskDate(data, task) : task.onDay ? t('Only today', 'Nur heute') + window : '';
  // The note goes on its own line below; with an amount or steps it is in the details that open.
  return listRow(data, task, 'task', { meta: when, notes: task.measurement || task.checklist?.length ? '' : task.notes, done: Boolean(task.completedOn), showKind, due: task.date,
    dueToday, dueTime: window ? '' : routineTime({ dueTime: task.dueTime }) });
}

/** "Today", "Tomorrow" or the date. */
function relativeDay(data, date) {
  if (date === data.today) return t('Today', 'Heute');
  if (date === addDays(data.today, 1)) return t('Tomorrow', 'Morgen');
  return formatDate(date);
}

const RECURRENCE_LABELS = () => ({ weekly: t('Weekly', 'Wöchentlich'), monthly: t('Monthly', 'Monatlich'), yearly: t('Yearly', 'Jährlich') });

/** "Weekly", "Every 2 weeks" and, when it stops, "until 24 Jan"; empty for an event that does not repeat. */
function repetitionLabel(event) {
  if (!event.recurrence) return '';
  const every = event.every ?? 1;
  const unit = { weekly: ['week', 'weeks', 'Woche', 'Wochen'], monthly: ['month', 'months', 'Monat', 'Monate'], yearly: ['year', 'years', 'Jahr', 'Jahre'] }[event.recurrence];
  const base = every === 1 ? RECURRENCE_LABELS()[event.recurrence] : t('Every ' + every + ' ' + unit[1], 'Alle ' + every + ' ' + unit[3]);
  const rule = !event.monthlyBy ? '' : ' ' + (event.monthlyBy === 'lastWeekday' ? t('on the last ', 'am letzten ') : t('on the ', 'am ') + ordinal(Math.ceil(Number(event.date.slice(8)) / 7)) + ' ') + weekdayOf(event.date, 'long');
  const days = event.weekdays ? ' ' + event.weekdays.map((day) => weekdayName(day)).join(' + ') : '';
  return base + days + rule + (event.until ? ' ' + t('until ', 'bis ') + formatDate(event.until) : '');
}

/** The time of day of a routine: a window "12:00–16:00", "from 12:00", or just its deadline. */
export const routineTime = (routine) => routine.startTime && routine.dueTime ? routine.startTime + '–' + routine.dueTime :
  routine.startTime ? t('from ', 'ab ') + routine.startTime : routine.dueTime ? t('by ', 'bis ') + routine.dueTime : '';

/** When an event takes place: on a page of days only the time (and until when it runs), in lists also the date. */
function eventWhen(data, event, day) {
  const occurrence = day ? eventOccurrences(event, day, day)[0] : event.next;
  const time = event.startTime ? event.startTime + (event.endTime ? '–' + event.endTime : '') : t('All day', 'Ganztägig');
  if (!occurrence) return [t('Over', 'Vorbei') + ' · ' + formatDate(event.endDate ?? event.date)];
  const several = occurrence.end !== occurrence.start;
  const date = day ? (several ? t('until ', 'bis ') + formatDate(occurrence.end) : '') :
    relativeDay(data, occurrence.start) + (several ? ' – ' + formatDate(occurrence.end) : '');
  return [date, time];
}

/** An event: not tickable; the time first, then place and repetition. */
export function eventRow(data, entry, day, showKind = false) {
  const event = displayEntry(entry);
  const meta = [...eventWhen(data, event, day), event.location, repetitionLabel(event)].filter(Boolean).join(' · ');
  return listRow(data, event, 'event', { due: day ? '' : event.next?.start, meta, notes: event.notes, checkable: false, showKind });
}

/** Events in the order of the day: all-day ones first, then by start time. */
export const byEventTime = (a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.title.localeCompare(b.title);

/** Tickable chips for routines that repeat several times per day. */
function timeSlots(routine) {
  const ticked = routine.schedule.timesDone ?? [];
  const chips = routine.times.map((time) => {
    const done = ticked.includes(time);
    return html`<button type="button" class="time-slot${raw(done ? ' is-done' : '')}"${actionAttributes('check-time', 'routine', routine.id)} data-time="${time}" aria-pressed="${done}">${raw(done ? icon('check') : icon('clock'))}${time}</button>`;
  }).join('');
  return html`<div class="time-slots">${raw(chips)}</div>`;
}

export function routineRow(data, entry, upcoming = false, showKind = false) {
  const routine = displayEntry(entry);
  const { schedule } = routine;
  const today = todayOf(data, routine);
  let date = schedule.dueOn === today ? t('Due today', 'Heute fällig') :
    schedule.current && schedule.dueOn ? t('Due ', 'Fällig am ') + formatDate(schedule.dueOn) : '';
  if (schedule.paused) date = t('Paused until ', 'Pausiert bis ') + formatDate(schedule.pausedUntil);
  else if (schedule.ended) date = t('Ended ', 'Beendet am ') + formatDate(schedule.endedOn ?? routine.end);
  else if (upcoming) date = formatDate(schedule.next);
  else if (schedule.done) {
    date = schedule.completedOn === today ? '' : // the badge says it
      schedule.dueOn === today ? t('Done on ', 'Erledigt am ') + formatDate(schedule.completedOn) :
        schedule.nextDueOn ? t('Next due ', 'Nächste Fälligkeit ') + formatDate(schedule.nextDueOn) :
        schedule.next ? t('Next ', 'Nächster Termin ') + formatDate(schedule.next) : t('Done', 'Erledigt');
  } else if (schedule.skipped) date = t('Skipped this time', 'Diesmal ausgelassen');
  else if (!date) date = t('Since ', 'Seit ') + formatDate(schedule.current);
  const moved = routine.moves?.find(({ to }) => to === (schedule.current ?? schedule.next));
  if (moved) date += t(' · moved from ', ' · verschoben vom ') + formatDate(moved.from);
  const end = routine.end && !schedule.ended ? ' · ' + t('Ends ', 'Endet am ') + formatDate(routine.end) : '';
  const dueToday = !upcoming && isDueToday(data, routine, 'routine');
  if (dueToday) date = '';
  // The steps of the current occurrence, ticked or not (they start afresh every time).
  const shown = routine.checklist?.length ?
    { ...routine, checklist: routine.checklist.map((step) => ({ ...step, done: Boolean(schedule.checklistDone?.includes(step.id)) })) } : routine;
  // The date the next tick is due: of the running or coming occurrence, after a tick the following one.
  const due = schedule.paused || schedule.ended ? '' : upcoming ? schedule.next : schedule.done ? schedule.nextDueOn ?? schedule.next : schedule.dueOn ?? schedule.current;
  return listRow(data, shown, 'routine', {
    due: schedule.done && !upcoming ? '' : due,
    dueToday, dueTime: routineTime(routine),
    meta: [intervalLabel(routine), date].filter(Boolean).join(' · ') + end,
    done: !upcoming && schedule.done,
    checkable: !upcoming && !schedule.ended && !schedule.paused && !schedule.skipped,
    extra: !upcoming && schedule.current ? (routine.times?.length && !schedule.paused && !schedule.skipped ? timeSlots(routine) : '') + milestoneSummary(routine, true) : '',
    showKind
  });
}
