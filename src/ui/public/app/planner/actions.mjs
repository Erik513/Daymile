/**
 * Quick actions for one entry: postpone, skip, pause/resume, edit and delete.
 * Opened from the ⋯ button of every task, routine and goal.
 */
import { addDays, daysBetween } from '../../../../model/shared/calendar.mjs';
import { eventOccurrences } from '../../../../model/planner/events.mjs';
import { flag, formatDate, html, raw, weekdayOf, parseDecimal } from '../core/format.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { change, entryOf, KIND_LIST, store } from '../core/store.mjs';
import { deferWhileEditing, deleteWithUndo, notify, showError } from '../ui/dialogs.mjs';
import { openEditor } from './editor/editor.mjs';
import { correctSection, goalHistorySection, routineHistorySection, setAmountRange } from './history.mjs';
import { pauseDates } from '../ui/date-dialog.mjs';
import { toggle } from '../ui/blocks.mjs';
import { chooseDate, dateInput } from '../ui/date-dialog.mjs';

const dialog = document.querySelector('#actions');
const body = dialog.querySelector('.dialog-body');
const title = dialog.querySelector('#actions-title');
const errorText = dialog.querySelector('#actions-error');
const footer = dialog.querySelector('#actions-footer');
let current;

const entryNow = () => entryOf(current.kind, current.id);

function routineMode(routine) {
  if (routine.weekdays?.length) return 'weekdays';
  if (routine.monthDays?.length || routine.monthWeekday) return 'monthly';
  return routine.repeat === 'afterCompletion' ? 'relative' : 'fixed';
}

/**
 * The days to move by, or a date of your own: that chip is the date field itself, so one tap opens the calendar.
 * With `instant`, nothing is chosen yet and a tap on a day (or picking a date) moves at once.
 */
function dayChoices(from, options = [1, 2, 3, 7], instant = false) {
  return html`<div class="chips day-choices" role="radiogroup" aria-label="${t('Days', 'Tage')}">${raw(options.map((days, index) =>
    html`<label class="chip"><input type="radio" name="days" value="${days}"${flag('checked', !instant && index === 0)}><span>${days === 7 ? t('+1 week', '+1 Woche') : '+' + days + ' ' + (days === 1 ? t('day', 'Tag') : t('days', 'Tage'))}</span></label>`).join(''))}
    <span class="chip date-chip"><input type="hidden" name="daysDate" value="${from}"><button type="button" data-days-date aria-label="${t('Move to a date', 'Auf ein Datum verschieben')}"><span>${raw(icon('calendar'))}<b>${t('Choose a date', 'Datum wählen')}</b></span></button></span>
  </div>`;
}

/** Ends a sentence after a date: "4. Dez." already ends with a dot, "4. Mai" does not. */
const sentence = (text) => text + (text.endsWith('.') ? ' ' : '. ');

