/**
 * Quick actions for one entry: postpone, skip, pause/resume, edit and delete.
 * Opened from the ⋯ button of every task, routine and goal.
 */
import { addDaysTo, formatDate, html, raw, weekdayName } from './format.mjs';
import { displayEntry, t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { change, store } from './store.mjs';
import { deferWhileEditing, deleteWithUndo, notify } from './dialogs.mjs';
import { openEditor } from './editor.mjs';
import { KIND_LIST } from './views.mjs';
import { goalHistorySection, routineHistorySection, setAmountRange } from './history.mjs';

const dialog = document.querySelector('#actions');
const body = dialog.querySelector('.dialog-body');
const title = dialog.querySelector('#actions-title');
const errorText = dialog.querySelector('#actions-error');
let current;

const entryNow = () => store.data?.[KIND_LIST[current.kind]]?.find(({ id }) => id === current.id);

function routineMode(routine) {
  if (routine.weekdays?.length) return 'weekdays';
  if (routine.monthDays?.length || routine.monthWeekday) return 'monthly';
  return routine.repeat === 'afterCompletion' ? 'relative' : 'fixed';
}

function dayChoices(name = 'days', options = [1, 2, 3, 7]) {
  return html`<div class="chips" role="radiogroup" aria-label="${t('Days', 'Tage')}">${raw(options.map((days, index) =>
    html`<label class="chip"><input type="radio" name="${name}" value="${days}"${raw(index === 0 ? ' checked' : '')}><span>${days === 7 ? t('1 week', '1 Woche') : '+' + days + ' ' + (days === 1 ? t('day', 'Tag') : t('days', 'Tage'))}</span></label>`).join(''))}
    <label class="chip custom"><input type="radio" name="${name}" value="custom"><span>${t('Other', 'Andere')}</span></label>
    <input class="custom-days" type="number" name="${name}Custom" min="1" max="365" inputmode="numeric" placeholder="${t('days', 'Tage')}" aria-label="${t('Number of days', 'Anzahl Tage')}" hidden>
  </div>`;
}

function postponeSection(kind, entry) {
  if (kind !== 'routine') {
    if (!entry.date) return '';
    return html`<form class="action-section" data-form="postpone">
      <h3>${raw(icon('calendar'))}${t('Postpone', 'Verschieben')}</h3>
      <p class="hint">${t('Currently due ', 'Aktuell fällig am ') + formatDate(entry.date)}</p>
      ${raw(dayChoices())}
      <button type="submit" class="button secondary">${t('Postpone', 'Verschieben')}</button>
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
    hint = t('Date: ', 'Termin: ') + formatDate(occurrence) + '. ' + t('Moves only this date.', 'Verschiebt nur diesen Termin.');
  } else if (mode === 'weekdays') {
    hint = t('Date: ', 'Termin: ') + weekdayName(isoDay(occurrence), 'long') + ', ' + formatDate(occurrence);
    scope = html`<fieldset class="field"><legend>${t('What should move?', 'Was soll verschoben werden?')}</legend>
      <div class="choice-cards compact">
        <label class="choice"><input type="radio" name="scope" value="once" checked><span><strong>${t('Only this date', 'Nur diesen Termin')}</strong><small>${t('The rest of the plan stays.', 'Der restliche Plan bleibt.')}</small></span></label>
        <label class="choice"><input type="radio" name="scope" value="week"><span><strong>${t('Rest of this week', 'Rest dieser Woche')}</strong><small>${t('All remaining dates this week move. Next week is normal again.', 'Alle übrigen Termine dieser Woche rücken mit. Nächste Woche ist wieder normal.')}</small></span></label>
        <label class="choice"><input type="radio" name="scope" value="following"><span><strong>${t('All following dates', 'Alle folgenden Termine')}</strong><small>${t('Changes your weekdays permanently.', 'Ändert deine Wochentage dauerhaft.')}</small></span></label>
      </div></fieldset>`;
  } else if (mode === 'fixed') {
    hint = t('Due ', 'Fällig am ') + formatDate(date) + '. ' +
      t('Postponing moves this date and the whole rhythm after it.', 'Verschieben verlegt diesen Termin und den Rhythmus danach.');
  } else {
    hint = t('Due ', 'Fällig am ') + formatDate(date) + '. ' + t('Postponing gives you more time for this round.', 'Verschieben gibt dir mehr Zeit für diese Runde.');
  }
  return html`<form class="action-section" data-form="postpone" data-occurrence="${occurrence}">
    <h3>${raw(icon('calendar'))}${t('Postpone', 'Verschieben')}</h3>
    <p class="hint">${hint}</p>
    ${raw(dayChoices('days', mode === 'weekdays' || mode === 'monthly' ? [1, 2, 3] : [1, 2, 3, 7]))}
    ${raw(scope)}
    <button type="submit" class="button secondary">${t('Postpone', 'Verschieben')}</button>
  </form>`;
}

const isoDay = (date) => ((Math.floor(Date.parse(date + 'T00:00:00Z') / 86_400_000) + 3) % 7 + 7) % 7 + 1;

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
  return status + html`<form class="action-section" data-form="pause">
    <h3>${raw(icon('clock'))}${t('Pause, e.g. for a vacation', 'Pausieren, z. B. im Urlaub')}</h3>
    <p class="hint">${t('Nothing is due during the pause and streaks continue afterwards.', 'In der Pause ist nichts fällig, Serien laufen danach weiter.')}</p>
    <div class="grid-2">
      <label class="field">${t('From', 'Von')}<input type="date" name="from" required value="${today}" min="${today}"></label>
      <label class="field">${t('To', 'Bis')}<input type="date" name="to" required value="${addDaysTo(today, 6)}" min="${today}"></label>
    </div>
    <button type="submit" class="button secondary">${t('Pause', 'Pausieren')}</button>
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
      <label class="switch"><input type="checkbox" data-important${raw(entry.important ? ' checked' : '')}><span class="sr-only">${t('Important', 'Wichtig')}</span></label>
    </div>`;
  const history = kind === 'routine' ? routineHistorySection(entry, store.data.today) : kind === 'goal' ? goalHistorySection(entry) : '';
  const sections = importance + history + (kind === 'routine' ? postponeSection(kind, entry) + skipSection(entry) + pauseSection(entry) : postponeSection(kind, entry));
  body.innerHTML = (sections || html`<p class="hint">${t('No quick actions for this entry.', 'Für diesen Eintrag gibt es keine Schnellaktionen.')}</p>`) +
    html`<div class="action-footer">
      <button type="button" class="button ghost danger" data-quick="delete">${raw(icon('remove'))}${t('Delete', 'Löschen')}</button>
      <button type="button" class="button secondary" data-quick="duplicate">${raw(icon('copy'))}${t('Duplicate', 'Duplizieren')}</button>
      <button type="button" class="button secondary" data-quick="template" title="${t('Save its settings as a template for new entries', 'Seine Einstellungen als Vorlage für neue Einträge speichern')}">${raw(icon('bookmark'))}${t('Save as template', 'Als Vorlage speichern')}</button>
      <button type="button" class="button primary" data-quick="edit">${raw(icon('edit'))}${t('Edit all details', 'Alle Details bearbeiten')}</button>
    </div>`;
}

export function openActions(kind, entry) {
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

async function send(command, message) {
  errorText.hidden = true;
  try {
    if (await change({ kind: current.kind, id: current.id, ...command })) {
      notify(message);
      dialog.close();
    }
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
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
    errorText.textContent = error.message;
    errorText.hidden = false;
  }
}

function chosenDays(form) {
  const choice = form.querySelector('input[name="days"]:checked')?.value;
  return choice === 'custom' ? form.elements.daysCustom.valueAsNumber : Number(choice);
}

body.addEventListener('change', (event) => {
  if (event.target.matches('[data-important]')) {
    const important = event.target.checked;
    send({ action: 'setImportant', important }, important ? t('Marked as important', 'Als wichtig markiert') : t('No longer important', 'Nicht mehr wichtig'));
    return;
  }
  if (event.target.name !== 'days') return;
  const custom = event.target.form.elements.daysCustom;
  custom.hidden = event.target.value !== 'custom';
  custom.required = !custom.hidden;
  if (!custom.hidden) custom.focus();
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
      await send({ action: 'postpone', occurrence: form.dataset.occurrence, days, scope },
        t('Postponed by ', 'Verschoben um ') + days + ' ' + (days === 1 ? t('day', 'Tag') : t('days', 'Tage')));
    }
    if (form.dataset.form === 'pause') {
      await send({ action: 'pause', from: form.elements.from.value, to: form.elements.to.value }, t('Paused', 'Pausiert'));
    }
  } finally {
    submit.disabled = false;
  }
});

body.addEventListener('click', (event) => {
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
        errorText.textContent = error.message;
        errorText.hidden = false;
      });
  } else if (quick === 'duplicate') {
    duplicate(entry);
  } else if (quick === 'template') {
    send({ action: 'saveTemplate', name: displayEntry(entry).title.slice(0, 60) }, t('Saved as a template. Pick it when you create a new entry.', 'Als Vorlage gespeichert. Wähle sie beim Anlegen eines neuen Eintrags.'));
  } else if (quick === 'skip') {
    const skip = button.dataset.skip === 'true';
    send({ action: 'skip', occurrence: button.dataset.occurrence, skip }, skip ? t('Date skipped', 'Termin ausgelassen') : t('Date restored', 'Termin wiederhergestellt'));
  } else if (quick === 'resume') {
    send({ action: 'resume' }, t('Pause ended', 'Pause beendet'));
  }
});
