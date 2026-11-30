/** Dialog for creating and editing tasks, routines and goals. */
import { decimalInputValue, html, orderedWeekdays, parseDecimal, raw, unitLabel, weekdayName } from './format.mjs';
import { displayEntry, t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { preferences } from './preferences.mjs';
import { change, store } from './store.mjs';
import { addLabel, sortedCategories } from './views.mjs';
import { confirmAction, notify } from './dialogs.mjs';

const dialog = document.querySelector('#editor');
const form = dialog.querySelector('form');
const fieldsContainer = dialog.querySelector('#editor-fields');
const errorText = dialog.querySelector('#editor-error');
let editing;

const optional = () => html` <span class="optional">${t('optional', 'optional')}</span>`;
const selected = (condition) => raw(condition ? ' selected' : '');
const checked = (condition) => raw(condition ? ' checked' : '');
const disabled = (condition) => raw(condition ? ' disabled' : '');

const decimalInput = (name, value, extra = '') =>
  html`<input name="${name}" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="${decimalInputValue(value)}"${raw(extra)}>`;

function categoryField(entry) {
  const options = sortedCategories(store.data).map((category) =>
    html`<option value="${category.id}"${selected(category.id === entry?.categoryId)}>${category.name}</option>`).join('');
  return html`<div class="field"><label for="editor-category">${t('Category', 'Kategorie')}</label>
    <select id="editor-category" name="categoryId"><option value="">${t('No category', 'Keine Kategorie')}</option>${raw(options)}
      <option value="new">${t('New category …', 'Neue Kategorie …')}</option></select></div>
    <label class="field" id="new-category-field" hidden>${t('New category name', 'Name der neuen Kategorie')}
      <input name="newCategoryName" maxlength="48" disabled></label>`;
}

function measurementFields(measurement, milestones = '') {
  const off = !measurement;
  const number = (name, label, value) => html`<label class="field">${label}<input name="${name}" type="number" min="0.001" max="100000" step="0.001" inputmode="decimal" value="${value}" required${disabled(off)}></label>`;
  return html`<fieldset class="panel">
    <label class="switch"><input type="checkbox" name="trackQuantity"${checked(measurement)}><span>${t('Track an amount', 'Menge erfassen')}</span></label>
    <p class="hint">${t('Log progress in portions, e.g. 2 L of water or 30 pages.', 'Fortschritt in Portionen erfassen, z. B. 2 l Wasser oder 30 Seiten.')}</p>
    <div id="measurement-fields" class="stack"${raw(off ? ' hidden' : '')}>
      <div class="grid-3">
        ${raw(number('targetAmount', t('Target', 'Ziel'), (measurement?.target ?? 1000) / 1000))}
        ${raw(number('stepAmount', t('Step', 'Schritt'), (measurement?.step ?? 1000) / 1000))}
        <label class="field">${t('Unit', 'Einheit')}${raw(optional())}<input name="measurementUnit" maxlength="25" placeholder="${t('L, km, pages', 'l, km, Seiten')}" value="${measurement?.unit ?? ''}"${disabled(off)}></label>
      </div>
      ${raw(milestones)}
    </div>
  </fieldset>`;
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
const everyUnit = (cadence) => INTERVAL_CADENCES.includes(cadence) ? cadence : cadence === 'weekdays' ? 'weeks' : 'months';

function cadenceFields(entry) {
  const cadence = cadenceOf(entry);
  const interval = INTERVAL_CADENCES.includes(cadence);
  const every = entry?.every ?? 1;
  const part = (name, shown) => raw(' data-cadence-part="' + name + '"' + (shown ? '' : ' hidden'));
  const option = (value, label) => html`<option value="${value}"${selected(cadence === value)}>${label}</option>`;
  const weekdayChips = orderedWeekdays(preferences().weekStart).map((day) => html`<label class="chip"><input type="checkbox" name="weekdays" value="${day}" aria-label="${weekdayName(day, 'long')}"${checked(entry?.weekdays?.includes(day))}${disabled(cadence !== 'weekdays')}><span aria-hidden="true">${weekdayName(day, 'short')}</span></label>`).join('');
  const monthDays = entry?.monthDays ?? [];
  const dayChips = [...Array.from({ length: 31 }, (_, index) => index + 1), -1].map((day) => html`<label class="chip day"><input type="checkbox" name="monthDays" value="${day}"${checked(monthDays.includes(day))}${disabled(cadence !== 'monthdays')}><span>${day === -1 ? t('Last', 'Letzter') : day + '.'}</span></label>`).join('');
  const nth = entry?.monthWeekday?.nth ?? 1;
  const nthOptions = [[1, t('First', 'Ersten')], [2, t('Second', 'Zweiten')], [3, t('Third', 'Dritten')], [4, t('Fourth', 'Vierten')], [-1, t('Last', 'Letzten')]]
    .map(([value, label]) => html`<option value="${value}"${selected(nth === value)}>${label}</option>`).join('');
  const weekdayOptions = orderedWeekdays(preferences().weekStart)
    .map((day) => html`<option value="${day}"${selected((entry?.monthWeekday?.weekday ?? 1) === day)}>${weekdayName(day, 'long')}</option>`).join('');
  const due = entry?.due ?? 'end';
  return html`<div class="grid-2" id="routine-cadence">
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
      <label class="field" id="routine-count">${t('Every', 'Alle')}
        <span class="input-unit"><input name="every" type="number" min="1" max="365" inputmode="numeric" required value="${every}"><span id="every-unit">${unitLabel(everyUnit(cadence), every)}</span></span></label>
    </div>
    <fieldset class="field"${part('weekdays', cadence === 'weekdays')}><legend>${t('Weekdays', 'Wochentage')}</legend>
      <div class="chips">${raw(weekdayChips)}</div></fieldset>
    <fieldset class="field"${part('monthdays', cadence === 'monthdays')}><legend>${t('Days of the month', 'Tage im Monat')}</legend>
      <div class="chips month-days">${raw(dayChips)}</div>
      <span class="hint">${t('Days that a month does not have fall on its last day.', 'Tage, die ein Monat nicht hat, fallen auf seinen letzten Tag.')}</span></fieldset>
    <div class="grid-2"${part('monthweekday', cadence === 'monthweekday')}>
      <label class="field">${t('On the', 'Am')}<select name="monthNth"${disabled(cadence !== 'monthweekday')}>${raw(nthOptions)}</select></label>
      <label class="field">${t('Weekday', 'Wochentag')}<select name="monthWeekdayDay"${disabled(cadence !== 'monthweekday')}>${raw(weekdayOptions)}</select></label>
    </div>
    <fieldset class="field"${part('interval', interval)}><legend>${t('Next date', 'Nächster Termin')}</legend>
      <div class="choice-cards">
        <label class="choice"><input type="radio" name="repeat" value="fixed"${checked(entry?.repeat !== 'afterCompletion')}${disabled(!interval)}>
          <span><strong>${t('Fixed rhythm', 'Fester Rhythmus')}</strong><small>${t('Counted from the start date, e.g. every 2 weeks.', 'Ab dem Startdatum gezählt, z. B. alle 2 Wochen.')}</small></span></label>
        <label class="choice"><input type="radio" name="repeat" value="afterCompletion"${checked(entry?.repeat === 'afterCompletion')}${disabled(!interval)}>
          <span><strong>${t('After completion', 'Nach Erledigung')}</strong><small>${t('Restarts when you finish it, e.g. change a filter 14 days after the last time.', 'Startet neu, sobald du sie erledigst, z. B. Filter 14 Tage nach dem letzten Mal.')}</small></span></label>
      </div></fieldset>
    <div class="field"${part('due', interval && entry?.repeat !== 'afterCompletion')}><label for="routine-due">${t('Due', 'Fällig')}</label>
      <select id="routine-due" name="due"${disabled(!interval || entry?.repeat === 'afterCompletion')}>
        <option value="end"${selected(due === 'end')}>${t('Any time until the end of each period', 'Irgendwann bis zum Ende des Zeitraums')}</option>
        <option value="start"${selected(due === 'start')}>${t('On the date itself (e.g. rent on the 1st)', 'Am Stichtag selbst (z. B. Miete am 1.)')}</option>
      </select></div>`;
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
    <input name="checklistTitle" maxlength="110" required placeholder="${t('e.g. Pack boxes', 'z. B. Kartons packen')}" value="${item?.title ?? ''}" aria-label="${t('Checklist item', 'Punkt der Checkliste')}">
    <button type="button" class="icon-button" data-remove-checklist aria-label="${t('Remove item', 'Punkt entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function checklistFields(entry) {
  const items = entry?.checklist ?? [];
  return html`<details class="panel disclosure"${raw(items.length ? ' open' : '')}>
    <summary>${t('Checklist', 'Checkliste')}${raw(items.length ? '<span class="count">' + items.length + '</span>' : '')}</summary>
    <p class="hint">${t('Sub-steps to tick off. The task is done when all are ticked. Use either this or an amount.', 'Teilschritte zum Abhaken. Die Aufgabe ist erledigt, wenn alle abgehakt sind. Entweder Checkliste oder Menge.')}</p>
    <div class="checklist-rows">${raw(items.map(checklistRow).join(''))}</div>
    <button type="button" class="add-row" data-add-checklist>${raw(icon('plus'))}${t('Add item', 'Punkt hinzufügen')}</button>
  </details>`;
}

function timeRow(time) {
  return html`<div class="time-row">
    <input name="timeOfDay" type="time" required value="${time ?? ''}" aria-label="${t('Time of day', 'Uhrzeit')}">
    <button type="button" class="icon-button" data-remove-time aria-label="${t('Remove time', 'Uhrzeit entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function timesFields(entry) {
  const times = entry?.times ?? [];
  return html`<details class="panel disclosure"${raw(times.length ? ' open' : '')}>
    <summary>${t('Several times a day', 'Mehrmals am Tag')}${raw(times.length ? '<span class="count">' + times.length + '</span>' : '')}</summary>
    <p class="hint">${t('Tick each time separately, e.g. pills at 08:00 and 20:00. Done once all are ticked. Use either this or an amount.', 'Jede Uhrzeit wird einzeln abgehakt, z. B. Tabletten um 08:00 und 20:00. Erledigt, wenn alle abgehakt sind. Entweder Uhrzeiten oder Menge.')}</p>
    <div class="time-rows">${raw(times.map(timeRow).join(''))}</div>
    <button type="button" class="add-row" data-add-time>${raw(icon('plus'))}${t('Add time', 'Uhrzeit hinzufügen')}</button>
  </details>`;
}

function pauseRow(pause) {
  return html`<div class="pause-row">
    <label class="field">${t('From', 'Von')}<input name="pauseFrom" type="date" required value="${pause?.from ?? store.data.today}"></label>
    <label class="field">${t('To', 'Bis')}<input name="pauseTo" type="date" required value="${pause?.to ?? ''}"></label>
    <button type="button" class="icon-button" data-remove-pause aria-label="${t('Remove pause', 'Pause entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function pauseFields(entry) {
  const pauses = entry?.pauses ?? [];
  return html`<details class="panel disclosure"${raw(pauses.length ? ' open' : '')}>
    <summary>${t('Pauses & vacations', 'Pausen & Urlaub')}${raw(pauses.length ? '<span class="count">' + pauses.length + '</span>' : '')}</summary>
    <p class="hint">${t('Nothing is due while paused, and streaks continue afterwards.', 'Während einer Pause ist nichts fällig, Serien laufen danach weiter.')}</p>
    <div class="pause-rows">${raw(pauses.map(pauseRow).join(''))}</div>
    <button type="button" class="add-row" data-add-pause>${raw(icon('plus'))}${t('Add pause', 'Pause hinzufügen')}</button>
  </details>`;
}

function milestoneRow(milestone, routine) {
  return html`<div class="milestone-row">
    <label class="field">${t('Value', 'Wert')}${raw(decimalInput('milestoneTarget', milestone?.target, ' required'))}</label>
    <label class="field">${routine ? t('Occurrences in a row', 'Wiederholungen in Folge') : t('Days in a row', 'Tage in Folge')}
      <input name="milestoneDays" type="number" min="1" max="365" step="1" inputmode="numeric" value="${milestone?.days ?? 1}"></label>
    <button type="button" class="icon-button" data-remove-milestone aria-label="${t('Remove milestone', 'Zwischenziel entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

function milestoneFields(entry, routine = false) {
  const milestones = entry?.milestones ?? [];
  return html`<details class="panel disclosure"${raw(milestones.length ? ' open' : '')}>
    <summary>${t('Milestones', 'Zwischenziele')}${raw(milestones.length ? '<span class="count">' + milestones.length + '</span>' : '')}</summary>
    <p class="hint">${routine ?
      t('The current milestone is the target for each occurrence. After enough completions in a row, the next one applies.',
        'Das aktuelle Zwischenziel gilt pro Wiederholung. Nach genug Erledigungen in Folge gilt das nächste.') :
      t('Add milestones in order toward your final target. Log your progress on a day for it to count.',
        'Trage die Zwischenziele der Reihe nach ein. Erfasse deinen Stand an einem Tag, damit er zählt.')}</p>
    <div class="milestone-rows">${raw(milestones.map((milestone) => milestoneRow(milestone, routine)).join(''))}</div>
    <button type="button" class="add-row" data-add-milestone>${raw(icon('plus'))}${t('Add milestone', 'Zwischenziel hinzufügen')}</button>
  </details>`;
}

function linkedRoutineField(entry) {
  const routines = store.data.routines.filter((routine) => routine.measurement);
  const options = routines.map((routine) => html`<option value="${routine.id}"${selected(routine.id === entry?.linkedRoutineId)}>${displayEntry(routine).title + (routine.measurement.unit ? ' (' + routine.measurement.unit + ')' : '')}</option>`).join('');
  return html`<label class="field" id="goal-link"${raw(entry?.direction === 'decrease' ? ' hidden' : '')}>${t('Progress from a routine', 'Fortschritt aus Routine')}${raw(optional())}
    <select name="linkedRoutineId"${disabled(!routines.length || entry?.direction === 'decrease')}>
      <option value="">${routines.length ? t('Enter progress myself', 'Fortschritt selbst eintragen') : t('No routine tracks an amount yet', 'Noch keine Routine erfasst eine Menge')}</option>${raw(options)}
    </select>
    <span class="hint">${t('Every amount you log on the routine is added to this goal, e.g. km run toward 100 km.', 'Jede bei der Routine eingetragene Menge zählt auf dieses Ziel, z. B. gelaufene km auf 100 km.')}</span></label>`;
}

function goalValueFields(entry) {
  const decreasing = entry?.direction === 'decrease';
  return linkedRoutineField(entry) + html`<div class="grid-2">
      <div class="field"><label for="goal-direction">${t('Direction', 'Richtung')}</label>
        <select id="goal-direction" name="direction"><option value="increase">${t('Increase a value', 'Wert steigern')}</option>
          <option value="decrease"${selected(decreasing)}>${t('Decrease a value', 'Wert senken')}</option></select></div>
      <label class="field" id="goal-baseline"${raw(decreasing ? '' : ' hidden')}>${t('Starting value', 'Startwert')}${raw(optional())}
        ${raw(decimalInput('startValue', entry?.startValue, decreasing ? '' : ' disabled'))}</label>
    </div>
    <div class="grid-2">
      <label class="field">${t('Current value', 'Aktueller Stand')}${raw(decimalInput('progress', entry?.progress ?? 0, ' required'))}</label>
      <label class="field">${t('Target', 'Zielwert')}${raw(decimalInput('target', entry?.target ?? 1, ' required'))}</label>
    </div>
    <div class="grid-2">
      <label class="field">${t('Step for + / −', 'Schritt für + / −')}${raw(decimalInput('step', entry?.step ?? 1, ' required'))}</label>
      <label class="field">${t('Unit', 'Einheit')}${raw(optional())}<input name="unit" maxlength="25" placeholder="${t('books, km', 'Bücher, km')}" value="${entry?.unit ?? ''}"></label>
    </div>`;
}

function dateFields(kind, entry) {
  const { today } = store.data;
  const start = entry ? entry.start ?? '' : today;
  const date = entry?.date ?? (kind === 'task' ? today : '');
  return html`<div class="grid-2">
      <label class="field">${kind === 'goal' ? t('Target date', 'Zieldatum') : t('Due date', 'Fällig am')}${raw(optional())}
        <input name="date" type="date" value="${date}"></label>
      <label class="field">${t('Deadline time', 'Uhrzeit')}${raw(optional())}
        <input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"${disabled(!date)}></label>
    </div>
    <details class="panel disclosure"${raw(entry?.start ? ' open' : '')}><summary>${t('Start date & time', 'Startdatum & -zeit')}</summary>
      <p class="hint">${t('Used to show “due soon” relative to the time window.', 'Bestimmt, ab wann der Eintrag als „bald fällig“ gilt.')}</p>
      <div class="grid-2">
        <label class="field">${t('Start date', 'Startdatum')}${raw(optional())}<input name="start" type="date" value="${start}"></label>
        <label class="field">${t('Start time', 'Startzeit')}${raw(optional())}<input name="startTime" type="time" value="${entry?.startTime ?? ''}"${disabled(!start)}></label>
      </div></details>`;
}

function routineDateFields(entry) {
  const start = entry?.start ?? store.data.today;
  return html`<div class="grid-2">
      <label class="field">${t('Starts', 'Beginnt am')}<input name="start" type="date" required value="${start}"></label>
      <label class="field">${t('Ends', 'Endet am')}${raw(optional())}<input name="end" type="date" min="${start}" value="${entry?.end ?? ''}"></label>
    </div>
    <label class="field">${t('Deadline time', 'Fälligkeitszeit')}${raw(optional())}
      <input name="dueTime" type="time" value="${entry?.dueTime ?? ''}" aria-describedby="routine-deadline-help">
      <span class="hint" id="routine-deadline-help">${t('Applies on the day each date is due.', 'Gilt am Tag, an dem der Termin fällig ist.')}</span></label>`;
}

function fieldsFor(kind, entry) {
  const placeholder = { task: t('e.g. Plan the week', 'z. B. Woche planen'),
    routine: t('e.g. Water the plants', 'z. B. Pflanzen gießen'), goal: t('e.g. Read 12 books', 'z. B. 12 Bücher lesen') }[kind];
  const title = html`<label class="field">${t('Title', 'Titel')}<input name="title" required maxlength="110" placeholder="${placeholder}" value="${entry?.title ?? ''}"></label>`;
  const important = html`<label class="switch important-switch"><input type="checkbox" name="important"${checked(entry?.important)}><span>${raw(icon('flag'))}${t('Important', 'Wichtig')}</span></label>`;
  const notes = important + html`<label class="field">${t('Notes', 'Notizen')}${raw(optional())}<textarea name="notes" maxlength="1000" rows="3">${entry?.notes ?? ''}</textarea></label>`;
  const category = categoryField(entry);
  if (kind === 'routine') {
    return title + cadenceFields(entry) + routineDateFields(entry) + category +
      timesFields(entry) + measurementFields(entry?.measurement, milestoneFields(entry, true)) + pauseFields(entry) + notes;
  }
  if (kind === 'task') return title + dateFields(kind, entry) + category + checklistFields(entry) + measurementFields(entry?.measurement) + notes;
  return title + goalValueFields(entry) + milestoneFields(entry) + dateFields(kind, entry) + category + notes;
}

export function openEditor(kind, entry) {
  editing = { kind, entry };
  const titles = { task: t('Edit task', 'Aufgabe bearbeiten'), routine: t('Edit routine', 'Routine bearbeiten'), goal: t('Edit goal', 'Ziel bearbeiten') };
  dialog.querySelector('#editor-title').textContent = entry ? titles[kind] : addLabel(kind);
  dialog.dataset.kind = kind;
  errorText.hidden = true;
  dialog.querySelector('#delete-entry').hidden = !entry;
  fieldsContainer.innerHTML = fieldsFor(kind, displayEntry(entry));
  if (!dialog.open) dialog.showModal();
  form.elements.title.focus();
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
  linkedRoutineId(target) {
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
  },
  date(target) { form.elements.dueTime.disabled = !target.value; },
  categoryId(target) {
    const reveal = target.value === 'new';
    const field = dialog.querySelector('#new-category-field');
    toggleFields(field, reveal);
    field.querySelector('input').required = reveal;
    if (reveal) field.querySelector('input').focus();
  }
};

function updateEveryUnit() {
  const label = dialog.querySelector('#every-unit');
  if (label) label.textContent = unitLabel(everyUnit(form.elements.cadence.value), form.elements.every.valueAsNumber);
}

dialog.addEventListener('input', (event) => { if (event.target.name === 'every') updateEveryUnit(); });

dialog.addEventListener('change', (event) => changeHandlers[event.target.name]?.(event.target));

dialog.addEventListener('click', (event) => {
  if (event.target.closest('[data-add-milestone]')) {
    const rows = dialog.querySelector('.milestone-rows');
    rows.insertAdjacentHTML('beforeend', milestoneRow(undefined, editing.kind === 'routine'));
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
  if (event.target.closest('[data-add-checklist]')) {
    const rows = dialog.querySelector('.checklist-rows');
    rows.insertAdjacentHTML('beforeend', checklistRow());
    rows.lastElementChild.querySelector('[name="checklistTitle"]').focus();
    return;
  }
  const removeItem = event.target.closest('[data-remove-checklist]');
  if (removeItem) {
    removeItem.closest('.checklist-row').remove();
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
  if (kind === 'goal') fields.linkedRoutineId = formData.get('linkedRoutineId') ?? '';
  if (kind === 'task') {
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
  if (kind === 'goal' || (kind === 'routine' && fields.measurement)) {
    const days = formData.getAll('milestoneDays');
    fields.milestones = formData.getAll('milestoneTarget').map((target, index) => ({
      target: parseDecimal(target), days: Number(days[index] || 1)
    }));
  }
  delete fields.milestoneTarget;
  delete fields.milestoneDays;
  if (fields.categoryId === 'new') delete fields.categoryId;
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

dialog.querySelector('#delete-entry').addEventListener('click', () => {
  const { kind, entry } = editing;
  const { title } = displayEntry(entry);
  confirmAction({
    command: { action: 'delete', kind, id: entry.id },
    title: t('Delete entry?', 'Eintrag löschen?'),
    text: t('“' + title + '” will be permanently removed.', '„' + title + '“ wird endgültig gelöscht.'),
    confirmLabel: t('Delete', 'Löschen'),
    closeAfter: dialog,
    done: t('Deleted', 'Gelöscht')
  });
});
