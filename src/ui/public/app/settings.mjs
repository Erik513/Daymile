/**
 * Settings dialog with sections for device preferences (stored in this
 * browser) and planner settings (stored with your planner data).
 */
import { escapeHtml, flag, foldingGroup, formatDate, html, raw, timeZoneLabel } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { reloadApp } from './refresh.mjs';
import { PREFERENCE_OPTIONS, preferences, resetPreferences, setPreference } from './preferences.mjs';
import { change, restoreBackup, store } from './store.mjs';
import { installState, onInstallChange } from './install.mjs';
import { openInstallGuide } from './install-guide.mjs';
import { appBadgeSupported } from './reminders.mjs';
import { canShareBackup, downloadBackup, lastBackupLabel, shareBackup } from './backup.mjs';
import { KEEP_DAYS, listAutoBackups, readAutoBackup } from './autobackup.mjs';
import { confirmAction, deferWhileEditing, notify } from './dialogs.mjs';
import { PAGE_PREFERENCE, pageInfo, sortedCategories, visiblePages } from './views.mjs';
import { hasExamples, removeExamples } from './examples.mjs';
import { openHouseholdMenu } from './household-manage.mjs';
import { openTripsMenu } from './trips.mjs';

const dialog = document.querySelector('#settings');
const nav = dialog.querySelector('.settings-nav');
const panels = dialog.querySelector('.settings-panels');
/** Keep in sync with CATEGORY_COLORS in src/data/workspace-schema.mjs. */
const CATEGORY_COLORS = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet'];
let activeSection = 'general';
let categoryEditing;

/** One section for what applies everywhere, one per area (each with its own settings), then data and about. */
const sections = () => [
  { key: 'general', icon: 'globe', title: t('General', 'Allgemein') },
  { key: 'today', icon: 'today', title: t('Today', 'Heute') },
  { key: 'planner', icon: 'clock', title: t('Plan', 'Planen') },
  { key: 'household', icon: pageInfo('household').icon, title: pageInfo('household').title },
  { key: 'fitness', icon: pageInfo('fitness').icon, title: pageInfo('fitness').title },
  { key: 'trips', icon: pageInfo('trips').icon, title: pageInfo('trips').title },
  { key: 'data', icon: 'download', title: t('Data', 'Daten') },
  { key: 'about', icon: 'info', title: t('About', 'Über') }
];

/** Which groups are open (`section/group` → true or false); untouched groups: only the first one of a section. */
const groupState = new Map();

/** A group of settings that folds; untouched, only the first of a section is open. */
function settingsGroup(key, title, body, { count, first = false } = {}) {
  const id = activeSection + '/' + key;
  return foldingGroup(id, title, body, { count, open: groupState.get(id) ?? first });
}

function settingRow(label, hint, control, id) {
  // Switches carry their own id, so the visible label names them for screen readers.
  id ??= /id="(pref-[\w-]+)"/.exec(control)?.[1];
  return html`<div class="setting-row"><div class="setting-copy"><label${raw(id ? ' for="' + id + '"' : '')}>${label}</label>${raw(hint ? '<p class="hint">' + escapeHtml(hint) + '</p>' : '')}</div><div class="setting-control">${raw(control)}</div></div>`;
}

function preferenceSelect(key, labels) {
  const value = preferences()[key];
  return html`<select id="pref-${key}" data-preference="${key}">${raw(PREFERENCE_OPTIONS[key].filter((option) => Object.hasOwn(labels, option)).map((option) =>
    html`<option value="${option}"${flag('selected', option === value)}>${labels[option]}</option>`).join(''))}</select>`;
}

function preferenceSegments(key, labels) {
  const value = preferences()[key];
  return html`<div class="segmented" role="radiogroup">${raw(PREFERENCE_OPTIONS[key].map((option) =>
    html`<button type="button" role="radio" data-preference="${key}" data-value="${option}" aria-checked="${option === value}">${labels[option]}</button>`).join(''))}</div>`;
}