function postponeSection(kind, entry) {
  if (kind !== 'routine') {
    if (!entry.date) return '';
    // A repeating event moves as a whole series, counted from its next date.
    // A single moved date counts from where the series has it.
    const next = entry.next?.start;
    const from = kind === 'event' ? entry.moves?.find(({ to }) => to === next)?.from ?? next ?? entry.date : entry.date;
    const hint = kind !== 'event' ? t('Currently due ', 'Aktuell fällig am ') + formatDate(from) :
      entry.recurrence ? t('Next date: ', 'Nächster Termin: ') + sentence(formatDate(next ?? from)) + t('Moving it moves the whole series.', 'Verschieben verlegt die ganze Serie.') :
      t('Takes place on ', 'Findet statt am ') + formatDate(from);
    return html`<form autocomplete="off" class="action-section" data-form="postpone" data-from="${from}">
      <h3>${raw(icon('calendar'))}${entry.recurrence ? t('Move the whole series', 'Ganze Serie verschieben') : t('Postpone', 'Verschieben')}</h3>
      <p class="hint">${hint}</p>
      ${raw(dayChoices(from, undefined, true))}
      <button type="submit" class="button secondary" hidden>${t('Postpone', 'Verschieben')}</button>
    </form>`;
  }
  const { schedule } = entry;
  const occurrence = schedule.current ?? schedule.next;
  if (!occurrence || schedule.ended || schedule.paused || (schedule.current && schedule.done)) return '';
  const mode = routineMode(entry);
  const date = schedule.current ? schedule.dueOn : occurrence;
  let hint;
  let scope = '';
  if (mode === 'monthly') {
    hint = t('Date: ', 'Termin: ') + sentence(formatDate(occurrence)) + t('Moves only this date.', 'Verschiebt nur diesen Termin.');
  } else if (mode === 'weekdays') {
    hint = t('Date: ', 'Termin: ') + weekdayOf(occurrence, 'long') + ', ' + formatDate(occurrence);
    scope = html`<fieldset class="field"><legend>${t('What should move?', 'Was soll verschoben werden?')}</legend>
      <div class="choice-cards compact">
        <label class="choice"><input type="radio" name="scope" value="once" checked><span><strong>${t('Only this date', 'Nur diesen Termin')}</strong><small>${t('The rest of the plan stays.', 'Der restliche Plan bleibt.')}</small></span></label>
        <label class="choice"><input type="radio" name="scope" value="week"><span><strong>${t('Rest of this week', 'Rest dieser Woche')}</strong><small>${t('All remaining dates this week move. Next week is normal again.', 'Alle übrigen Termine dieser Woche rücken mit. Nächste Woche ist wieder normal.')}</small></span></label>
        <label class="choice"><input type="radio" name="scope" value="following"><span><strong>${t('All following dates', 'Alle folgenden Termine')}</strong><small>${t('Changes your weekdays permanently.', 'Ändert deine Wochentage dauerhaft.')}</small></span></label>
      </div></fieldset>`;
  } else if (mode === 'fixed') {
    hint = t('Due ', 'Fällig am ') + sentence(formatDate(date)) +
      t('Postponing moves this date and the whole rhythm after it.', 'Verschieben verlegt diesen Termin und den Rhythmus danach.');
  } else {
    hint = t('Due ', 'Fällig am ') + sentence(formatDate(date)) + t('Postponing gives you more time for this round.', 'Verschieben gibt dir mehr Zeit für diese Runde.');
  }
  return html`<form autocomplete="off" class="action-section" data-form="postpone" data-occurrence="${occurrence}" data-from="${date}">
    <h3>${raw(icon('calendar'))}${t('Postpone', 'Verschieben')}</h3>
    <p class="hint">${hint}</p>
    ${raw(dayChoices(date, mode === 'weekdays' || mode === 'monthly' ? [1, 2, 3] : [1, 2, 3, 7], !scope))}
    ${raw(scope)}
    <button type="submit" class="button secondary"${flag('hidden', !scope)}>${t('Postpone', 'Verschieben')}</button>
  </form>`;
}

const dayText = (date) => formatDate(date);

/** One date of a repeating event: cancel it or move it, and bring back the ones that were changed. */
function singleDateSection(event) {
  if (!event.recurrence) return '';
  const today = store.data.today;
  const dates = eventOccurrences(event, today, addDays(today, 800)).slice(0, 8);
  const changed = [
    ...(event.skips ?? []).map((from) => ({ from, to: '' })),
    ...event.moves ?? []
  ].filter(({ from, to }) => from >= today || to >= today).sort((a, b) => a.from.localeCompare(b.from));
  if (!dates.length && !changed.length) return '';
  const list = changed.map(({ from, to }) => html`<li><span>${dayText(from) + (to ? ' → ' + dayText(to) : t(' cancelled', ' fällt aus'))}</span>
    <button type="button" class="button secondary small" data-quick="restore-date" data-occurrence="${from}">${t('Restore', 'Wiederherstellen')}</button></li>`).join('');
  return html`<form autocomplete="off" class="action-section" data-form="single">
    <h3>${raw(icon('event'))}${t('Only one date', 'Nur ein einzelner Termin')}</h3>
    ${raw(dates.length ? html`<label class="field">${t('Which date?', 'Welcher Termin?')}<select name="occurrence">${raw(dates.map(({ start }) => html`<option value="${start}">${dayText(start)}</option>`).join(''))}</select></label>
      <div class="single-date">
        <div class="field"><span>${t('Move to', 'Verschieben auf')}</span>${raw(dateInput({ name: 'to', label: t('Move to', 'Verschieben auf'), required: true }))}</div>
        <button type="submit" class="button secondary">${t('Move', 'Verschieben')}</button>
      </div>
      <button type="button" class="button secondary" data-quick="cancel-date">${t('Cancel this date', 'Diesen Termin absagen')}</button>` : '')}
    ${raw(list ? '<ul class="changed-dates">' + list + '</ul>' : '')}
  </form>`;
}

