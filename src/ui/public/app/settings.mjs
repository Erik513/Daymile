/**
 * Settings dialog with sections for device preferences (stored in this
 * browser) and workspace settings (stored with the planner, all devices).
 */
import { CATEGORY_COLORS } from '../data/workspace-schema.mjs';
import { escapeHtml, html, raw, timeZoneLabel } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { PREFERENCE_OPTIONS, preferences, resetPreferences, setPreference } from './preferences.mjs';
import { busy, change, clearData, drive, localPreview, refresh, setStatus, store, withStorage } from './store.mjs';
import { confirmAction, notify } from './dialogs.mjs';
import { pageInfo, sortedCategories } from './views.mjs';

const dialog = document.querySelector('#settings');
const nav = dialog.querySelector('.settings-nav');
const panels = dialog.querySelector('.settings-panels');
let activeSection = 'general';
let categoryEditing;

const sections = () => [
  { key: 'general', icon: 'globe', title: t('General', 'Allgemein') },
  { key: 'appearance', icon: 'palette', title: t('Appearance', 'Darstellung') },
  { key: 'planner', icon: 'clock', title: t('Planner', 'Planer') },
  { key: 'categories', icon: 'tag', title: t('Categories', 'Kategorien') },
  { key: 'sync', icon: 'cloud', title: t('Data & sync', 'Daten & Sync') },
  { key: 'about', icon: 'info', title: t('About', 'Über') }
];

const deviceNote = () => html`<p class="scope-note">${raw(icon('info'))}${t('Saved in this browser only.', 'Wird nur in diesem Browser gespeichert.')}</p>`;
const syncedNote = () => html`<p class="scope-note">${raw(icon('cloud'))}${t('Applies to all your devices.', 'Gilt auf allen deinen Geräten.')}</p>`;

function settingRow(label, hint, control, id) {
  return html`<div class="setting-row"><div class="setting-copy"><label${raw(id ? ' for="' + id + '"' : '')}>${label}</label>${raw(hint ? '<p class="hint">' + escapeHtml(hint) + '</p>' : '')}</div><div class="setting-control">${raw(control)}</div></div>`;
}

function preferenceSelect(key, labels) {
  const value = preferences()[key];
  return html`<select id="pref-${key}" data-preference="${key}">${raw(PREFERENCE_OPTIONS[key].map((option) =>
    html`<option value="${option}"${raw(option === value ? ' selected' : '')}>${labels[option]}</option>`).join(''))}</select>`;
}

function preferenceSegments(key, labels) {
  const value = preferences()[key];
  return html`<div class="segmented" role="radiogroup">${raw(PREFERENCE_OPTIONS[key].map((option) =>
    html`<button type="button" role="radio" data-preference="${key}" data-value="${option}" aria-checked="${option === value}">${labels[option]}</button>`).join(''))}</div>`;
}

function preferenceSwitch(key) {
  return html`<label class="switch"><input type="checkbox" data-preference="${key}"${raw(preferences()[key] ? ' checked' : '')}><span class="sr-only">${key}</span></label>`;
}

function generalPanel() {
  const pages = Object.fromEntries(['today', 'tasks', 'routines', 'goals'].map((key) => [key, pageInfo(key).title]));
  return deviceNote() +
    settingRow(t('Language', 'Sprache'), '', preferenceSelect('language', { en: 'English', de: 'Deutsch' }), 'pref-language') +
    settingRow(t('Start page', 'Startseite'), t('The page Daymile opens with.', 'Die Seite, mit der Daymile startet.'),
      preferenceSelect('startPage', pages), 'pref-startPage') +
    settingRow(t('First day of the week', 'Erster Wochentag'), t('Order of weekdays in the routine editor.', 'Reihenfolge der Wochentage im Routinen-Editor.'),
      preferenceSegments('weekStart', { 1: t('Monday', 'Montag'), 7: t('Sunday', 'Sonntag') })) +
    html`<h3 class="settings-subhead">${t('Today page', 'Seite „Heute“')}</h3>` +
    settingRow(t('Goals on Today', 'Ziele auf „Heute“'), t('How many goals to show below your tasks.', 'Wie viele Ziele unter den Aufgaben erscheinen.'),
      preferenceSelect('todayGoals', { 0: t('None', 'Keine'), 1: '1', 2: '2', 3: '3', 4: '4', 6: '6' }), 'pref-todayGoals') +
    settingRow(t('Show “Up next”', '„Als Nächstes“ anzeigen'), t('Preview the next upcoming routine.', 'Zeigt die nächste anstehende Routine.'),
      preferenceSwitch('showUpcoming')) +
    settingRow(t('Show completed entries', 'Erledigte Einträge anzeigen'), t('Keep finished items visible on Today.', 'Erledigtes bleibt auf „Heute“ sichtbar.'),
      preferenceSwitch('showCompletedToday'));
}