function preferenceSwitch(key) {
  return html`<label class="switch"><input type="checkbox" id="pref-${key}" data-preference="${key}"${flag('checked', preferences()[key])}></label>`;
}

function generalPanel() {
  const pages = Object.fromEntries(visiblePages().map((key) => [key, pageInfo(key).title]));
  const accents = PREFERENCE_OPTIONS.accent.map((accent) => html`<button type="button" class="swatch" role="radio" data-preference="accent" data-value="${accent}" data-accent="${accent}" aria-checked="${preferences().accent === accent}" aria-label="${accent}" title="${accent}"></button>`).join('');
  return settingsGroup('basics', t('Language and start', 'Sprache und Start'),
    settingRow(t('Language', 'Sprache'), '', preferenceSelect('language', { en: 'English', de: 'Deutsch' }), 'pref-language') +
    settingRow(t('Start page', 'Startseite'), t('The page Daymile opens with.', 'Die Seite, mit der Daymile startet.'),
      preferenceSelect('startPage', pages), 'pref-startPage') +
    settingRow(t('First day of the week', 'Erster Wochentag'), '',
      preferenceSegments('weekStart', { 1: t('Monday', 'Montag'), 7: t('Sunday', 'Sonntag') })), { first: true }) +
    settingsGroup('appearance', t('Appearance', 'Darstellung'),
      settingRow(t('Theme', 'Farbschema'), '', preferenceSegments('theme', { system: t('System', 'System'), light: t('Light', 'Hell'), dark: t('Dark', 'Dunkel') })) +
      settingRow(t('Accent color', 'Akzentfarbe'), '', html`<div class="swatches" role="radiogroup">${raw(accents)}</div>`) +
      settingRow(t('Density', 'Dichte'), t('Compact shows more entries at once.', 'Kompakt zeigt mehr Einträge auf einmal.'),
        preferenceSegments('density', { comfortable: t('Comfortable', 'Bequem'), compact: t('Compact', 'Kompakt') })));
}

/** The switch that shows or hides an area (its pages and its link in the navigation). */
const areaSwitch = (key, preference) => settingRow(t('Show this area', 'Bereich anzeigen'), pageInfo(key).description, preferenceSwitch(preference));

function todayPanel() {
  return settingsGroup('page', t('Today page', 'Seite „Heute“'),
      settingRow(t('Goals on Today', 'Ziele auf „Heute“'), t('How many goals to show below your tasks.', 'Wie viele Ziele unter den Aufgaben erscheinen.'),
        preferenceSelect('todayGoals', { 0: t('None', 'Keine'), 1: '1', 2: '2', 3: '3', 4: '4', 6: '6' }), 'pref-todayGoals') +
      settingRow(t('Show “Up next”', '„Als Nächstes“ anzeigen'), t('Preview the next upcoming routine.', 'Zeigt die nächste anstehende Routine.'),
        preferenceSwitch('showUpcoming')) +
      settingRow(t('Show completed entries', 'Erledigte Einträge anzeigen'), t('Finished entries stay at the bottom of “Do today”.', 'Erledigtes bleibt unten in „Heute erledigen“.'),
        preferenceSwitch('showCompletedToday')) +
      settingRow(t('Celebrate a finished day', 'Erledigten Tag feiern'), t('Confetti when everything for today is done.', 'Konfetti, wenn alles für heute erledigt ist.'),
        preferenceSwitch('celebrate')), { first: true }) +
    settingsGroup('reminders', t('Reminders', 'Erinnerungen'),
      settingRow(t('Daily summary', 'Tagesübersicht'), t('A short overview the first time you open Daymile each day.', 'Eine kurze Übersicht, wenn du Daymile am Tag zum ersten Mal öffnest.'),
        preferenceSwitch('dailySummary')) +
      settingRow(t('Counter on the app icon', 'Zähler auf dem App-Symbol'), appBadgeSupported() ?
        t('Shows how many entries are left for today on the installed app.', 'Zeigt auf der installierten App, wie viel heute noch offen ist.') :
        t('Not supported by this browser.', 'Wird von diesem Browser nicht unterstützt.'), preferenceSwitch('appBadge')) +
      html`<p class="hint reminder-note">${t('Notifications at a set time need a server and will follow later.', 'Benachrichtigungen zu einer festen Uhrzeit brauchen einen Server und kommen später.')}</p>`);
}