function skipSection(entry) {
  const { schedule } = entry;
  const occurrence = schedule.current ?? schedule.next;
  if (routineMode(entry) === 'relative' || !occurrence || schedule.ended || schedule.paused || schedule.done) return '';
  const skipped = Boolean(schedule.skipped);
  return html`<div class="action-section inline">
    <div><h3>${raw(icon('sparkle'))}${skipped ? t('Skipped', 'Übersprungen') : t('Skip this date', 'Diesen Termin auslassen')}</h3>
      <p class="hint">${skipped ? t('This date does not count. Your streak is safe.', 'Dieser Termin zählt nicht. Deine Serie bleibt erhalten.') :
        t('Counts as neither done nor missed.', 'Zählt weder als erledigt noch als verpasst.')}</p></div>
    <button type="button" class="button secondary" data-quick="skip" data-occurrence="${occurrence}" data-skip="${!skipped}">${skipped ? t('Undo', 'Rückgängig') : t('Skip', 'Auslassen')}</button>
  </div>`;
}

function pauseSection(entry) {
  if (entry.schedule.ended) return '';
  const today = store.data.today;
  const active = entry.pauses?.find(({ from, to }) => from <= today && today <= to);
  const upcoming = entry.pauses?.find(({ from }) => from > today);
  const shown = active ?? upcoming;
  const status = shown ? html`<div class="action-section inline">
      <div><h3>${raw(icon('clock'))}${active ? t('Paused', 'Pausiert') : t('Pause planned', 'Pause geplant')}</h3>
        <p class="hint">${formatDate(shown.from) + ' – ' + formatDate(shown.to)}</p></div>
      <button type="button" class="button secondary" data-quick="resume">${active ? t('End pause', 'Pause beenden') : t('Remove', 'Entfernen')}</button>
    </div>` : '';
  return status + html`<form autocomplete="off" class="action-section" data-form="pause">
    <h3>${raw(icon('clock'))}${t('Pause, e.g. for a vacation', 'Pausieren, z. B. im Urlaub')}</h3>
    <p class="hint">${t('Nothing is due during the pause and streaks continue afterwards.', 'In der Pause ist nichts fällig, Serien laufen danach weiter.')}</p>
    <div class="pause-fields">
      ${raw(pauseDates({ names: ['from', 'to'], start: today, end: addDays(today, 6), min: today }))}
      <button type="submit" class="button secondary">${t('Pause', 'Pausieren')}</button>
    </div>
  </form>`;
}

function render() {
  const entry = entryNow();
  if (!entry) {
    dialog.close();
    return;
  }
  const { kind } = current;
  title.textContent = displayEntry(entry).title;
  const importance = html`<div class="action-section inline">
      <div><h3>${raw(icon('flag'))}${t('Important', 'Wichtig')}</h3><p class="hint">${t('Important entries are listed first.', 'Wichtige Einträge stehen oben.')}</p></div>
      ${raw(toggle({ attributes: 'data-important', checked: entry.important, hidden: t('Important', 'Wichtig') }))}
    </div>`;
  // The notes come first: they are often the reason to open the entry.
  const notes = displayEntry(entry).notes?.trim();
  const noteSection = html`<form autocomplete="off" class="action-section action-notes" data-form="notes">
      <h3>${raw(icon('note'))}${t('Notes', 'Notizen')}</h3>
      <textarea name="notes" maxlength="1000" rows="${Math.min(6, Math.max(2, (notes ?? '').split(/\n/).length))}" aria-label="${t('Notes', 'Notizen')}" placeholder="${t('Add a note …', 'Notiz hinzufügen …')}" data-saved="${notes ?? ''}">${notes ?? ''}</textarea>
      <button type="submit" class="button secondary" disabled>${t('Save note', 'Notiz speichern')}</button>
    </form>`;
  const history = kind === 'routine' ? routineHistorySection(entry, store.data.today) : kind === 'goal' ? goalHistorySection(entry) : '';
  const sections = noteSection + importance + history + correctSection(kind, entry, store.data.today) + (kind === 'routine' ? postponeSection(kind, entry) + skipSection(entry) + pauseSection(entry) : (kind === 'event' ? singleDateSection(entry) : '') + postponeSection(kind, entry));
  const unfolded = new Set([...body.querySelectorAll('details.action-fold[open]')].map((fold) => fold.dataset.fold));
  const row = (quick, symbol, label, title = '') => html`<button type="button" class="action-row" data-quick="${quick}" title="${title}">${raw(icon(symbol))}<span>${label}</span></button>`;
  body.innerHTML = sections + row('duplicate', 'copy', t('Duplicate', 'Duplizieren')) +
    (kind === 'event' ? '' : row('template', 'bookmark', t('Save as template', 'Als Vorlage speichern'), t('Save its settings as a template for new entries', 'Seine Einstellungen als Vorlage für neue Einträge speichern')));
  fold(unfolded, Boolean(notes));
  // Delete on the left, the editor on the right, as in every window.
  footer.innerHTML = html`<button type="button" class="button secondary danger" data-quick="delete">${raw(icon('remove'))}${t('Delete', 'Löschen')}</button>
      <button type="button" class="button primary" data-quick="edit">${raw(icon('edit'))}${t('Edit', 'Bearbeiten')}</button>`;
}

