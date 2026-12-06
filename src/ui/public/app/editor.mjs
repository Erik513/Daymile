/**
 * Dialog for creating and editing tasks, routines and goals.
 *
 * Every editor has the same shape: the title (with the "important" flag), the
 * essentials for that kind, categories, and then a list of folded options that
 * show their current value (e.g. "Off", "6000 steps") until opened.
 */
import { openWeightGoal } from '../../../model/goals.mjs';
import { exerciseValue, latestWeight, stepsProgress } from '../../../model/fitness.mjs';
import { DECIMAL_PATTERN, decimalInputValue, flag, formatDate, html, orderedWeekdays, parseDecimal, raw, unitLabel, weekdayName } from './format.mjs';
import { displayEntry, t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { change, store } from './store.mjs';
import { addLabel, fitnessSourceLabel, sortedCategories } from './views.mjs';
import { deleteWithUndo, notify } from './dialogs.mjs';

const dialog = document.querySelector('#editor');
const form = dialog.querySelector('form');
const fieldsContainer = dialog.querySelector('#editor-fields');
const errorText = dialog.querySelector('#editor-error');
let editing;

const optional = () => html` <span class="optional">${t('optional', 'optional')}</span>`;

const decimalInput = (name, value, extra = '') =>
  html`<input name="${name}" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${decimalInputValue(value)}"${raw(extra)}>`;

/** One folded option; its summary (right side) is filled in by `updateSummaries`. */
function optionRow(key, iconName, title, body, id = '') {
  return html`<details class="option" data-option="${key}"${raw(id ? ' id="' + id + '"' : '')}>
    <summary>${raw(icon(iconName))}<span class="option-title">${title}</span><span class="option-summary"></span></summary>
    <div class="option-body">${raw(body)}</div>
  </details>`;
}
const optionList = (rows) => html`<div class="option-list">${raw(rows.join(''))}</div>`;

function titleField(kind, entry) {
  const placeholder = { task: t('e.g. Plan the week', 'z. B. Woche planen'),
    routine: t('e.g. Water the plants', 'z. B. Pflanzen gießen'), goal: t('e.g. Read 12 books', 'z. B. 12 Bücher lesen'), event: t('e.g. Dentist', 'z. B. Zahnarzt') }[kind];
  return html`<div class="title-row">
    <label class="field">${t('Title', 'Titel')}<input name="title" required maxlength="110" placeholder="${placeholder}" value="${entry?.title ?? ''}"></label>
    <label class="flag-toggle" title="${t('Important', 'Wichtig')}"><input type="checkbox" name="important"${flag('checked', entry?.important)}><span>${raw(icon('flag'))}${t('Important', 'Wichtig')}</span></label>
  </div>`;
}

function categoryField(entry) {
  const chosen = entry?.categoryIds ?? [];
  const categories = sortedCategories(store.data);
  const chips = categories.map((category) => html`<label class="chip category-chip" data-color="${category.color ?? 'slate'}"><input type="checkbox" name="categoryIds" value="${category.id}"${flag('checked', chosen.includes(category.id))}><span><i class="dot"></i>${category.name}</span></label>`).join('');
  return html`<fieldset class="field"><legend>${t('Categories', 'Kategorien')}${raw(optional())}</legend>
    <div class="chips">${raw(chips)}${raw(categories.length ? html`<button type="button" class="chip-button" data-new-category>${raw(icon('plus'))}${t('New', 'Neu')}</button>` : '')}</div>
    <input name="newCategoryName" maxlength="48" placeholder="${t('New category, e.g. Health', 'Neue Kategorie, z. B. Gesundheit')}" aria-label="${t('New category name', 'Name der neuen Kategorie')}"${flag('hidden', categories.length)}>
  </fieldset>`;
}

function measurementOption(measurement, milestones = '', followSteps = '') {
  const off = !measurement;
  const number = (name, label, value) => html`<label class="field">${label}<input name="${name}" type="number" min="0.001" max="100000000" step="0.001" inputmode="decimal" value="${value}" required${flag('disabled', off)}></label>`;
  return optionRow('measurement', 'gauge', t('Track an amount', 'Menge erfassen'), html`
    <label class="switch"><input type="checkbox" name="trackQuantity"${flag('checked', measurement)}><span>${t('On', 'Aktiv')}</span></label>
    <p class="hint">${t('Log progress in portions, e.g. 2 L of water or 6000 steps. Use either this, several times or steps.', 'Fortschritt in Portionen erfassen, z. B. 2 l Wasser oder 6000 Schritte. Entweder Menge, mehrere Uhrzeiten oder Zwischenschritte.')}</p>
    <div id="measurement-fields" class="stack"${flag('hidden', off)}>
      <div class="grid-auto tight">
        ${raw(number('targetAmount', t('Target', 'Ziel'), (measurement?.target ?? 1000) / 1000))}
        ${raw(number('stepAmount', t('Step', 'Schritt'), (measurement?.step ?? 1000) / 1000))}
        <label class="field">${t('Unit', 'Einheit')}${raw(optional())}<input name="measurementUnit" maxlength="25" placeholder="${t('L, km, pages', 'l, km, Seiten')}" value="${measurement?.unit ?? ''}"${flag('disabled', off)}></label>
      </div>
      ${raw(followSteps)}
      ${raw(milestones)}
    </div>`);
}

/** A routine can take its daily amount from the steps of Fitness (and give it back); only one routine does. */
function followStepsField(entry) {
  const taken = store.data.routines.some((other) => other.id !== entry?.id && other.fitnessSource?.type === 'steps');
  if (taken) return html`<p class="hint">${t('Another routine already follows the steps from Fitness.', 'Eine andere Routine folgt schon den Schritten aus Fitness.')}</p>`;
  return html`<label class="switch"><input type="checkbox" name="followSteps"${flag('checked', entry?.fitnessSource?.type === 'steps')}><span>${t('Take the steps from Fitness', 'Schritte aus Fitness übernehmen')}</span></label>
    <p class="hint">${t('The steps you log in Fitness set this amount, and the amount you enter here is logged as steps.', 'Die Schritte aus Fitness setzen diese Menge, und die hier eingetragene Menge zählt als Schritte.')}</p>`;
}

const INTERVAL_CADENCES = ['days', 'weeks', 'months', 'years'];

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

function cadenceFields(entry) {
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
      <label class="field" id="routine-count">${t('Rhythm', 'Rhythmus')}
        <span class="input-unit"><span id="every-prefix">${everyPrefixWord(everyUnit(cadence))}</span><input name="every" type="number" min="1" max="365" inputmode="numeric" required value="${every}"><span id="every-unit">${everyUnitWord(everyUnit(cadence), every)}</span></span></label>
    </div>
    <fieldset class="field"${part('weekdays', cadence === 'weekdays')}><legend>${t('Weekdays', 'Wochentage')}</legend>
      <div class="chips">${raw(weekdayChips)}</div></fieldset>
    <fieldset class="field"${part('monthdays', cadence === 'monthdays')}><legend>${t('Days of the month', 'Tage im Monat')}</legend>
      <div class="chips month-days">${raw(dayChips)}</div>
      <span class="hint">${t('Days that a month does not have fall on its last day.', 'Tage, die ein Monat nicht hat, fallen auf seinen letzten Tag.')}</span></fieldset>
    <div class="grid-2"${part('monthweekday', cadence === 'monthweekday')}>
      <label class="field">${t('On the', 'Am')}<select name="monthNth"${flag('disabled', cadence !== 'monthweekday')}>${raw(nthOptions)}</select></label>
      <label class="field">${t('Weekday', 'Wochentag')}<select name="monthWeekdayDay"${flag('disabled', cadence !== 'monthweekday')}>${raw(weekdayOptions)}</select></label>
    </div>
    <p class="hint cadence-summary" id="cadence-summary" aria-live="polite"></p>
    <div class="grid-2"${part('interval', interval)}>
      <fieldset class="field"><legend>${t('Next date', 'Nächster Termin')}</legend>
        <div class="segmented choice-switch">
          ${raw(repeatChoice('fixed', t('Fixed rhythm', 'Fester Rhythmus'), !afterCompletion))}
          ${raw(repeatChoice('afterCompletion', t('After completion', 'Nach Erledigung'), afterCompletion))}
        </div></fieldset>
      <div class="field"${part('due', interval && !afterCompletion)}><label for="routine-due">${t('Due', 'Fällig')}</label>
        <select id="routine-due" name="due"${flag('disabled', !interval || afterCompletion)}>
          <option value="end"${flag('selected', due === 'end')}>${t('By the end of the period', 'Bis Ende des Zeitraums')}</option>
          <option value="start"${flag('selected', due === 'start')}>${t('On the date itself', 'Am Stichtag selbst')}</option>
        </select></div>
    </div>
    <p class="hint repeat-hint"${part('interval', interval)}>${t('“After completion” restarts the rhythm when you finish it, e.g. a filter every 14 days.', '„Nach Erledigung“ startet den Rhythmus neu, sobald du sie erledigst, z. B. Filter alle 14 Tage.')}</p>`;
}

/** Shows the fields that belong to the chosen cadence and repeat mode. */
function applyCadence() {
  const cadence = form.elements.cadence.value;
  const interval = INTERVAL_CADENCES.includes(cadence);
  const fixed = form.querySelector('input[name="repeat"][value="fixed"]').checked;
  const shown = { weekdays: cadence === 'weekdays', monthdays: cadence === 'monthdays', monthweekday: cadence === 'monthweekday',
    interval, due: interval && fixed };
  for (const element of dialog.querySelectorAll('[data-cadence-part]')) toggleFields(element, shown[element.dataset.cadencePart]);
  const every = form.elements.every;
  every.max = cadence === 'weekdays' ? 52 : ['monthdays', 'monthweekday'].includes(cadence) ? 12 : 365;
  updateEveryUnit();
}

function checklistRow(item) {
  return html`<div class="checklist-row">
    <input type="hidden" name="checklistId" value="${item?.id ?? ''}">
    <input name="checklistTitle" maxlength="110" required placeholder="${t('e.g. Start the washing machine', 'z. B. Waschmaschine anmachen')}" value="${item?.title ?? ''}" aria-label="${t('Step', 'Zwischenschritt')}">
    <button type="button" class="icon-button move" data-move-checklist="-1" aria-label="${t('Move up', 'Nach oben')}" title="${t('Move up', 'Nach oben')}">${raw(icon('up'))}</button>
    <button type="button" class="icon-button move" data-move-checklist="1" aria-label="${t('Move down', 'Nach unten')}" title="${t('Move down', 'Nach unten')}">${raw(icon('down'))}</button>
    <button type="button" class="icon-button" data-remove-checklist aria-label="${t('Remove step', 'Zwischenschritt entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

/**
 * Steps of a task (stored as `checklist`): what has to happen first, right below the date so it is
 * found at once. The task itself is still ticked on its own.
 */
/** The first step cannot go up, the last one not down. */
function updateStepMoves() {
  const rows = [...dialog.querySelectorAll('.checklist-row')];
  rows.forEach((row, index) => {
    row.querySelector('[data-move-checklist="-1"]').disabled = index === 0;
    row.querySelector('[data-move-checklist="1"]').disabled = index === rows.length - 1;
  });
}

function stepsField(entry, kind) {
  const items = entry?.checklist ?? [];
  const hint = kind === 'routine' ?
    t('What has to happen first. They start unticked every time; you tick off the routine itself as usual.', 'Was vorher zu erledigen ist. Sie starten jedes Mal neu; die Routine selbst hakst du wie gewohnt ab.') :
    t('What has to happen first. You tick off the task itself as usual.', 'Was vorher zu erledigen ist. Die Aufgabe selbst hakst du wie gewohnt ab.');
  return html`<fieldset class="field steps-field"><legend>${t('Steps', 'Zwischenschritte')}${raw(optional())}</legend>
    <div class="checklist-rows">${raw(items.map(checklistRow).join(''))}</div>
    <button type="button" class="add-row" data-add-checklist>${raw(icon('plus'))}${t('Add step', 'Zwischenschritt hinzufügen')}</button>
    <span class="hint">${hint}</span>
  </fieldset>`;
}

function timeRow(time) {
  return html`<div class="time-row">
    <input name="timeOfDay" type="time" required value="${time ?? ''}" aria-label="${t('Time of day', 'Uhrzeit')}">
    <button type="button" class="icon-button" data-remove-time aria-label="${t('Remove time', 'Uhrzeit entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function timesOption(entry) {
  const times = entry?.times ?? [];
  return optionRow('times', 'clock', t('Several times a day', 'Mehrmals am Tag'), html`
    <p class="hint">${t('Tick each time separately, e.g. pills at 08:00 and 20:00. Done once all are ticked.', 'Jede Uhrzeit wird einzeln abgehakt, z. B. Tabletten um 08:00 und 20:00. Erledigt, wenn alle abgehakt sind.')}</p>
    <div class="time-rows">${raw(times.map(timeRow).join(''))}</div>
    <button type="button" class="add-row" data-add-time>${raw(icon('plus'))}${t('Add time', 'Uhrzeit hinzufügen')}</button>`);
}

function pauseRow(pause) {
  return html`<div class="pause-row">
    <label class="field">${t('From', 'Von')}<input name="pauseFrom" type="date" required value="${pause?.from ?? store.data.today}"></label>
    <label class="field">${t('To', 'Bis')}<input name="pauseTo" type="date" required value="${pause?.to ?? ''}"></label>
    <button type="button" class="icon-button" data-remove-pause aria-label="${t('Remove pause', 'Pause entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function pauseOption(entry) {
  const pauses = entry?.pauses ?? [];
  return optionRow('pauses', 'pause', t('Pauses & vacations', 'Pausen & Urlaub'), html`
    <p class="hint">${t('Nothing is due while paused, and streaks continue afterwards.', 'Während einer Pause ist nichts fällig, Serien laufen danach weiter.')}</p>
    <div class="pause-rows">${raw(pauses.map(pauseRow).join(''))}</div>
    <button type="button" class="add-row" data-add-pause>${raw(icon('plus'))}${t('Add pause', 'Pause hinzufügen')}</button>`);
}

/**
 * The levels of an entry as they are entered: the value that applies now (shown as the target) and the others,
 * easier or harder, from easy to hard. `final` is the stored final target (the hardest level).
 */
function levelsOf(entry, final) {
  const milestones = entry?.milestones ?? [];
  const all = [...milestones.map(({ target }) => target), final];
  const open = milestones.findIndex(({ reachedOn }) => !reachedOn);
  const current = open < 0 ? all.length - 1 : open;
  return { current: all[current], others: all.filter((_, index) => index !== current), days: milestones.find(({ days }) => days)?.days ?? 0 };
}

/** One more value to switch to: higher or lower than the target, in any order. */
function milestoneRow(value) {
  return html`<div class="milestone-row">
    <label class="field">${t('Value', 'Wert')}${raw(decimalInput('milestoneTarget', value, ' required'))}</label>
    <button type="button" class="icon-button" data-remove-milestone aria-label="${t('Remove level', 'Stufe entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function milestoneBody(levels, routine) {
  return html`<p class="hint">${routine ?
      t('More amounts to switch to later: higher ones to raise, lower ones to step back, e.g. 8000 and 12000 around a target of 10000. The target above applies now; on the entry, one tap switches to the next level or back.',
        'Weitere Mengen zum späteren Wechseln: höhere zum Steigern, niedrigere zum Zurückstellen, z. B. 8000 und 12000 bei einem Ziel von 10000. Das Ziel oben gilt jetzt; am Eintrag wechselst du mit einem Tipp zur nächsten Stufe oder zurück.') :
      t('More values to switch to later: harder ones to raise the goal, easier ones to step back (with “Decrease”, harder means lower, e.g. 1400 kcal after 1500). The target applies now; on the goal, one tap switches to the next level or back.',
        'Weitere Werte zum späteren Wechseln: schwerere zum Steigern, leichtere zum Zurückstellen (bei „Senken“ ist schwerer niedriger, z. B. 1400 kcal nach 1500). Der Zielwert gilt jetzt; am Ziel wechselst du mit einem Tipp zur nächsten Stufe oder zurück.')}</p>
    <div class="milestone-rows">${raw(levels.others.map(milestoneRow).join(''))}</div>
    <button type="button" class="add-row" data-add-milestone>${raw(icon('plus'))}${t('Add level', 'Stufe hinzufügen')}</button>
    <label class="field">${routine ? t('Raise by itself after … in a row', 'Selbst steigern nach … in Folge') : t('Raise by itself after … days in a row', 'Selbst steigern nach … Tagen in Folge')}${raw(optional())}
      <input name="levelDays" type="number" min="1" max="365" step="1" inputmode="numeric" value="${levels.days || ''}" placeholder="${t('only by hand', 'nur von Hand')}"></label>`;
}

/** Routine levels live inside "Track an amount", as a small sub-section. */
const routineMilestones = (levels) => html`<fieldset class="field sub-section"><legend>${t('Levels', 'Stufen')}${raw(optional())}</legend>${raw(milestoneBody(levels, true))}</fieldset>`;

function linkedRoutineOption(entry) {
  const routines = store.data.routines.filter((routine) => routine.measurement);
  const options = routines.map((routine) => html`<option value="${routine.id}"${flag('selected', routine.id === entry?.linkedRoutineId)}>${displayEntry(routine).title + (routine.measurement.unit ? ' (' + routine.measurement.unit + ')' : '')}</option>`).join('');
  const option = optionRow('link', 'routine', t('Progress from a routine', 'Fortschritt aus Routine'), html`
    <select name="linkedRoutineId" aria-label="${t('Routine', 'Routine')}"${flag('disabled', !routines.length || entry?.direction === 'decrease')}>
      <option value="">${routines.length ? t('Enter progress myself', 'Fortschritt selbst eintragen') : t('No routine tracks an amount yet', 'Noch keine Routine erfasst eine Menge')}</option>${raw(options)}
    </select>
    <p class="hint">${t('Every amount you log on the routine is added to this goal, e.g. km run toward 100 km.', 'Jede bei der Routine eingetragene Menge zählt auf dieses Ziel, z. B. gelaufene km auf 100 km.')}</p>`, 'goal-link');
  return entry?.direction === 'decrease' ? option.replace('<details ', '<details hidden ') : option;
}

/** The fitness values a goal can follow: the body weight and every exercise of the training plans. */
function fitnessSources(current, goalId) {
  const exercises = store.data.fitness.plans.flatMap((plan) => plan.days.flatMap((day) => day.exercises));
  // Only one open goal can follow the body weight; the option stays for the goal that already does.
  const weightTaken = current?.type !== 'bodyweight' && Boolean(openWeightGoal(store.data.goals, goalId));
  const sources = [...(weightTaken ? [] : [{ source: { type: 'bodyweight' }, label: t('Body weight', 'Körpergewicht') }]),
    { source: { type: 'steps', metric: 'total' }, label: t('Steps (total)', 'Schritte (Summe)') },
    { source: { type: 'steps', metric: 'best' }, label: t('Steps (best day)', 'Schritte (bester Tag)') },
    ...exercises.map((exercise) => ({ source: { type: 'exercise', id: exercise.id, metric: exercise.weight > 0 ? 'weight' : 'reps' },
      label: exercise.name + ' (' + (exercise.weight > 0 ? t('weight', 'Gewicht') : exercise.unit === 'seconds' ? t('seconds', 'Sekunden') : t('repetitions', 'Wiederholungen')) + ')' }))];
  const same = ({ source }) => source.type === current?.type && source.id === current?.id && (source.type !== 'steps' || source.metric === current?.metric);
  if (current && !sources.some(same)) sources.push({ source: current, label: fitnessSourceLabel(store.data, current) });
  return { sources, same };
}

/** Lets a goal follow the body weight or an exercise from Fitness. */
function fitnessOption(entry) {
  const { sources, same } = fitnessSources(entry?.fitnessSource, entry?.id);
  const options = sources.map((item) => html`<option value="${JSON.stringify(item.source)}"${flag('selected', same(item))}>${item.label}</option>`).join('');
  return optionRow('fitness', 'dumbbell', t('Progress from Fitness', 'Fortschritt aus Fitness'), html`
    <select name="fitnessSource" aria-label="${t('Fitness value', 'Fitness-Wert')}"><option value="">${t('Enter progress myself', 'Fortschritt selbst eintragen')}</option>${raw(options)}</select>
    <p class="hint">${t('The goal follows every new value of your body weight or an exercise. Choosing one replaces the current value.', 'Das Ziel folgt jedem neuen Wert deines Körpergewichts oder einer Übung. Die Auswahl ersetzt den aktuellen Stand.')}</p>`, 'goal-fitness');
}

/** New entries can start from a saved template. */
function templatePicker(kind) {
  const templates = (store.data.templates ?? []).filter((template) => template.kind === kind);
  if (editing.entry || !templates.length) return '';
  const options = templates.map((template) => html`<option value="${template.id}"${flag('selected', template.id === editing.templateId)}>${template.name}</option>`).join('');
  return html`<label class="field template-picker">${raw(icon('bookmark'))}<span>${t('Start from a template', 'Mit einer Vorlage starten')}</span>
    <select id="template-picker"><option value="">${t('Empty', 'Leer')}</option>${raw(options)}</select></label>`;
}

/** The starting values of a template: its settings, dated from today. */
function templateValues(template) {
  const values = structuredClone(template.entry);
  const existing = new Set(store.data.categories.map(({ id }) => id));
  values.categoryIds = (values.categoryIds ?? []).filter((id) => existing.has(id));
  if (template.kind === 'routine') values.start = store.data.today;
  return values;
}

function goalValueFields(entry) {
  const decreasing = entry?.direction === 'decrease';
  return html`<div class="grid-auto tight">
      <label class="field">${t('Current value', 'Aktueller Stand')}${raw(decimalInput('progress', entry?.progress ?? 0, ' required'))}</label>
      <label class="field">${t('Target', 'Zielwert')}${raw(decimalInput('target', entry ? levelsOf(entry, entry.target).current : 1, ' required'))}</label>
      <label class="field">${t('Unit', 'Einheit')}${raw(optional())}<input name="unit" maxlength="25" placeholder="${t('books, km', 'Bücher, km')}" value="${entry?.unit ?? ''}"></label>
    </div>
    <div class="grid-auto tight">
      <div class="field"><label for="goal-direction">${t('Direction', 'Richtung')}</label>
        <select id="goal-direction" name="direction"><option value="increase">${t('Increase', 'Steigern')}</option>
          <option value="decrease"${flag('selected', decreasing)}>${t('Decrease', 'Senken')}</option></select></div>
      <label class="field">${t('Step for + / −', 'Schritt für + / −')}${raw(decimalInput('step', entry?.step ?? 1, ' required'))}</label>
      <label class="field" id="goal-baseline"${raw(decreasing ? '' : ' hidden')}>${t('Starting value', 'Startwert')}${raw(optional())}
        ${raw(decimalInput('startValue', entry?.startValue, decreasing ? '' : ' disabled'))}</label>
    </div>`;
}

function dueFields(kind, entry) {
  const date = entry?.date ?? (kind === 'task' ? store.data.today : '');
  return html`<div class="grid-auto">
      <label class="field">${kind === 'goal' ? t('Target date', 'Zieldatum') : t('Due date', 'Fällig am')}${raw(optional())}
        <input name="date" type="date" value="${date}"></label>
      <label class="field">${t('Time', 'Uhrzeit')}${raw(optional())}
        <input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"${flag('disabled', !date)}></label>
    </div>`;
}

/**
 * When a goal runs: start and target date side by side, right below the title. The times are
 * rarely needed and fold away below.
 */
function goalPeriodFields(entry) {
  const start = entry ? entry.start ?? '' : store.data.today;
  return html`<div class="grid-2">
      <label class="field">${t('Start', 'Start')}<input name="start" type="date" value="${start}"></label>
      <label class="field">${t('End (target date)', 'Ende (Zieldatum)')}${raw(optional())}<input name="date" type="date" min="${start}" value="${entry?.date ?? ''}"></label>
    </div>`;
}

function goalTimesOption(entry) {
  return optionRow('goaltimes', 'clock', t('Times', 'Uhrzeiten'), html`<div class="grid-2">
      <label class="field">${t('Start time', 'Startzeit')}${raw(optional())}<input name="startTime" type="time" value="${entry?.startTime ?? ''}"${flag('disabled', !(entry ? entry.start : store.data.today))}></label>
      <label class="field">${t('Target time', 'Zielzeit')}${raw(optional())}<input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"${flag('disabled', !entry?.date)}></label>
    </div>`);
}

function startOption(entry) {
  const start = entry ? entry.start ?? '' : store.data.today;
  return optionRow('start', 'calendar', t('Due soon from', 'Bald fällig ab'), html`
    <p class="hint">${t('From this day the entry is shown under “Due soon”, before the day it is due.', 'Ab diesem Tag steht der Eintrag unter „Bald fällig“, noch vor dem Tag, an dem er fällig ist.')}</p>
    <div class="grid-2">
      <label class="field">${t('Date', 'Datum')}<input name="start" type="date" value="${start}"></label>
      <label class="field">${t('Time', 'Uhrzeit')}${raw(optional())}<input name="startTime" type="time" value="${entry?.startTime ?? ''}"${flag('disabled', !start)}></label>
    </div>`);
}

function routineDateFields(entry) {
  const start = entry?.start ?? store.data.today;
  return html`<div class="grid-auto">
      <label class="field">${t('Starts', 'Beginnt am')}<input name="start" type="date" required value="${start}"></label>
      <label class="field">${t('Ends', 'Endet am')}${raw(optional())}<input name="end" type="date" min="${start}" value="${entry?.end ?? ''}"></label>
      <label class="field" title="${t('Applies on the day each date is due.', 'Gilt am Tag, an dem der Termin fällig ist.')}">${t('Time', 'Uhrzeit')}${raw(optional())}
        <input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"></label>
    </div>`;
}

/** From when to when the day of this entry runs: planner day, calendar day, or one end at midnight. */
function dayWindowOption(entry) {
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

/** When an event takes place: the day, all day or from–to, optionally until a later day, and how it repeats. */
function eventDateFields(entry) {
  const allDay = !entry?.startTime;
  const date = entry?.date ?? store.data.today;
  const repeat = (value, label) => html`<option value="${value}"${flag('selected', (entry?.recurrence ?? '') === value)}>${label}</option>`;
  return html`<div class="grid-auto">
      <label class="field">${t('Date', 'Datum')}<input name="date" type="date" required value="${date}"></label>
      <label class="field">${t('Ends', 'Endet am')}${raw(optional())}<input name="endDate" type="date" min="${date}" value="${entry?.endDate ?? ''}"></label>
      <label class="field">${t('Repeat', 'Wiederholung')}<select name="recurrence">${raw(repeat('', t('Never', 'Nie')) + repeat('weekly', t('Every week', 'Jede Woche')) + repeat('monthly', t('Every month', 'Jeden Monat')) + repeat('yearly', t('Every year', 'Jedes Jahr')))}</select></label>
    </div>
    <label class="switch"><input type="checkbox" name="allDay"${flag('checked', allDay)}><span>${t('All day', 'Ganztägig')}</span></label>
    <div class="grid-auto" id="event-times"${flag('hidden', allDay)}>
      <label class="field">${t('From', 'Von')}<input name="startTime" type="time" required value="${entry?.startTime ?? ''}"${flag('disabled', allDay)}></label>
      <label class="field">${t('To', 'Bis')}${raw(optional())}<input name="endTime" type="time" value="${entry?.endTime ?? ''}"${flag('disabled', allDay)}></label>
    </div>
    <label class="field">${t('Place', 'Ort')}${raw(optional())}<input name="location" maxlength="110" placeholder="${t('e.g. Main Street 5', 'z. B. Hauptstraße 5')}" value="${entry?.location ?? ''}"></label>`;
}

const notesOption = (entry) => optionRow('notes', 'note', t('Notes', 'Notizen'),
  html`<textarea name="notes" maxlength="1000" rows="3" aria-label="${t('Notes', 'Notizen')}">${entry?.notes ?? ''}</textarea>`);

/** "Track an amount" of a routine: its target is the level that applies now, the other levels below it. */
function routineMeasurement(entry) {
  const levels = levelsOf(entry, (entry?.measurement?.target ?? 1000) / 1000);
  const measurement = entry?.measurement && { ...entry.measurement, target: levels.current * 1000 };
  return measurementOption(measurement, routineMilestones(levels), followStepsField(entry));
}

function fieldsFor(kind, entry) {
  const head = templatePicker(kind) + titleField(kind, entry);
  const category = categoryField(entry);
  if (kind === 'routine') {
    return head + cadenceFields(entry) + routineDateFields(entry) + stepsField(entry, kind) + category +
      optionList([timesOption(entry), routineMeasurement(entry), pauseOption(entry), dayWindowOption(entry), notesOption(entry)].filter(Boolean));
  }
  if (kind === 'event') return head + eventDateFields(entry) + category + optionList([notesOption(entry)]);
  if (kind === 'task') {
    return head + dueFields(kind, entry) + stepsField(entry, kind) + category +
      optionList([startOption(entry), measurementOption(entry?.measurement), dayWindowOption(entry), notesOption(entry)].filter(Boolean));
  }
  return head + goalPeriodFields(entry) + goalValueFields(entry) + category +
    optionList([fitnessOption(entry), linkedRoutineOption(entry), optionRow('milestones', 'goal', t('Levels', 'Stufen'), milestoneBody(levelsOf(entry, entry?.target ?? 1), false)), goalTimesOption(entry), notesOption(entry)]);
}

/** Short current value of each option, shown while it is folded. */
const SUMMARIES = {
  daywindow: () => form.elements.dayWindow?.selectedOptions[0]?.textContent ?? '',
  times: () => list(form.querySelectorAll('[name="timeOfDay"]'), (input) => input.value) || t('Off', 'Aus'),
  measurement: () => form.elements.trackQuantity?.checked ?
    [form.elements.targetAmount.value, form.elements.measurementUnit.value].filter(Boolean).join(' ') : t('Off', 'Aus'),
  pauses: () => count(form.querySelectorAll('[name="pauseFrom"]').length, t('pause', 'Pause'), t('pauses', 'Pausen')),
  milestones: () => count(form.querySelectorAll('[name="milestoneTarget"]').length, t('level', 'Stufe'), t('levels', 'Stufen')),
  goaltimes: () => [form.elements.startTime?.value, form.elements.dueTime?.value].some(Boolean) ?
    (form.elements.startTime.value || '–') + ' → ' + (form.elements.dueTime.value || '–') : t('None', 'Keine'),
  start: () => form.elements.start?.value ? formatDate(form.elements.start.value) + (form.elements.startTime.value ? ' ' + form.elements.startTime.value : '') : t('None', 'Keins'),
  fitness: () => form.elements.fitnessSource?.value ? fitnessSourceLabel(store.data, JSON.parse(form.elements.fitnessSource.value)) : t('Myself', 'Selbst eintragen'),
  link: () => form.elements.linkedRoutineId?.value ? form.elements.linkedRoutineId.selectedOptions[0].textContent : t('Myself', 'Selbst eintragen'),
  notes: () => form.elements.notes?.value.trim() || t('None', 'Keine')
};
const list = (inputs, value) => [...inputs].map(value).filter(Boolean).join(', ');
const count = (number, one, many) => number ? number + ' ' + (number === 1 ? one : many) : t('None', 'Keine');

function updateSummaries() {
  updateRhythm();
  for (const option of dialog.querySelectorAll('details.option')) {
    const summary = SUMMARIES[option.dataset.option]?.() ?? '';
    const element = option.querySelector('.option-summary');
    element.textContent = summary;
    element.classList.toggle('is-off', [t('Off', 'Aus'), t('None', 'Keine'), t('None', 'Keins'), t('Myself', 'Selbst eintragen')].includes(summary));
  }
}

/**
 * Opens the editor. `entry` edits an existing entry; without one the editor creates a new entry,
 * optionally starting from `prefill` (values of a template or from Fitness) and `templateId`.
 */
export function openEditor(kind, entry, prefill, templateId) {
  editing = { kind, entry, templateId };
  const titles = { task: t('Edit task', 'Aufgabe bearbeiten'), routine: t('Edit routine', 'Routine bearbeiten'), goal: t('Edit goal', 'Ziel bearbeiten'), event: t('Edit event', 'Termin bearbeiten') };
  dialog.querySelector('#editor-title').textContent = entry ? titles[kind] : addLabel(kind);
  dialog.dataset.kind = kind;
  errorText.hidden = true;
  dialog.querySelector('#delete-entry').hidden = !entry;
  fieldsContainer.innerHTML = fieldsFor(kind, displayEntry(entry) ?? prefill);
  updateSummaries();
  updateStepMoves();
  if (!dialog.open) dialog.showModal();
  // Only a new entry opens the keyboard; editing an existing one does not.
  if (entry) document.activeElement?.blur?.();
  else form.elements.title.focus();
}

function toggleFields(container, enabled) {
  container.hidden = !enabled;
  for (const input of container.querySelectorAll('input, select')) input.disabled = !enabled;
}

const changeHandlers = {
  direction(target) {
    toggleFields(dialog.querySelector('#goal-baseline'), target.value === 'decrease');
    const link = dialog.querySelector('#goal-link');
    toggleFields(link, target.value !== 'decrease');
    if (target.value === 'decrease') link.querySelector('select').value = '';
  },
  fitnessSource(target) {
    if (!target.value) return;
    const source = JSON.parse(target.value);
    // A goal follows a routine or a fitness value, not both; start from the current value.
    if (form.elements.linkedRoutineId) form.elements.linkedRoutineId.value = '';
    const { fitness } = store.data;
    const exercise = source.type === 'exercise' && fitness.plans.flatMap((plan) => plan.days.flatMap((day) => day.exercises)).find(({ id }) => id === source.id);
    const value = source.type === 'bodyweight' ? latestWeight(fitness.weights)?.weight : source.type === 'steps' ? stepsProgress(fitness.steps, source.metric) : exercise && exerciseValue(exercise);
    if (value !== undefined) form.elements.progress.value = decimalInputValue(value);
    if (!form.elements.unit.value) form.elements.unit.value = source.type === 'bodyweight' ? 'kg' : source.type === 'steps' ? t('steps', 'Schritte') : source.metric === 'weight' ? 'kg' : '';
  },
  linkedRoutineId(target) {
    if (target.value && form.elements.fitnessSource) form.elements.fitnessSource.value = '';
    // Take over the routine unit when the goal has none yet.
    const routine = store.data.routines.find(({ id }) => id === target.value);
    if (routine?.measurement?.unit && !form.elements.unit.value) form.elements.unit.value = routine.measurement.unit;
  },
  every(target) {
    if (!target.value || target.valueAsNumber < 1) target.value = '1';
    updateEveryUnit();
  },
  cadence: () => applyCadence(),
  repeat: () => applyCadence(),
  trackQuantity(target) { toggleFields(dialog.querySelector('#measurement-fields'), target.checked); },
  start(target) {
    const end = form.elements.end;
    if (end) end.min = target.value;
    if (form.elements.startTime) form.elements.startTime.disabled = !target.value;
    if (editing.kind === 'goal' && form.elements.date) form.elements.date.min = target.value;
  },
  date(target) {
    if (form.elements.dueTime) form.elements.dueTime.disabled = !target.value;
    if (form.elements.endDate) form.elements.endDate.min = target.value;
  },
  allDay(target) { toggleFields(dialog.querySelector('#event-times'), !target.checked); }
};

function updateEveryUnit() {
  const label = dialog.querySelector('#every-unit');
  if (!label) return;
  const unit = everyUnit(form.elements.cadence.value);
  label.textContent = everyUnitWord(unit, form.elements.every.valueAsNumber);
  dialog.querySelector('#every-prefix').textContent = everyPrefixWord(unit);
}

/** The sentence below the repeat fields, e.g. "→ Every 2nd week on Tuesday and Thursday". */
function updateRhythm() {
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

dialog.addEventListener('input', (event) => {
  if (event.target.name === 'every') updateEveryUnit();
  updateSummaries();
  updateStepMoves();
});

// A required field inside a folded option: open it so the browser can point at the problem.
form.addEventListener('invalid', (event) => { event.target.closest('details')?.setAttribute('open', ''); }, true);

dialog.addEventListener('change', (event) => {
  if (event.target.id === 'template-picker') {
    const template = (store.data.templates ?? []).find(({ id }) => id === event.target.value);
    openEditor(editing.kind, undefined, template && templateValues(template), template?.id);
    return;
  }
  changeHandlers[event.target.name]?.(event.target);
  updateSummaries();
  updateStepMoves();
});

dialog.addEventListener('click', (event) => {
  // Adding or removing rows changes the option summaries.
  queueMicrotask(updateSummaries);
  const newCategory = event.target.closest('[data-new-category]');
  if (newCategory) {
    newCategory.hidden = true;
    form.elements.newCategoryName.hidden = false;
    form.elements.newCategoryName.focus();
    return;
  }
  if (event.target.closest('[data-add-milestone]')) {
    const rows = dialog.querySelector('.milestone-rows');
    rows.insertAdjacentHTML('beforeend', milestoneRow(undefined));
    rows.lastElementChild.querySelector('input').focus();
    return;
  }
  if (event.target.closest('[data-add-time]')) {
    const rows = dialog.querySelector('.time-rows');
    rows.insertAdjacentHTML('beforeend', timeRow());
    rows.lastElementChild.querySelector('input').focus();
    return;
  }
  const removeTime = event.target.closest('[data-remove-time]');
  if (removeTime) {
    removeTime.closest('.time-row').remove();
    dialog.querySelector('[data-add-time]').focus();
    return;
  }
  const moveItem = event.target.closest('[data-move-checklist]');
  if (moveItem) {
    // The order of the rows is the order that is saved.
    const row = moveItem.closest('.checklist-row');
    const other = moveItem.dataset.moveChecklist === '-1' ? row.previousElementSibling : row.nextElementSibling;
    if (other) other.insertAdjacentElement(moveItem.dataset.moveChecklist === '-1' ? 'beforebegin' : 'afterend', row);
    updateStepMoves();
    // Sorting stays with the arrows, never in the text: at the top or bottom the other arrow of the row takes the focus.
    (moveItem.disabled ? row.querySelector('[data-move-checklist]:not(:disabled)') : moveItem)?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest('[data-add-checklist]')) {
    const rows = dialog.querySelector('.checklist-rows');
    rows.insertAdjacentHTML('beforeend', checklistRow());
    updateStepMoves();
    rows.lastElementChild.querySelector('[name="checklistTitle"]').focus();
    return;
  }
  const removeItem = event.target.closest('[data-remove-checklist]');
  if (removeItem) {
    removeItem.closest('.checklist-row').remove();
    updateStepMoves();
    dialog.querySelector('[data-add-checklist]').focus();
    return;
  }
  if (event.target.closest('[data-add-pause]')) {
    const rows = dialog.querySelector('.pause-rows');
    rows.insertAdjacentHTML('beforeend', pauseRow());
    rows.lastElementChild.querySelector('[name="pauseTo"]').focus();
    return;
  }
  const removePause = event.target.closest('[data-remove-pause]');
  if (removePause) {
    removePause.closest('.pause-row').remove();
    dialog.querySelector('[data-add-pause]').focus();
    return;
  }
  const remove = event.target.closest('[data-remove-milestone]');
  if (remove) {
    remove.closest('.milestone-row').remove();
    dialog.querySelector('[data-add-milestone]').focus();
  }
});

/** Converts the form into the `fields` object expected by the planner `save` command. */
function readFields(kind) {
  const formData = new FormData(form);
  const fields = Object.fromEntries(formData);
  if (kind === 'routine') {
    const { cadence } = fields;
    const interval = INTERVAL_CADENCES.includes(cadence);
    fields.unit = interval ? cadence : cadence === 'weekdays' ? 'days' : 'months';
    fields.weekdays = cadence === 'weekdays' ? formData.getAll('weekdays').map(Number) : null;
    fields.monthDays = cadence === 'monthdays' ? formData.getAll('monthDays').map(Number) : null;
    fields.monthWeekday = cadence === 'monthweekday' ? { nth: Number(fields.monthNth), weekday: Number(fields.monthWeekdayDay) } : null;
    fields.repeat = interval ? (fields.repeat || 'fixed') : 'fixed';
    fields.due = interval && fields.repeat === 'fixed' ? (fields.due || 'end') : 'end';
    for (const key of ['monthNth', 'monthWeekdayDay']) delete fields[key];
    fields.times = formData.getAll('timeOfDay').filter(Boolean);
    delete fields.timeOfDay;
    const pauseTo = formData.getAll('pauseTo');
    fields.pauses = formData.getAll('pauseFrom').map((from, index) => ({ from, to: pauseTo[index] }));
    delete fields.pauseFrom;
    delete fields.pauseTo;
    fields.every = fields.every || 1;
    delete fields.cadence;
  }
  fields.important = formData.has('important');
  if (kind === 'event') fields.allDay = formData.has('allDay');
  if (kind === 'goal' && form.elements.fitnessSource) fields.fitnessSource = formData.get('fitnessSource') ? JSON.parse(formData.get('fitnessSource')) : null;
  if (kind === 'goal') fields.linkedRoutineId = formData.get('linkedRoutineId') ?? '';
  if (kind === 'task' || kind === 'routine') {
    const ids = formData.getAll('checklistId');
    fields.checklist = formData.getAll('checklistTitle').map((title, index) => ids[index] ? { id: ids[index], title } : { title });
    delete fields.checklistId;
    delete fields.checklistTitle;
  }
  if (kind === 'task' || kind === 'routine') {
    const { trackQuantity, targetAmount, stepAmount, measurementUnit } = fields;
    fields.measurement = trackQuantity ? { target: Number(targetAmount), step: Number(stepAmount), unit: measurementUnit } : null;
    for (const key of ['trackQuantity', 'targetAmount', 'stepAmount', 'measurementUnit']) delete fields[key];
  }
  if (kind === 'task' || kind === 'routine') {
    fields.dayWindow = fields.dayWindow ?? '';
  }
  if (kind === 'routine') {
    fields.fitnessSource = fields.followSteps && fields.measurement ? { type: 'steps' } : null;
    delete fields.followSteps;
  }
  if (kind === 'goal' || (kind === 'routine' && fields.measurement)) {
    // The target is the level that applies now; the model sorts the levels and keeps the hardest as the final target.
    fields.levels = formData.getAll('milestoneTarget').map(parseDecimal);
    fields.levelDays = Number(fields.levelDays || 0);
  }
  delete fields.milestoneTarget;
  if (!Object.hasOwn(fields, 'levels')) delete fields.levelDays;
  fields.categoryIds = formData.getAll('categoryIds');
  if (!fields.newCategoryName?.trim()) delete fields.newCategoryName;
  for (const key of ['every', 'target', 'progress', 'startValue', 'step']) {
    if (Object.hasOwn(fields, key) && fields[key] !== '') fields[key] = parseDecimal(fields[key]);
  }
  return fields;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  const { kind, entry } = editing;
  errorText.hidden = true;
  submit.disabled = true;
  try {
    if (await change({ action: 'save', kind, id: entry?.id, fields: readFields(kind) })) {
      dialog.close();
      notify(t('Saved', 'Gespeichert'));
    }
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

dialog.querySelector('#delete-entry').addEventListener('click', async () => {
  const { kind, entry } = editing;
  try {
    if (await deleteWithUndo(kind, entry, displayEntry(entry).title)) dialog.close();
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
  }
});