function fitnessPanel() {
  const dayEnd = store.data ? html`<form autocomplete="off" id="fitness-settings" class="stack">
    ${raw(settingRow(t('Fitness day ends', 'Fitness-Tag endet'), t('When weight, steps and marks count for the next day. Step counters start again at midnight.', 'Ab wann Körpergewicht, Schritte und Markierungen zum nächsten Tag zählen. Schrittzähler beginnen um Mitternacht neu.'),
      html`<select id="setting-fitnessDayEnd" name="fitnessDayEnd"><option value="midnight"${flag('selected', store.data.fitnessDayEnd !== 'planner')}>${t('At midnight', 'Um Mitternacht')}</option><option value="planner"${flag('selected', store.data.fitnessDayEnd === 'planner')}>${t('With the planner day', 'Mit dem Planertag')} (${store.data.dayStart})</option></select>`, 'setting-fitnessDayEnd'))}
    <p class="form-status" role="status" hidden></p></form>` : '';
  return areaSwitch('fitness', 'pageFitness') +
    settingsGroup('daily', t('Every day', 'Jeden Tag'),
      html`<p class="hint">${t('What you want to enter every day. A missing one shows as a number on Fitness in the navigation.', 'Was du jeden Tag eintragen willst. Fehlt etwas, zeigt Fitness in der Navigation eine Zahl.')}</p>` +
      settingRow(t('Steps required', 'Schritte sind Pflicht'), '', preferenceSwitch('fitnessNeedSteps')) +
      settingRow(t('Weight required', 'Körpergewicht ist Pflicht'), '', preferenceSwitch('fitnessNeedWeight')) +
      dayEnd, { first: true }) +
    settingsGroup('marks', t('Marks', 'Markierungen'),
      settingRow(t('Track alcohol', 'Alkohol erfassen'), t('Mark days with alcohol and see them in the statistics. Off: the mark and its figures are hidden; marks already set are kept.', 'Tage mit Alkohol markieren und in der Statistik sehen. Aus: Die Markierung und ihre Zahlen sind ausgeblendet; bereits gesetzte bleiben gespeichert.'),
        preferenceSwitch('fitnessAlcohol')));
}

function householdPanel() {
  return areaSwitch('household', 'pageHousehold') +
    settingRow(t('Manage household', 'Haushalt verwalten'), t('Households, categories and storage locations.', 'Haushalte, Kategorien und Lagerorte.'),
      html`<button type="button" class="button secondary" data-open-household>${raw(icon('home'))}${t('Open', 'Öffnen')}</button>`);
}

const tripsPanel = () => areaSwitch('trips', 'pageTrips') +
  settingRow(t('Your trips', 'Deine Reisen'), t('Open another trip, plan a new one or delete one.', 'Eine andere Reise öffnen, eine neue anlegen oder eine löschen.'),
    html`<button type="button" class="button secondary" data-open-trips>${raw(icon('trip'))}${t('Open', 'Öffnen')}</button>`);