/**
 * The bigger sections become one line each that unfolds on a tap, so the window is a short list. Single switches and
 * buttons stay as they are. A note that is there shows at once.
 */
function fold(unfolded, hasNotes) {
  for (const [index, section] of [...body.querySelectorAll('.action-section:not(.inline)')].entries()) {
    const heading = section.querySelector('h3');
    const details = document.createElement('details');
    details.className = 'action-fold';
    details.dataset.fold = section.dataset.form ?? 'section-' + index;
    details.open = unfolded.has(details.dataset.fold) || (hasNotes && section.dataset.form === 'notes');
    const summary = document.createElement('summary');
    summary.innerHTML = heading.innerHTML + icon('chevron');
    heading.remove();
    section.replaceWith(details);
    details.append(summary, section);
  }
}

export function openActions(kind, entry) {
  body.innerHTML = '';
  current = { kind, id: entry.id };
  errorText.hidden = true;
  render();
  if (!dialog.open) dialog.showModal();
}

/** Keeps the dialog in sync when the data changes. */
export function renderActions() {
  if (dialog.open && current && !store.pending) renderWhenIdle();
}

const renderWhenIdle = deferWhileEditing(body, () => {
  if (dialog.open && current) render();
});

// Correcting a past day: the form of the "add or correct" section.
body.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-form="past"]');
  if (!form) return;
  event.preventDefault();
  event.stopPropagation();
  const { date, value } = form.elements;
  send({ action: 'setPast', date: date.value, value: value ? (value.type === 'checkbox' ? value.checked : parseDecimal(value.value)) : undefined }, t('Saved', 'Gespeichert'), true);
});

async function send(command, message, keepOpen = false) {
  errorText.hidden = true;
  try {
    if (await change({ kind: current.kind, id: current.id, ...command })) {
      notify(message);
      if (!keepOpen) dialog.close();
      return true;
    }
  } catch (error) {
    showError(errorText, error);
  }
}

/** Copies the entry, then opens the copy in the editor so it can be adjusted right away. */
async function duplicate(entry) {
  const { kind } = current;
  const list = KIND_LIST[kind];
  const title = displayEntry(entry).title + t(' (copy)', ' (Kopie)');
  errorText.hidden = true;
  try {
    if (!await change({ action: 'duplicate', kind, id: entry.id, title: title.slice(0, 110) })) return;
    const entries = store.data[list];
    const copy = entries[entries.findIndex(({ id }) => id === entry.id) + 1];
    dialog.close();
    notify(t('Duplicated', 'Dupliziert'));
    if (copy) openEditor(kind, copy);
  } catch (error) {
    showError(errorText, error);
  }
}

/** Days from the current date to the chosen one (a chip, or any date from the calendar, also an earlier one). */
function chosenDays(form) {
  const choice = form.querySelector('input[name="days"]:checked')?.value;
  return choice ? Number(choice) : daysBetween(form.dataset.from, form.elements.daysDate.value || form.dataset.from);
}

body.addEventListener('change', (event) => {
  if (event.target.matches('[data-important]')) {
    const important = event.target.checked;
    send({ action: 'setImportant', important }, important ? t('Marked as important', 'Als wichtig markiert') : t('No longer important', 'Nicht mehr wichtig'));
    return;
  }
  const { form, name, value } = event.target;
  if (name === 'days') {
    // The calendar opens on the date the entry has now, again.
    form.elements.daysDate.value = form.dataset.from;
    showPickedDate(form, '');
  }
  // A picked date moves at once, unless there is still to choose what moves. A year that is still being typed does not count.
  if (name !== 'daysDate' || value < '2000') return;
  if (!form.elements.scope) return form.requestSubmit();
  for (const choice of form.querySelectorAll('input[name="days"]')) choice.checked = false;
  showPickedDate(form, value);
});