function appearancePanel() {
  const accents = PREFERENCE_OPTIONS.accent.map((accent) => html`<button type="button" class="swatch" role="radio" data-preference="accent" data-value="${accent}" data-accent="${accent}" aria-checked="${preferences().accent === accent}" aria-label="${accent}" title="${accent}"></button>`).join('');
  return deviceNote() +
    settingRow(t('Theme', 'Farbschema'), '', preferenceSegments('theme', { system: t('System', 'System'), light: t('Light', 'Hell'), dark: t('Dark', 'Dunkel') })) +
    settingRow(t('Accent color', 'Akzentfarbe'), '', html`<div class="swatches" role="radiogroup">${raw(accents)}</div>`) +
    settingRow(t('Density', 'Dichte'), t('Compact shows more entries at once.', 'Kompakt zeigt mehr Einträge auf einmal.'),
      preferenceSegments('density', { comfortable: t('Comfortable', 'Bequem'), compact: t('Compact', 'Kompakt') }));
}

function timeZones() {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const current = store.data?.timeZone;
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

function plannerPanel() {
  if (!store.data) return html`<p class="hint">${t('Connect your workspace to change these settings.', 'Verbinde deinen Arbeitsbereich, um diese Einstellungen zu ändern.')}</p>`;
  const { timeZone, dayStart, dueSoon, taskRetentionDays } = store.data;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = timeZones().map((zone) => html`<option value="${zone}"${raw(zone === timeZone ? ' selected' : '')}>${timeZoneLabel(zone)}</option>`).join('');
  return syncedNote() + html`<form id="planner-settings" class="stack">
    ${raw(settingRow(t('Time zone', 'Zeitzone'), t('Decides when a planner day begins and ends.', 'Bestimmt, wann ein Planertag beginnt und endet.'),
      html`<select id="setting-timeZone" name="timeZone">${raw(zones)}</select>${raw(deviceZone && deviceZone !== timeZone ?
        html`<button type="button" class="link small" data-use-device-zone="${deviceZone}">${t('Use ', 'Verwende ') + timeZoneLabel(deviceZone)}</button>` : '')}`, 'setting-timeZone'))}
    ${raw(settingRow(t('Day starts at', 'Tageswechsel um'), t('Until this time, completions count toward the previous day.', 'Bis zu dieser Uhrzeit zählt Erledigtes noch zum Vortag.'),
      html`<input id="setting-dayStart" name="dayStart" type="time" required value="${dayStart}">`, 'setting-dayStart'))}
    ${raw(settingRow(t('“Due soon” threshold', 'Schwelle „Bald fällig“'), t('Share of the time window that is left when an entry turns yellow.', 'Anteil der verbleibenden Zeit, ab dem ein Eintrag gelb wird.'),
      html`<div class="input-unit"><input id="setting-dueSoon" name="dueSoon" type="number" min="1" max="99" step="1" required value="${dueSoon}"><span>%</span></div>`, 'setting-dueSoon'))}
    ${raw(settingRow(t('Delete completed tasks after', 'Erledigte Aufgaben löschen nach'), t('0 keeps them forever. Saving deletes tasks that are already older.', '0 behält sie für immer. Beim Speichern werden ältere sofort gelöscht.'),
      html`<div class="input-unit"><input id="setting-taskRetentionDays" name="taskRetentionDays" type="number" min="0" max="3650" step="1" required value="${taskRetentionDays}"><span>${t('days', 'Tagen')}</span></div>`, 'setting-taskRetentionDays'))}
    <div class="form-footer"><p class="form-status" role="status" hidden></p><button type="submit" class="button primary">${t('Save changes', 'Änderungen speichern')}</button></div>
  </form>`;
}

function categoriesPanel() {
  if (!store.data) return html`<p class="hint">${t('Connect your workspace to manage categories.', 'Verbinde deinen Arbeitsbereich, um Kategorien zu verwalten.')}</p>`;
  const colorOptions = (selected) => CATEGORY_COLORS.map((color) => html`<button type="button" class="swatch small" role="radio" data-category-color="${color}" data-color="${color}" aria-checked="${color === selected}" aria-label="${color}" title="${color}"></button>`).join('');
  const editing = categoryEditing && store.data.categories.find(({ id }) => id === categoryEditing);
  const list = sortedCategories(store.data).map((category) => html`<li data-color="${category.color ?? 'slate'}">
      <span class="dot"></span><span class="category-name">${category.name}</span>
      <span class="count">${['tasks', 'routines', 'goals'].reduce((sum, list) => sum + store.data[list].filter((entry) => entry.categoryId === category.id).length, 0)}</span>
      <button type="button" class="icon-button" data-category-edit="${category.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + category.name}">${raw(icon('edit'))}</button>
      <button type="button" class="icon-button danger" data-category-delete="${category.id}" aria-label="${t('Delete ', 'Löschen: ') + category.name}">${raw(icon('remove'))}</button>
    </li>`).join('');
  return syncedNote() + html`<form id="category-form" class="panel stack">
      <label class="field">${editing ? t('Rename category', 'Kategorie umbenennen') : t('New category', 'Neue Kategorie')}
        <input name="name" required maxlength="48" value="${editing?.name ?? ''}" placeholder="${t('e.g. Health', 'z. B. Gesundheit')}"></label>
      <div class="field"><span class="label">${t('Color', 'Farbe')}</span><div class="swatches" role="radiogroup">${raw(colorOptions(editing?.color ?? 'blue'))}</div></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(editing ? html`<button type="button" class="button ghost" data-category-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${editing ? t('Save', 'Speichern') : t('Add category', 'Kategorie anlegen')}</button></div>
    </form>
    ${raw(list ? '<ul class="category-list">' + list + '</ul>' :
      html`<p class="hint">${t('Create categories to group tasks, routines and goals.', 'Lege Kategorien an, um Aufgaben, Routinen und Ziele zu gruppieren.')}</p>`)}`;
}

function syncPanel() {
  const connected = drive?.connected();
  const available = Boolean(drive?.configured);
  const disabled = raw(busy() ? ' disabled' : '');
  let intro;
  if (localPreview) {
    intro = t('This is a local preview. Entries are stored on this computer.', 'Dies ist eine lokale Vorschau. Einträge werden auf diesem Computer gespeichert.');
  } else if (drive && !available) {
    intro = t('Phone sync becomes available once Google Drive is enabled for this version.', 'Der Handy-Abgleich wird verfügbar, sobald Google Drive für diese Version freigeschaltet ist.');
  } else if (drive) {
    intro = connected ? t('Your planner is stored in your own Google Drive and syncs across devices.', 'Dein Planer liegt in deinem eigenen Google Drive und wird zwischen Geräten abgeglichen.') :
      t('Connect Google Drive to load and sync your planner.', 'Verbinde Google Drive, um deinen Planer zu laden und abzugleichen.');
  } else {
    intro = t('Your planner is stored on your Daymile server. Sign in with the same credentials on every device.', 'Dein Planer liegt auf deinem Daymile-Server. Melde dich auf jedem Gerät mit denselben Zugangsdaten an.');
  }
  const statusLabel = { connecting: t('Connecting', 'Verbinde'), online: t('Synced', 'Synchronisiert'), offline: t('Connection lost', 'Verbindung unterbrochen'),
    saving: t('Saving …', 'Speichert …'), check: t('Check your last change', 'Letzte Änderung prüfen'), connect: t('Not connected', 'Nicht verbunden') }[store.syncMode];
  const actions = [];
  if (available && !connected) actions.push(html`<button type="button" class="button primary" data-storage="connect"${disabled}>${raw(icon('cloud'))}${t('Connect Google Drive', 'Google Drive verbinden')}</button>`);
  if (!drive || connected) actions.push(html`<button type="button" class="button secondary" data-storage="refresh"${disabled}>${raw(icon('sync'))}${t('Reload latest data', 'Aktuellen Stand laden')}</button>`);
  if (connected) actions.push(html`<button type="button" class="button ghost" data-storage="disconnect"${disabled}>${t('Disconnect', 'Verbindung trennen')}</button>`);
  const backups = store.data && (!drive || connected) ? html`<h3 class="settings-subhead">${t('Backups', 'Sicherungen')}</h3>
    ${raw(settingRow(t('Download backup', 'Sicherung herunterladen'), t('A JSON copy of your complete planner.', 'Eine JSON-Kopie deines kompletten Planers.'),
      html`<button type="button" class="button secondary" data-storage="export"${disabled}>${raw(icon('download'))}${t('Download', 'Herunterladen')}</button>`))}
    ${raw(drive ? settingRow(t('Restore backup', 'Sicherung einspielen'), t('Only possible before your first edit in a new Drive account.', 'Nur vor der ersten Änderung in einem neuen Drive-Konto möglich.'),
      html`<button type="button" class="button secondary" data-storage="import"${disabled}>${raw(icon('upload'))}${t('Restore', 'Einspielen')}</button>`) : '')}` : '';
  const guide = drive || localPreview ? html`<details class="panel disclosure"${raw(available && !connected ? ' open' : '')}>
      <summary>${t('Use Daymile on your phone', 'Daymile am Handy nutzen')}</summary>
      <ol class="steps">
        <li><strong>${t('Connect on your computer', 'Am Computer verbinden')}</strong><span>${t('Choose “Connect Google Drive” and allow access.', 'Wähle „Google Drive verbinden“ und erlaube den Zugriff.')}</span></li>
        <li><strong>${t('Connect on your phone', 'Am Handy verbinden')}</strong><span>${t('Open the same Daymile address and sign in with the same Google account.', 'Öffne dieselbe Daymile-Adresse und melde dich mit demselben Google-Konto an.')}</span></li>
        <li><strong>${t('Test the sync', 'Abgleich testen')}</strong><span>${t('Add a task on one device, then choose “Reload latest data” on the other.', 'Lege auf einem Gerät eine Aufgabe an und wähle auf dem anderen „Aktuellen Stand laden“.')}</span></li>
      </ol>
      ${raw(localPreview ? html`<a class="button secondary" href="./setup.html" target="_blank" rel="noopener noreferrer">${t('Open online setup guide', 'Online-Einrichtung öffnen')}</a>` : '')}
    </details>` : '';
  return html`<div class="sync-status-card" data-mode="${store.syncMode}"><span class="status-dot"></span><div><strong>${statusLabel}</strong><p class="hint">${intro}</p></div></div>
    <div class="button-row">${raw(actions.join(''))}</div>
    <p class="form-status" id="storage-feedback" role="status" hidden></p>
    ${raw(backups)}${raw(guide)}`;
}

function aboutPanel() {
  const examples = store.data && ['tasks', 'routines', 'goals'].some((list) => store.data[list].some((entry) => entry.sample));
  return html`<div class="about-brand"><img src="./mark.svg" width="48" height="48" alt=""><div><strong>Daymile</strong>
      <p class="hint">${t('Personal planner for tasks, routines and goals.', 'Persönlicher Planer für Aufgaben, Routinen und Ziele.')}</p></div></div>
    ${raw(examples ? settingRow(t('Example entries', 'Beispieleinträge'), t('Remove the built-in examples. Edited examples are kept.', 'Entfernt die mitgelieferten Beispiele. Bearbeitete bleiben erhalten.'),
      html`<button type="button" class="button secondary" data-clear-examples>${t('Remove examples', 'Beispiele entfernen')}</button>`) : '')}
    ${raw(settingRow(t('Reset this device', 'Gerät zurücksetzen'), t('Restore language, appearance and layout defaults in this browser.', 'Setzt Sprache, Darstellung und Layout in diesem Browser zurück.'),
      html`<button type="button" class="button ghost" data-reset-preferences>${t('Reset', 'Zurücksetzen')}</button>`))}
    ${raw(drive ? html`<div class="button-row"><a class="link" href="./privacy.html">${t('Privacy policy', 'Datenschutz')}</a><a class="link" href="./terms.html">${t('Terms of use', 'Nutzungsbedingungen')}</a></div>` : '')}`;
}

const panelRenderers = { general: generalPanel, appearance: appearancePanel, planner: plannerPanel, categories: categoriesPanel, sync: syncPanel, about: aboutPanel };

function renderNav() {
  nav.innerHTML = sections().map(({ key, icon: name, title }) => html`<button type="button" role="tab" data-section="${key}" aria-selected="${key === activeSection}"${raw(key === activeSection ? '' : ' tabindex="-1"')}>${raw(icon(name))}<span>${title}</span></button>`).join('');
}

function renderPanel() {
  const section = sections().find(({ key }) => key === activeSection);
  panels.innerHTML = html`<h3 class="panel-title">${section.title}</h3>` + panelRenderers[activeSection]();
}

/** Re-renders the visible settings, keeping unsaved planner form input. */
export function renderSettings() {
  if (!dialog.open) return;
  const plannerForm = panels.querySelector('#planner-settings');
  const dirty = plannerForm && [...plannerForm.elements].some((element) => element.name && element.value !== element.defaultValue);
  if (dirty) return;
  const focused = document.activeElement;
  const focusKey = panels.contains(focused) ? focused.dataset.storage ?? focused.dataset.preference : null;
  renderNav();
  renderPanel();
  if (focusKey) panels.querySelector(`[data-storage="${focusKey}"], [data-preference="${focusKey}"]`)?.focus();
}

export function openSettings(section = activeSection) {
  activeSection = section;
  categoryEditing = undefined;
  if (!dialog.open) dialog.showModal();
  renderNav();
  renderPanel();
  nav.querySelector('[aria-selected="true"]')?.focus();
}

function selectSection(key) {
  activeSection = key;
  categoryEditing = undefined;
  renderNav();
  renderPanel();
}

nav.addEventListener('click', (event) => {
  const button = event.target.closest('[data-section]');
  if (button) selectSection(button.dataset.section);
});

nav.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  const keys = sections().map(({ key }) => key);
  const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
  selectSection(keys[(keys.indexOf(activeSection) + step + keys.length) % keys.length]);
  nav.querySelector('[aria-selected="true"]').focus();
  event.preventDefault();
});

/* ----- Device preferences ----- */

panels.addEventListener('change', (event) => {
  const { preference } = event.target.dataset;
  if (!preference) return;
  const input = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
  const option = PREFERENCE_OPTIONS[preference].find((value) => String(value) === String(input));
  setPreference(preference, option);
});

/* ----- Clicks inside panels ----- */

const storageActions = {
  connect: () => connectDrive(),
  refresh: () => withStorage(async () => {
    await store.syncRun;
    if (await refresh(true)) storageMessage(t('Latest data loaded.', 'Der aktuelle Stand wurde geladen.'));
  }, (message) => storageMessage(message, true)),
  disconnect: () => withStorage(async () => {
    await store.syncRun;
    drive.disconnect();
    clearData();
    setStatus('connect');
  }, (message) => storageMessage(message, true)),
  export: () => withStorage(async () => {
    await store.syncRun;
    if (!await refresh(true)) return;
    const link = document.createElement('a');
    link.download = 'daymile-' + store.data.today + '.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(store.data, null, 2)], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }, (message) => storageMessage(message, true)),
  import: () => document.querySelector('#import-file').click()
};

panels.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { preference, value, storage, categoryColor, categoryEdit, categoryDelete, useDeviceZone } = target.dataset;
  if (preference && value !== undefined) {
    setPreference(preference, PREFERENCE_OPTIONS[preference].find((option) => String(option) === value));
    return;
  }
  if (storage) return storageActions[storage]();
  if (useDeviceZone) {
    const select = panels.querySelector('#setting-timeZone');
    select.value = useDeviceZone;
    target.remove();
    return;
  }
  if (categoryColor) {
    for (const swatch of target.parentElement.children) swatch.setAttribute('aria-checked', String(swatch === target));
    return;
  }
  if (categoryEdit) {
    categoryEditing = categoryEdit;
    renderPanel();
    panels.querySelector('#category-form [name="name"]').select();
    return;
  }
  if ('categoryCancel' in target.dataset) {
    categoryEditing = undefined;
    renderPanel();
    return;
  }
  if (categoryDelete) {
    const category = store.data.categories.find(({ id }) => id === categoryDelete);
    if (!category) return;
    confirmAction({
      command: { action: 'deleteCategory', id: category.id },
      title: t('Delete category?', 'Kategorie löschen?'),
      text: t('“' + category.name + '” will be deleted. Its entries stay in your planner without a category.',
        '„' + category.name + '“ wird gelöscht. Zugeordnete Einträge bleiben ohne Kategorie erhalten.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Category deleted', 'Kategorie gelöscht')
    });
    return;
  }
  if ('clearExamples' in target.dataset) {
    confirmAction({
      command: { action: 'clearExamples' },
      title: t('Remove examples?', 'Beispiele entfernen?'),
      text: t('Daymile removes the built-in examples. Your own entries and edited examples are kept.',
        'Daymile löscht die mitgelieferten Beispiele. Eigene und bearbeitete Einträge bleiben erhalten.'),
      done: t('Examples removed', 'Beispiele entfernt')
    });
    return;
  }
  if ('resetPreferences' in target.dataset) {
    resetPreferences();
    notify(t('Device settings reset', 'Geräteeinstellungen zurückgesetzt'));
  }
});

/* ----- Forms inside panels ----- */

panels.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    if (form.id === 'planner-settings') await savePlannerSettings(form);
    if (form.id === 'category-form') await saveCategoryForm(form);
  } finally {
    submit.disabled = false;
  }
});

async function savePlannerSettings(form) {
  const status = form.querySelector('.form-status');
  const { timeZone, dayStart, dueSoon, taskRetentionDays } = form.elements;
  status.hidden = true;
  try {
    const saved = await change({ action: 'saveSettings', settings: {
      timeZone: timeZone.value, dayStart: dayStart.value,
      dueSoon: dueSoon.valueAsNumber, taskRetentionDays: taskRetentionDays.valueAsNumber
    } });
    if (!saved) return;
    for (const element of form.elements) if ('defaultValue' in element) element.defaultValue = element.value;
    for (const option of timeZone.options) option.defaultSelected = option.selected;
    notify(t('Settings saved', 'Einstellungen gespeichert'));
  } catch (error) {
    status.textContent = error.message;
    status.dataset.error = 'true';
    status.hidden = false;
  }
}

async function saveCategoryForm(form) {
  const errorText = form.querySelector('.form-error');
  const color = form.querySelector('[data-category-color][aria-checked="true"]')?.dataset.categoryColor;
  errorText.hidden = true;
  try {
    if (await change({ action: 'saveCategory', id: categoryEditing, name: form.elements.name.value, color })) {
      notify(categoryEditing ? t('Category saved', 'Kategorie gespeichert') : t('Category added', 'Kategorie angelegt'));
      categoryEditing = undefined;
      renderPanel();
      panels.querySelector('#category-form [name="name"]').focus();
    }
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
  }
}

/* ----- Storage ----- */

function storageMessage(message, failed = false) {
  const feedback = panels.querySelector('#storage-feedback');
  if (!dialog.open || !feedback) {
    notify(message, failed ? 'error' : 'info');
    return;
  }
  feedback.textContent = message;
  feedback.dataset.error = String(failed);
  feedback.hidden = false;
}

export function connectDrive() {
  return withStorage(async () => {
    await drive.connect();
    await store.syncRun;
    clearData();
    setStatus('connecting');
    if (await refresh(true)) storageMessage(t('Google Drive connected.', 'Google Drive ist verbunden.'));
  }, (message) => storageMessage(message, true));
}

const importFile = document.querySelector('#import-file');
importFile.addEventListener('change', () => {
  const [file] = importFile.files;
  importFile.value = '';
  if (!file) return;
  withStorage(async () => {
    await store.syncRun;
    if (file.size > 2_000_000) throw new Error('invalid_workspace');
    let snapshot;
    try { snapshot = JSON.parse(await file.text()); } catch { throw new Error('invalid_workspace'); }
    await drive.import(snapshot);
    if (await refresh(true)) storageMessage(t('Backup restored.', 'Sicherung eingespielt.'));
  }, (message) => storageMessage(message, true));
});

dialog.addEventListener('close', () => {
  if (location.hash === '#sync') history.replaceState(history.state, '', '#' + preferences().startPage);
});