function timeZones() {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const current = store.data?.timeZone;
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

function plannerPanel() {
  // Which lists of the Plan area are shown: one switch each.
  const pages = settingsGroup('pages', t('Lists', 'Listen'), ['tasks', 'routines', 'goals', 'events']
    .map((key) => settingRow(pageInfo(key).title, pageInfo(key).description, preferenceSwitch(PAGE_PREFERENCE[key]))).join(''));
  if (!store.data) return pages + html`<p class="hint">${t('Connect your workspace to change these settings.', 'Verbinde deinen Arbeitsbereich, um diese Einstellungen zu ändern.')}</p>`;
  const { timeZone, dayStart, dueSoonDays, taskRetentionDays } = store.data;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = timeZones().map((zone) => html`<option value="${zone}"${flag('selected', zone === timeZone)}>${timeZoneLabel(zone)}</option>`).join('');
  const form = html`<form autocomplete="off" id="planner-settings" class="stack">
    ${raw(settingRow(t('Time zone', 'Zeitzone'), t('Decides when a planner day begins and ends.', 'Bestimmt, wann ein Planertag beginnt und endet.'),
      html`<select id="setting-timeZone" name="timeZone">${raw(zones)}</select>${raw(deviceZone && deviceZone !== timeZone ?
        html`<button type="button" class="link small" data-use-device-zone="${deviceZone}">${t('Use ', 'Verwende ') + timeZoneLabel(deviceZone)}</button>` : '')}`, 'setting-timeZone'))}
    ${raw(settingRow(t('Day starts at', 'Tageswechsel um'), t('Until this time, completions count toward the previous day.', 'Bis zu dieser Uhrzeit zählt Erledigtes noch zum Vortag.'),
      html`<input id="setting-dayStart" name="dayStart" type="time" required value="${dayStart}">`, 'setting-dayStart'))}
    ${raw(settingRow(t('“Due soon”', '„Bald fällig“'), t('How many days before its due date an entry turns yellow (0: only on the day itself).', 'So viele Tage vor dem Fälligkeitstag wird ein Eintrag gelb (0: erst am Tag selbst).'),
      html`<div class="input-unit"><input id="setting-dueSoon" name="dueSoonDays" type="number" min="0" max="30" step="1" required value="${dueSoonDays}"><span>${t('days before', 'Tage vorher')}</span></div>`, 'setting-dueSoon'))}
    ${raw(settingRow(t('Delete completed tasks after', 'Erledigte Aufgaben löschen nach'), t('0 keeps them forever. Older ones are deleted right away.', '0 behält sie für immer. Ältere werden sofort gelöscht.'),
      html`<div class="input-unit"><input id="setting-taskRetentionDays" name="taskRetentionDays" type="number" min="0" max="3650" step="1" required value="${taskRetentionDays}"><span>${t('days', 'Tagen')}</span></div>`, 'setting-taskRetentionDays'))}
    <p class="form-status" role="status" hidden></p>
  </form>`;
  // Changes save right away, like the device settings.
  return settingsGroup('time', t('Day and time', 'Tag und Zeit'), form, { first: true }) + pages +
    settingsGroup('categories', t('Categories', 'Kategorien'), categoriesPanel(), { count: store.data.categories.length }) +
    settingsGroup('templates', t('Templates', 'Vorlagen'), templatesPanel(), { count: (store.data.templates ?? []).length });
}

function categoriesPanel() {
  if (!store.data) return html`<p class="hint">${t('Connect your workspace to manage categories.', 'Verbinde deinen Arbeitsbereich, um Kategorien zu verwalten.')}</p>`;
  const colorOptions = (selected) => CATEGORY_COLORS.map((color) => html`<button type="button" class="swatch small" role="radio" data-category-color="${color}" data-color="${color}" aria-checked="${color === selected}" aria-label="${color}" title="${color}"></button>`).join('');
  const editing = categoryEditing && store.data.categories.find(({ id }) => id === categoryEditing);
  const list = sortedCategories(store.data).map((category) => html`<li data-color="${category.color ?? 'slate'}">
      <span class="dot"></span><span class="category-name">${category.name}</span>
      <span class="count">${['tasks', 'routines', 'goals', 'events'].reduce((sum, list) => sum + store.data[list].filter((entry) => entry.categoryIds?.includes(category.id)).length, 0)}</span>
      <button type="button" class="icon-button" data-category-edit="${category.id}" aria-label="${t('Edit ', 'Bearbeiten: ') + category.name}">${raw(icon('edit'))}</button>
      <button type="button" class="icon-button danger" data-category-delete="${category.id}" aria-label="${t('Delete ', 'Löschen: ') + category.name}">${raw(icon('remove'))}</button>
    </li>`).join('');
  return html`<form autocomplete="off" id="category-form" class="panel stack">
      <label class="field">${editing ? t('Rename category', 'Kategorie umbenennen') : t('New category', 'Neue Kategorie')}
        <input name="name" required maxlength="48" value="${editing?.name ?? ''}" placeholder="${t('e.g. Health', 'z. B. Gesundheit')}"></label>
      <div class="field"><span class="label">${t('Color', 'Farbe')}</span><div class="swatches" role="radiogroup">${raw(colorOptions(editing?.color ?? 'blue'))}</div></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(editing ? html`<button type="button" class="button ghost" data-category-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${editing ? t('Save', 'Speichern') : t('Add category', 'Kategorie anlegen')}</button></div>
    </form>
    ${raw(list ? '<ul class="category-list">' + list + '</ul>' :
      html`<p class="hint">${t('Create categories to group tasks, routines, goals and events.', 'Lege Kategorien an, um Aufgaben, Routinen, Ziele und Termine zu gruppieren.')}</p>`)}`;
}

const KIND_NAMES = () => ({ task: t('Task', 'Aufgabe'), routine: t('Routine', 'Routine'), goal: t('Goal', 'Ziel') });

function templatesPanel() {
  if (!store.data) return html`<p class="hint">${t('Connect your workspace to manage templates.', 'Verbinde deinen Arbeitsbereich, um Vorlagen zu verwalten.')}</p>`;
  const names = KIND_NAMES();
  const list = (store.data.templates ?? []).map((template) => html`<li>
      <span class="kind-icon ${template.kind}">${raw(icon(template.kind))}</span><span class="category-name">${template.name}</span>
      <span class="count">${names[template.kind]}</span>
      <button type="button" class="icon-button danger" data-template-delete="${template.id}" aria-label="${t('Delete template ', 'Vorlage löschen: ') + template.name}">${raw(icon('remove'))}</button>
    </li>`).join('');
  return html`<p class="hint">${t('Templates start new tasks, routines and goals with the same settings. Save one from the ⋯ menu of an entry; pick it when you create a new entry.',
    'Vorlagen starten neue Aufgaben, Routinen und Ziele mit denselben Einstellungen. Speichere sie im ⋯-Menü eines Eintrags und wähle sie beim Anlegen eines neuen Eintrags.')}</p>` +
    (list ? '<ul class="category-list template-list">' + list + '</ul>' : html`<p class="hint">${t('No templates yet.', 'Noch keine Vorlagen.')}</p>`);
}

/** Fills the list of automatic copies (read from the browser's database). */
async function fillAutoBackups() {
  const target = panels.querySelector('#auto-backups');
  if (!target) return;
  let copies = [];
  try { copies = await listAutoBackups(); } catch { copies = null; }
  if (!panels.contains(target)) return;
  if (copies === null) {
    target.innerHTML = html`<p class="hint">${t('Automatic copies are not available in this browser.', 'Automatische Kopien sind in diesem Browser nicht verfügbar.')}</p>`;
    return;
  }
  target.innerHTML = copies.length ? '<ul class="auto-backup-list">' + copies.map(({ date, savedAt, size }) => html`<li>
      <span><strong>${formatDate(date)}</strong> <span class="hint">${new Date(savedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + ' · ' + Math.max(1, Math.round(size / 1024)) + ' KB'}</span></span>
      <span class="auto-backup-actions"><button type="button" class="button secondary small" data-auto-download="${date}">${raw(icon('download'))}${t('Download', 'Herunterladen')}</button>
      <button type="button" class="button ghost small" data-auto-restore="${date}">${t('Restore', 'Wiederherstellen')}</button></span></li>`).join('') + '</ul>' :
    html`<p class="hint">${t('The first copy appears a few seconds after your next change.', 'Die erste Kopie erscheint wenige Sekunden nach deiner nächsten Änderung.')}</p>`;
}

function dataPanel() {
  const note = html`<p class="scope-note">${raw(icon('info'))}${t('Your planner is stored only in this browser on this device. Clearing the browser data deletes it.',
    'Dein Planer ist nur in diesem Browser auf diesem Gerät gespeichert. Wer die Browserdaten löscht, löscht ihn mit.')}</p>`;
  const restore = settingRow(t('Restore backup', 'Sicherung einspielen'),
    t('Replaces everything in this browser with the backup, e.g. to move from your computer to your phone.',
      'Ersetzt alles in diesem Browser durch die Sicherung, z. B. um vom PC aufs Handy umzuziehen.'),
    html`<button type="button" class="button secondary" data-restore>${raw(icon('upload'))}${t('Choose file', 'Datei wählen')}</button>
      <input type="file" id="restore-file" accept=".json,application/json" hidden>`);
  const status = '<p class="form-status" id="data-status" role="status" hidden></p>';
  if (!store.data) return note + restore + status;
  return note + settingsGroup('backup', t('Backup', 'Sicherung'), settingRow(t('Download backup', 'Sicherung herunterladen'), t('A JSON copy of your complete planner.', 'Eine JSON-Kopie deines kompletten Planers.') + ' ' + lastBackupLabel(),
    html`<button type="button" class="button secondary" data-export>${raw(icon('download'))}${t('Download', 'Herunterladen')}</button>`) +
    (canShareBackup() ? settingRow(t('Share backup', 'Sicherung teilen'), t('Send the backup to Files, a cloud drive or another app.', 'Schicke die Sicherung an Dateien, einen Cloud-Speicher oder eine andere App.'),
      html`<button type="button" class="button secondary" data-share-backup>${raw(icon('upload'))}${t('Share', 'Teilen')}</button>`) : '') +
    restore +
    settingRow(t('Backup reminder', 'Sicherungs-Erinnerung'), t('A note on Today when your last backup is this old.', 'Ein Hinweis auf „Heute“, wenn die letzte Sicherung so alt ist.'),
      preferenceSelect('backupReminder', { 30: t('Every 30 days', 'Alle 30 Tage'), 14: t('Every 14 days', 'Alle 14 Tage'), 7: t('Every 7 days', 'Alle 7 Tage'), 0: t('Off', 'Aus') }), 'pref-backupReminder'), { first: true }) +
    settingsGroup('copies', t('Automatic copies', 'Automatische Kopien'), html`<p class="hint">${t('Daymile keeps a copy of the last ' + KEEP_DAYS + ' days in this browser, e.g. to undo a mistake. They disappear when the browser data is cleared, so they do not replace a downloaded backup.',
        'Daymile behält in diesem Browser eine Kopie der letzten ' + KEEP_DAYS + ' Tage, z. B. um einen Fehler rückgängig zu machen. Sie verschwinden, wenn die Browserdaten gelöscht werden, und ersetzen deshalb keine heruntergeladene Sicherung.')}</p>
      <div id="auto-backups"></div>`) +
    status;
}

function installRow() {
  const state = installState();
  if (state === 'installed') return '';
  return settingRow(t('Install as app', 'Als App installieren'),
    t('Start Daymile from your home screen, even offline. Step-by-step for Android, iPhone and computer.',
      'Daymile vom Startbildschirm starten, auch offline. Schritt für Schritt für Android, iPhone und Computer.'),
    html`<button type="button" class="button primary" data-install>${raw(icon('download'))}${t('Show guide', 'Anleitung')}</button>`);
}

function aboutPanel() {
  const examples = hasExamples();
  return html`<div class="about-brand"><img src="./mark.svg" width="48" height="48" alt=""><div><strong>Daymile</strong>
      <p class="hint">${t('Personal planner for tasks, routines, goals and events.', 'Persönlicher Planer für Aufgaben, Routinen, Ziele und Termine.')}</p></div></div>
    ${raw(installRow())}
    ${raw(settingRow(t('Reload app', 'App neu laden'), t('Loads the latest version. You can also pull down at the top of a page.', 'Lädt die neueste Version. Du kannst auch oben auf einer Seite nach unten ziehen.'),
      html`<button type="button" class="button secondary" data-reload-app>${raw(icon('refresh'))}${t('Reload', 'Neu laden')}</button>`))}
    ${raw(examples ? settingRow(t('Example entries', 'Beispieleinträge'), t('Remove the built-in examples. Edited examples are kept.', 'Entfernt die mitgelieferten Beispiele. Bearbeitete bleiben erhalten.'),
      html`<button type="button" class="button secondary" data-clear-examples>${t('Remove examples', 'Beispiele entfernen')}</button>`) : '')}
    ${raw(settingRow(t('Reset this device', 'Gerät zurücksetzen'), t('Restore language, appearance and layout defaults in this browser.', 'Setzt Sprache, Darstellung und Layout in diesem Browser zurück.'),
      html`<button type="button" class="button ghost" data-reset-preferences>${t('Reset', 'Zurücksetzen')}</button>`))}`;
}

const panelRenderers = { general: generalPanel, today: todayPanel, planner: plannerPanel, fitness: fitnessPanel, household: householdPanel, trips: tripsPanel, data: dataPanel, about: aboutPanel };

function renderNav() {
  nav.innerHTML = sections().map(({ key, icon: name, title }) => html`<button type="button" role="tab" data-section="${key}" aria-selected="${key === activeSection}"${raw(key === activeSection ? '' : ' tabindex="-1"')}>${raw(icon(name))}<span>${title}</span></button>`).join('');
}

function renderPanel() {
  // Keep open what is open now (also when the 'toggle' event has not arrived yet).
  for (const group of panels.querySelectorAll('[data-group]')) groupState.set(group.dataset.group, group.open);
  if (!sections().some(({ key }) => key === activeSection)) activeSection = 'general';
  const section = sections().find(({ key }) => key === activeSection);
  panels.innerHTML = html`<h3 class="panel-title">${section.title}</h3>` + panelRenderers[activeSection]();
  if (activeSection === 'data') fillAutoBackups();
}

/** Re-renders the visible settings, keeping unsaved planner form input and never replacing a field in use. */
export function renderSettings() {
  if (dialog.open) renderWhenIdle();
}

const renderWhenIdle = deferWhileEditing(panels, () => {
  if (!dialog.open) return;
  const dirty = [...panels.querySelectorAll('#planner-settings, #fitness-settings')].some((form) =>
    [...form.elements].some((element) => element.name && element.value !== element.defaultValue));
  if (dirty) return;
  const focused = document.activeElement;
  const focusKey = panels.contains(focused) ? focused.dataset.preference : null;
  renderNav();
  renderPanel();
  if (focusKey) panels.querySelector(`[data-preference="${focusKey}"]`)?.focus();
});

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

// Remember which groups are open, so a re-render keeps them as they are ('toggle' does not bubble).
panels.addEventListener('toggle', (event) => {
  const { group } = event.target.dataset ?? {};
  if (group) groupState.set(group, event.target.open);
}, true);

/* ----- Device preferences ----- */

panels.addEventListener('change', (event) => {
  const plannerForm = event.target.closest('#planner-settings, #fitness-settings');
  if (plannerForm && event.target.name) return void savePlannerSettings(plannerForm);
  const { preference } = event.target.dataset;
  if (!preference) return;
  const input = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
  const option = PREFERENCE_OPTIONS[preference].find((value) => String(value) === String(input));
  setPreference(preference, option);
});

/* ----- Clicks inside panels ----- */

panels.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { preference, value, categoryColor, categoryEdit, categoryDelete, useDeviceZone, templateDelete, autoRestore, autoDownload } = target.dataset;
  if (preference && value !== undefined) {
    setPreference(preference, PREFERENCE_OPTIONS[preference].find((option) => String(option) === value));
    return;
  }
  if ('openHousehold' in target.dataset) {
    // The household is managed in its own area: go there and open its menu.
    dialog.close();
    if (!location.hash.match(/^#(shopping|stock)$/)) location.hash = '#stock';
    openHouseholdMenu();
    return;
  }
  if ('openTrips' in target.dataset) {
    dialog.close();
    if (!location.hash.startsWith('#trip')) location.hash = '#trips';
    openTripsMenu();
    return;
  }
  if ('export' in target.dataset) {
    downloadBackup();
    renderSettings();
    return;
  }
  if (templateDelete) {
    change({ action: 'deleteTemplate', id: templateDelete }).then(() => notify(t('Template deleted', 'Vorlage gelöscht'))).catch((error) => notify(error.message, 'error'));
    return;
  }
  if ('shareBackup' in target.dataset) {
    shareBackup().then((shared) => { if (shared) { notify(t('Backup shared', 'Sicherung geteilt')); renderSettings(); } }).catch(() => notify(t('Sharing is not possible here.', 'Teilen ist hier nicht möglich.'), 'error'));
    return;
  }
  if (autoDownload || autoRestore) {
    readAutoBackup(autoDownload || autoRestore).then(async (file) => {
      if (!file) return;
      if (autoDownload) {
        const link = document.createElement('a');
        link.download = file.name;
        link.href = URL.createObjectURL(file);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        return;
      }
      if (!confirm(t('Replace all data in this browser with the copy of ' + formatDate(autoRestore) + '? This cannot be undone.',
        'Alle Daten in diesem Browser durch die Kopie vom ' + formatDate(autoRestore) + ' ersetzen? Das lässt sich nicht rückgängig machen.'))) return;
      await restoreBackup(file);
      notify(t('Backup restored', 'Sicherung eingespielt'));
    }).catch((error) => notify(error.message, 'error'));
    return;
  }
  if ('install' in target.dataset) return openInstallGuide();
  if ('restore' in target.dataset) return panels.querySelector('#restore-file').click();
  if (useDeviceZone) {
    const select = panels.querySelector('#setting-timeZone');
    select.value = useDeviceZone;
    target.remove();
    savePlannerSettings(select.form);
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
    removeExamples();
    return;
  }
  if ('reloadApp' in target.dataset) {
    reloadApp();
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
  if (submit) submit.disabled = true;
  try {
    if (form.id === 'planner-settings' || form.id === 'fitness-settings') await savePlannerSettings(form);
    if (form.id === 'category-form') await saveCategoryForm(form);
  } finally {
    if (submit) submit.disabled = false;
  }
});

/** Saves the workspace settings of a form (Plan: day and time; Fitness: when its day ends); the rest stays as it is. */
async function savePlannerSettings(form) {
  const status = form.querySelector('.form-status');
  status.hidden = true;
  if (!form.reportValidity()) return;
  const { timeZone, dayStart, dueSoonDays, taskRetentionDays, fitnessDayEnd } = store.data;
  const settings = { timeZone, dayStart, dueSoonDays, taskRetentionDays, fitnessDayEnd };
  for (const element of form.elements) {
    if (element.name in settings) settings[element.name] = element.type === 'number' ? element.valueAsNumber : element.value;
  }
  try {
    const saved = await change({ action: 'saveSettings', settings });
    if (!saved) return;
    for (const element of form.elements) {
      if ('defaultValue' in element) element.defaultValue = element.value;
      if (element.options) for (const option of element.options) option.defaultSelected = option.selected;
    }
    notify(t('Saved', 'Gespeichert'));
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


panels.addEventListener('change', async (event) => {
  if (event.target.id !== 'restore-file') return;
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  const question = t('Replace all data in this browser with “' + file.name + '”? This cannot be undone.',
    'Alle Daten in diesem Browser durch „' + file.name + '“ ersetzen? Das lässt sich nicht rückgängig machen.');
  if (!confirm(question)) return;
  const status = panels.querySelector('#data-status');
  try {
    await restoreBackup(file);
    notify(t('Backup restored', 'Sicherung eingespielt'));
  } catch (error) {
    status.textContent = error.message;
    status.dataset.error = 'true';
    status.hidden = false;
  }
});

onInstallChange(() => renderSettings());