/** The date chip names the date that was picked. */
function showPickedDate(form, date) {
  const chip = form.querySelector('.date-chip');
  chip.classList.toggle('is-picked', Boolean(date));
  chip.querySelector('b').textContent = date ? formatDate(date) : t('Choose a date', 'Datum wählen');
}

// One tap on "+1 day" etc. moves the entry, unless there is still to choose what moves. The date chip opens the calendar.
body.addEventListener('click', (event) => {
  const pick = event.target.closest('[data-days-date]');
  if (pick) return chooseDate(pick.form.elements.daysDate, { label: t('Move to a date', 'Auf ein Datum verschieben'), required: true });
  const day = event.target.closest('input[name="days"]');
  if (!day || day.form.elements.scope) return;
  day.form.requestSubmit();
});

body.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    if (form.dataset.form === 'postpone') {
      const days = chosenDays(form);
      const scope = form.elements.scope ? form.querySelector('input[name="scope"]:checked').value : undefined;
      if (!days) return;
      await send({ action: 'postpone', occurrence: form.dataset.occurrence, days, scope }, t('Moved to ', 'Verschoben auf ') + formatDate(addDays(form.dataset.from, days)));
    }
    if (form.dataset.form === 'notes') {
      // The note is saved in place; the dialog stays open. The button is active again only after the next change.
      const notes = form.elements.notes;
      if (await send({ action: 'setNotes', notes: notes.value }, t('Note saved', 'Notiz gespeichert'), true)) notes.dataset.saved = notes.value.trim();
      submit.disabled = notes.value.trim() === notes.dataset.saved;
      return;
    }
    if (form.dataset.form === 'single') {
      const { occurrence, to } = form.elements;
      if (!to.value) return showError(errorText, t('Choose the new date.', 'Wähle das neue Datum.'));
      await send({ action: 'moveOccurrence', occurrence: occurrence.value, to: to.value }, t('Moved to ', 'Verschoben auf ') + formatDate(to.value));
    }
    if (form.dataset.form === 'pause') {
      await send({ action: 'pause', from: form.elements.from.value, to: form.elements.to.value }, t('Paused', 'Pausiert'));
    }
  } finally {
    if (form.dataset.form !== 'notes') submit.disabled = false;
  }
});

// The note's save button is active only while the text differs from the saved note.
body.addEventListener('input', (event) => {
  const notes = event.target.closest('[data-form="notes"] textarea');
  if (notes) notes.form.querySelector('[type="submit"]').disabled = notes.value.trim() === notes.dataset.saved;
});

dialog.addEventListener('click', (event) => {
  const range = event.target.closest('[data-history-range]');
  if (range) {
    setAmountRange(Number(range.dataset.historyRange));
    render();
    return;
  }
  const button = event.target.closest('[data-quick]');
  if (!button) return;
  const entry = entryNow();
  const { quick } = button.dataset;
  if (quick === 'edit') {
    dialog.close();
    openEditor(current.kind, entry);
  } else if (quick === 'delete') {
    deleteWithUndo(current.kind, entry, displayEntry(entry).title)
      .then((deleted) => { if (deleted) dialog.close(); })
      .catch((error) => {
        showError(errorText, error);
      });
  } else if (quick === 'duplicate') {
    duplicate(entry);
  } else if (quick === 'template') {
    send({ action: 'saveTemplate', name: displayEntry(entry).title.slice(0, 60) }, t('Saved as a template. Pick it when you create a new entry.', 'Als Vorlage gespeichert. Wähle sie beim Anlegen eines neuen Eintrags.'));
  } else if (quick === 'skip') {
    const skip = button.dataset.skip === 'true';
    send({ action: 'skip', occurrence: button.dataset.occurrence, skip }, skip ? t('Date skipped', 'Termin ausgelassen') : t('Date restored', 'Termin wiederhergestellt'));
  } else if (quick === 'cancel-date') {
    const occurrence = button.form.elements.occurrence.value;
    send({ action: 'skip', occurrence, skip: true }, t('Date cancelled', 'Termin abgesagt'), true);
  } else if (quick === 'restore-date') {
    send({ action: 'skip', occurrence: button.dataset.occurrence, skip: false }, t('Date restored', 'Termin wiederhergestellt'), true);
  } else if (quick === 'resume') {
    send({ action: 'resume' }, t('Pause ended', 'Pause beendet'));
  }
});
