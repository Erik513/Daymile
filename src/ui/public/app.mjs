const paths = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  routine: '<path d="m16 2 4 4-4 4M4 11V9a3 3 0 0 1 3-3h13M8 22l-4-4 4-4m12-1v2a3 3 0 0 1-3 3H4"/>',
  goal: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  edit: '<path d="m4 16 12-12a2.1 2.1 0 0 1 3 3L7 19H4zM14 6l3 3"/>',
  remove: '<path d="M4 6h16M9 6V4h6v2m-9 0 1 14h10l1-14M10 10v6m4-6v6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  settings: '<path d="M9.6 3h4.8l.5 2.4 1.2.7 2.3-.8 2.4 4.1-1.8 1.7v1.8l1.8 1.7-2.4 4.1-2.3-.8-1.2.7-.5 2.4H9.6l-.5-2.4-1.2-.7-2.3.8-2.4-4.1L5 12.9v-1.8L3.2 9.4l2.4-4.1 2.3.8 1.2-.7z"/><circle cx="12" cy="12" r="3"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>'
};
const icon = (name) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
let language = 'en';
try { if (localStorage.getItem('daymile-language') === 'de') language = 'de'; } catch { /* Storage is optional. */ }
const t = (english, german) => language === 'de' ? german : english;
const googleConfig = document.querySelector('meta[name="daymile-google-client-id"]');
const drive = googleConfig ? (await import('./drive.mjs')).googleDrive(googleConfig.content) : null;
const pages = () => [
  { key: 'today', oldKey: 'heute', title: t('Today', 'Heute'), icon: 'sun',
    description: t('Tasks and routines due today.', 'Aufgaben und Routinen, die heute fällig sind.') },
  { key: 'tasks', oldKey: 'aufgaben', title: t('Tasks', 'Aufgaben'), icon: 'task',
    description: t('One-time to-dos and their due dates.', 'Einmalige To-dos und ihre Fälligkeiten.') },
  { key: 'routines', oldKey: 'routinen', title: t('Routines', 'Routinen'), icon: 'routine',
    description: t('Daily habits and tasks that repeat on your schedule.', 'Tägliche Gewohnheiten und Aufgaben im eigenen Rhythmus.') },
  { key: 'goals', oldKey: 'ziele', title: t('Goals', 'Ziele'), icon: 'goal',
    description: t('Set goals and track your progress.', 'Halte fest, was du erreichen willst, und verfolge deinen Fortschritt.') }
];
const lists = { task: 'tasks', routine: 'routines', goal: 'goals' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]
);
const fmtDate = (date, dateStyle = 'medium') => new Intl.DateTimeFormat(t('en-US', 'de-DE'),
  { dateStyle, timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
const fmtPercent = (ratio) => new Intl.NumberFormat(t('en-US', 'de-DE'), { style: 'percent' }).format(ratio);
const main = document.querySelector('main');
const summary = main.querySelector('.page-summary');
const viewScroll = main.querySelector('#view-scroll');
const viewContent = main.querySelector('#view-content');
const navigation = document.querySelector('#navigation');
const editor = document.querySelector('#editor');
const workspace = document.querySelector('#workspace');
const workspaceLanguage = workspace.querySelector('#workspace-language');
const workspaceTheme = workspace.querySelector('#workspace-theme');
const refreshButton = workspace.querySelector('#refresh-workspace');
const connectButton = workspace.querySelector('#connect-drive');
const disconnectButton = workspace.querySelector('#disconnect-drive');
const backupTools = workspace.querySelector('#backup-tools');
const importButton = workspace.querySelector('#import-workspace');
const exportButton = workspace.querySelector('#export-workspace');
const importFile = workspace.querySelector('#import-file');
const storageFeedback = workspace.querySelector('#storage-feedback');
const driveStatus = workspace.querySelector('#drive-status');
const syncHelp = workspace.querySelector('#sync-help');
const driveSyncGuide = workspace.querySelector('#drive-sync-guide');
const syncSection = workspace.querySelector('#storage-settings');
const googleSetupLink = workspace.querySelector('#google-setup-link');
const publicLegalLinks = workspace.querySelector('#public-legal-links');
const connectInstructions = workspace.querySelector('#connect-instructions');
const localPreview = !drive && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const themeOptions = ['system', 'light', 'dark'];
let theme = 'system';
try {
  const storedTheme = localStorage.getItem('daymile-theme');
  if (themeOptions.includes(storedTheme)) theme = storedTheme;
} catch { /* Continue without persistence. */ }
function applyTheme() {
  const dark = theme === 'dark' || (theme === 'system' && systemTheme.matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  workspaceTheme.value = theme;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--canvas').trim();
}
applyTheme();
systemTheme.addEventListener('change', () => {
  if (theme === 'system') applyTheme();
});
workspaceTheme.addEventListener('change', () => {
  theme = workspaceTheme.value;
  try { localStorage.setItem('daymile-theme', theme); } catch { /* Continue without persistence. */ }
  applyTheme();
});
const workspaceSettings = [
  { selector: '#day-start-form', key: 'dayStart', action: 'saveDayStart', initial: '00:00',
    saved: () => t('Day start saved.', 'Tageswechsel gespeichert.') },
  { selector: '#due-soon-form', key: 'dueSoon', action: 'saveDueSoon', initial: 25,
    saved: () => t('Threshold saved.', 'Schwellenwert gespeichert.') },
  { selector: '#task-retention-form', key: 'taskRetentionDays', action: 'saveTaskRetention', initial: 0,
    saved: () => t('Retention period saved.', 'Aufbewahrungsdauer gespeichert.') }
].map((setting) => {
  const form = document.querySelector(setting.selector);
  return { ...setting, form, input: form.elements[setting.key], feedback: form.querySelector('.form-note') };
});
const categoryManager = document.querySelector('#categories');
const categoryForm = document.querySelector('#category-form');
const confirmation = document.querySelector('#confirmation');
const toast = document.querySelector('#toast');
let data;
let filter = 'offen';
let categoryFilter = '';
let categoryEditing;
let expandedEntry;
let editing;
let pending;
let syncRun;
let storageBusy = false;
let toastTimer;
let syncMode = 'connecting';
let loadError = false;

const sampleEnglish = {
  'Wochenplanung vorbereiten': 'Plan the week',
  'Termine und Prioritäten durchgehen': 'Review appointments and priorities',
  'Rechnung prüfen': 'Review the bill',
  'Ideen für Dezember sammeln': 'Collect ideas for December',
  'Schreibtisch aufräumen': 'Tidy the desk',
  'Termin beim Fahrradservice vereinbaren': 'Book a bike service',
  '10 Minuten lesen': 'Read for 10 minutes',
  'Spazieren gehen': 'Go for a walk',
  'Pflanzen gießen': 'Water the plants',
  'Wochenrückblick schreiben': 'Write a weekly review',
  '12 Bücher lesen': 'Read 12 books',
  '100 km spazieren': 'Walk 100 km',
  'Bücher': 'books'
};

function displayEntry(entry) {
  if ((!entry?.sample && !entry?.sampleCopy) || language === 'de') return entry;
  return { ...entry, title: sampleEnglish[entry.title] ?? entry.title,
    notes: sampleEnglish[entry.notes] ?? entry.notes, unit: sampleEnglish[entry.unit] ?? entry.unit };
}

function currentPage() {
  return pages().find(({ key, oldKey }) => [key, oldKey].some((part) => '#' + part === location.hash)) ?? pages()[0];
}

function status(mode) {
  syncMode = mode;
  const state = document.querySelector('#sync-status');
  state.textContent = {
    connecting: t('Connecting', 'Verbindung wird aufgebaut'), online: t('Synced', 'Synchronisiert'),
    offline: t('Connection lost', 'Verbindung unterbrochen'), saving: t('Saving …', 'Speichert …'),
    check: t('Check your change', 'Änderung prüfen'), connect: t('Connect Google Drive', 'Google Drive verbinden')
  }[mode];
  state.dataset.mode = mode === 'check' ? 'offline' : mode;
  renderStorage();
}

function renderStorage() {
  const connected = drive?.connected();
  const available = Boolean(drive?.configured);
  publicLegalLinks.hidden = !drive;
  googleSetupLink.hidden = !localPreview;
  refreshButton.hidden = localPreview || Boolean(drive && !connected);
  refreshButton.disabled = storageBusy || Boolean(pending) || Boolean(drive && !connected);
  driveStatus.hidden = !connected;
  driveStatus.textContent = t('Connected to Google Drive.', 'Mit Google Drive verbunden.');
  driveSyncGuide.hidden = !drive && !localPreview;
  driveSyncGuide.querySelector('summary').hidden = available;
  if (available) driveSyncGuide.open = true;
  connectInstructions.hidden = Boolean(connected);
  syncHelp.hidden = available;
  if (localPreview) {
    syncHelp.textContent = t('Your entries are stored on this PC. Phone sync needs the online version with Google Drive enabled.',
      'Deine Einträge bleiben auf diesem PC. Für den Handy-Abgleich braucht es die Online-Version mit Google Drive.');
  } else if (drive) {
    syncHelp.textContent = t('Phone sync becomes available once Google Drive is enabled for this version.',
      'Der Handy-Abgleich wird verfügbar, sobald Google Drive für diese Version freigeschaltet ist.');
  } else {
    syncHelp.textContent = t('Use the same sign-in on both devices.', 'Melde dich auf beiden Geräten mit denselben Zugangsdaten an.');
  }
  connectButton.hidden = !available || connected;
  connectButton.disabled = !available || storageBusy || Boolean(pending);
  disconnectButton.hidden = !connected;
  backupTools.hidden = !connected || !data;
  for (const button of [disconnectButton, importButton, exportButton]) {
    button.disabled = storageBusy || Boolean(pending);
  }
}

function storageError(error) {
  if (error.name === 'PlannerError') return t(error.message, error.germanMessage);
  return {
    authorization_required: t('Reconnect Google Drive to continue.', 'Verbinde Google Drive erneut, um fortzufahren.'),
    authorization_cancelled: t('Google Drive access was cancelled or denied.', 'Der Zugriff auf Google Drive wurde abgebrochen oder verweigert.'),
    google_unavailable: t('Google sign-in could not load. Reload this page.', 'Die Google-Anmeldung konnte nicht geladen werden. Lade diese Seite neu.'),
    workspace_exists: t('This account already has Daymile data. The import left it intact.',
      'Dieses Konto enthält bereits Daymile-Daten. Beim Import wurde nichts überschrieben.'),
    invalid_workspace: t('This file is not a valid Daymile backup.', 'Diese Datei ist keine gültige Daymile-Sicherung.'),
    duplicate_workspace: t('Google Drive contains more than one Daymile file.', 'Google Drive enthält mehr als eine Daymile-Datei.')
  }[error.message] ?? t('Could not reach Google Drive. Please try again.', 'Google Drive ist gerade nicht erreichbar. Versuche es erneut.');
}

function notice(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

async function api(command) {
  if (drive) {
    try { return await (command ? drive.change(command) : drive.read()); }
    catch (error) { throw new Error(storageError(error)); }
  }
  const options = { signal: AbortSignal.timeout(12000), headers: { 'Accept-Language': language } };
  if (command) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(command);
  }
  let response;
  let result;
  try {
    response = await fetch('/api/planner', options);
    result = await response.json();
  } catch {
    throw new Error(t('Could not reach Daymile. Please try again.', 'Daymile ist gerade nicht erreichbar. Bitte versuche es erneut.'));
  }
  if (!response.ok) throw new Error(result.message);
  return result;
}

function refresh(force = false) {
  if (syncRun) return syncRun;
  if (pending) return Promise.resolve(false);
  if (drive && !drive.connected()) {
    status('connect');
    render();
    return Promise.resolve(false);
  }
  syncRun = (async () => {
    try {
      const result = await api();
      const statusChanged = data && Object.values(lists).some((list) =>
        result[list].some((entry, index) => entry.status !== data[list][index]?.status));
      if (!pending && (force || !data || result.revision > data.revision ||
        (result.revision === data.revision && (result.today > data.today || statusChanged)))) {
        data = result;
        loadError = false;
        render();
      }
      if (!pending) status('online');
      return !pending;
    } catch (error) {
      status(drive && !drive.connected() ? 'connect' : 'offline');
      if (!data) {
        loadError = true;
        render();
      }
      if (force) {
        storageFeedback.textContent = error.message;
        storageFeedback.dataset.error = 'true';
        storageFeedback.hidden = false;
      }
      return false;
    } finally {
      syncRun = undefined;
    }
  })();
  return syncRun;
}

async function change(command, waitForPending = false) {
  if (pending && !waitForPending) return false;
  while (pending) await pending.catch(() => {});
  pending = api(command);
  status('saving');
  try {
    data = await pending;
    render();
    status('online');
    return true;
  } catch (error) {
    status(drive && !drive.connected() ? 'connect' : 'check');
    throw error;
  } finally {
    pending = undefined;
    renderStorage();
  }
}

function nav() {
  const active = currentPage().key;
  if (navigation.dataset.page === active && navigation.dataset.language === language) return;
  navigation.dataset.page = active;
  navigation.dataset.language = language;
  navigation.innerHTML = pages().map(({ key, title, icon: name }) =>
    '<a href="#' + key + '"' + (key === active ? ' aria-current="page"' : '') + '>' +
    icon(name) + '<span>' + title + '</span></a>').join('');
}

function empty(message) {
  return '<p class="empty">' + message + '</p>';
}

function weekdayName(day, width) {
  return new Intl.DateTimeFormat(t('en-US', 'de-DE'), { weekday: width, timeZone: 'UTC' })
    .format(new Date(Date.UTC(2024, 0, day)));
}

function interval(routine) {
  if (routine.weekdays?.length) return routine.weekdays.map((day) => weekdayName(day, 'short')).join(', ');
  if (routine.unit === 'days' && routine.every === 1) return t('Daily', 'Täglich');
  if (routine.unit === 'weeks' && routine.every === 1) return t('Weekly', 'Wöchentlich');
  return t('Every ', 'Alle ') + routine.every + ' ' +
    (routine.unit === 'weeks' ? t('weeks', 'Wochen') : t('days', 'Tage'));
}

function taskDate(task) {
  if (!task.date) return t('No due date', 'Ohne Termin');
  const date = task.date === data.today ? t('Today', 'Heute') : fmtDate(task.date);
  return date + (task.dueTime ? t(' at ', ' um ') + task.dueTime : '');
}

function statusBadge(status) {
  const labels = {
    overdue: t('Overdue', 'Überfällig'), dueSoon: t('Due soon', 'Bald fällig'),
    open: t('Open', 'Noch offen'), done: t('Done', 'Erledigt')
  };
  if (!Object.hasOwn(labels, status)) return '';
  return '<span class="status-badge" data-status="' + status + '">' + labels[status] + '</span>';
}

function sortedCategories() {
  const compare = new Intl.Collator(language).compare;
  return [...data.categories].sort((a, b) => compare(a.name, b.name));
}

function categoryOptions(selected) {
  return sortedCategories().map(({ id, name }) => '<option value="' + escapeHtml(id) + '"' +
    (id === selected ? ' selected' : '') + '>' + escapeHtml(name) + '</option>').join('');
}

function categoryBadge(id) {
  const category = id && data.categories.find((entry) => entry.id === id);
  return category ? '<span class="category-badge">' + escapeHtml(category.name) + '</span>' : '';
}

function addLabel(kind) {
  return { task: t('Add task', 'Aufgabe anlegen'), routine: t('Add routine', 'Routine anlegen'),
    goal: t('Add goal', 'Ziel anlegen') }[kind];
}

function addButton(kind, className = 'add-row') {
  return '<button type="button" class="' + className + '" data-action="new" data-kind="' + kind + '">' +
    icon('plus') + addLabel(kind) + '</button>';
}

function listToolbar(kind, filters = '') {
  const categories = data.categories.length ? '<div class="category-filter"><label for="category-filter">' +
    t('Category', 'Kategorie') + '</label><select id="category-filter"><option value="">' +
    t('All categories', 'Alle Kategorien') + '</option><option value="uncategorized"' +
    (categoryFilter === 'uncategorized' ? ' selected' : '') + '>' + t('Uncategorized', 'Ohne Kategorie') + '</option>' +
    categoryOptions(categoryFilter) + '</select></div>' : '';
  return '<div class="list-toolbar">' + filters + categories + addButton(kind, 'button primary list-add') + '</div>';
}

function filterByCategory(entries) {
  if (!categoryFilter) return entries;
  if (categoryFilter === 'uncategorized') return entries.filter((entry) => !entry.categoryId);
  return entries.filter((entry) => entry.categoryId === categoryFilter);
}

function isExpanded(kind, id) {
  return expandedEntry?.kind === kind && expandedEntry.id === id;
}

function entryAction(action, kind, id) {
  return ' data-action="' + action + '" data-kind="' + kind + '" data-id="' + escapeHtml(id) + '"';
}

function expandedAttributes(kind, id) {
  const open = isExpanded(kind, id);
  return ' aria-expanded="' + open + '"' + (open ? ' aria-controls="details-' + escapeHtml(id) + '"' : '');
}

function entryTitle(entry, kind, expandable = true) {
  const title = escapeHtml(entry.title);
  if (!expandable) return '<span class="entry-name">' + title + '</span>';
  return '<button type="button" class="entry-title"' + entryAction('expand', kind, entry.id) +
    expandedAttributes(kind, entry.id) + '><span>' + title + '</span>' + icon('chevron') + '</button>';
}

function editButton(entry, kind) {
  const title = escapeHtml(entry.title);
  return '<button type="button" class="icon-button more"' + entryAction('edit', kind, entry.id) +
    ' aria-label="' + t('Edit ' + title, title + ' bearbeiten') + '">' + icon('more') + '</button>';
}

function decimalLabel(value) {
  return new Intl.NumberFormat(t('en-US', 'de-DE'), { maximumFractionDigits: 3 }).format(value);
}

function amountLabel(scaledAmount, unit = '') {
  const amount = decimalLabel(scaledAmount / 1000);
  return amount + (unit ? ' ' + unit : '');
}

function recordedAmount(entry) {
  return entry.schedule?.amount ?? entry.measurement.amount;
}

function measurementSummary(entry) {
  return amountLabel(recordedAmount(entry)) + ' / ' +
    amountLabel(entry.schedule?.target ?? entry.measurement.target, entry.measurement.unit);
}

function measuredProgress(entry, kind) {
  const { id, measurement } = entry;
  const { step, unit } = measurement;
  const target = entry.schedule?.target ?? measurement.target;
  const amount = recordedAmount(entry);
  const safeId = escapeHtml(id);
  const portion = escapeHtml(amountLabel(step, unit));
  const quick = (direction, label, visibleLabel) => '<button type="button" class="button secondary"' +
    entryAction('adjust', kind, id) + ' data-direction="' + direction + '" aria-label="' + label + '"' +
    (direction < 0 && amount === 0 ? ' disabled' : '') + '>' + visibleLabel + '</button>';
  const label = kind === 'task' ? t('Task progress', 'Aufgabenfortschritt') : t('Routine progress', 'Routinefortschritt');
  return '<p class="entry-progress-label">' + escapeHtml(measurementSummary(entry)) + '</p>' +
    '<progress value="' + Math.min(amount, target) + '" max="' + escapeHtml(target) + '" aria-label="' + label + '"></progress>' +
    '<div class="progress-quick">' + quick(-1, t('Subtract ', 'Abziehen ') + portion, '−' + portion) +
    quick(1, t('Add ', 'Hinzufügen ') + portion, '+' + portion) + '</div>' +
    '<form class="progress-form quantity-form" data-progress-form="' + kind + '" data-id="' + safeId + '">' +
    '<label for="progress-' + safeId + '">' + t('Amount', 'Menge') + (unit ? ' (' + escapeHtml(unit) + ')' : '') +
    '</label><div class="inline-form-controls"><input id="progress-' + safeId + '" name="amount" type="number" ' +
    'min="0.001" max="100000" step="0.001" inputmode="decimal" required>' +
    '<button type="submit" class="button primary" value="1">' + t('Add', 'Hinzufügen') + '</button>' +
    '<button type="submit" class="button secondary" value="-1">' + t('Subtract', 'Abziehen') + '</button></div></form>';
}

function goalDecimalInput(name, value, attributes = '') {
  const formatted = String(value ?? '').replace('.', t('.', ','));
  return '<input name="' + name + '" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" value="' +
    escapeHtml(formatted) + '"' + attributes + '>';
}

function goalProgress(goal) {
  const id = escapeHtml(goal.id);
  return '<form class="progress-form" data-progress-form="goal" data-id="' + id + '">' +
    '<label for="progress-' + id + '">' + t('Current progress', 'Aktueller Stand') +
    '</label><div class="inline-form-controls">' + goalDecimalInput('amount', goal.progress, ' id="progress-' + id + '" required') +
    '<button type="submit" class="button primary">' + t('Save progress', 'Fortschritt speichern') + '</button></div></form>';
}

function milestoneLabel(entry, milestone) {
  const unit = entry.measurement?.unit ?? entry.unit;
  return decimalLabel(milestone.target) + (unit ? ' ' + escapeHtml(unit) : '');
}

function milestoneDuration(days, routine, counted = false) {
  if (routine) return t(days + ' occurrences in a row', days + ' Wiederholungen in Folge');
  return t(days + ' days in a row', days + (counted ? ' Tagen in Folge' : ' Tage in Folge'));
}

function milestoneSummary(entry, routine = false) {
  if (!entry.milestones?.length) return '';
  const active = routine ? entry.schedule.activeMilestone : entry.activeMilestone;
  if (!active) return '<p class="milestone-summary">' + t('All milestones reached', 'Alle Zwischenziele erreicht') + '</p>';
  const milestone = entry.milestones[active.index];
  const direction = entry.direction === 'decrease' ? t('At most ', 'Höchstens ') : t('At least ', 'Mindestens ');
  const streak = milestone.days > 1 ? ' · ' + active.streak + t(' of ', ' von ') +
    milestoneDuration(milestone.days, routine, true) : '';
  return '<p class="milestone-summary"><strong>' + t('Current milestone', 'Aktuelles Zwischenziel') + '</strong><span>' +
    direction + milestoneLabel(entry, milestone) + streak + '</span></p>';
}

function milestoneList(entry, routine) {
  if (!entry.milestones?.length) return '';
  const active = routine ? entry.schedule.activeMilestone : entry.activeMilestone;
  return '<ol class="milestone-list">' + entry.milestones.map((milestone, index) => {
    const duration = milestone.days > 1 ? ' · ' + milestoneDuration(milestone.days, routine) : '';
    const state = milestone.reachedOn ? statusBadge('done') :
      index === active?.index ? '<small>' + t('Current', 'Aktuell') + '</small>' : '';
    return '<li><span>' + milestoneLabel(entry, milestone) + duration + '</span>' + state + '</li>';
  }).join('') + '</ol>';
}

function entryDetails(entry, kind) {
  if (!isExpanded(kind, entry.id)) return '';
  const body = kind === 'goal' ? goalProgress(entry) : measuredProgress(entry, kind);
  const notes = entry.notes ? '<p class="entry-notes">' + escapeHtml(entry.notes) + '</p>' : '';
  return '<div class="entry-details" id="details-' + escapeHtml(entry.id) + '">' +
    body + milestoneList(entry, kind === 'routine') + notes + '</div>';
}

function listRow(entry, kind, description, done, toggle = true, extra = '') {
  const measured = toggle && Boolean(entry.measurement);
  const boxState = done ? ' is-completed' : '';
  const checkbox = toggle
    ? '<button type="button" class="check-hit' + boxState + '"' +
      entryAction(measured ? 'expand' : 'toggle', kind, entry.id) + ' data-control="check"' +
      ' aria-label="' + (measured ? t('Progress for ', 'Fortschritt für ') : '') + escapeHtml(entry.title) + '"' +
      (measured ? expandedAttributes(kind, entry.id) : ' aria-pressed="' + done + '"') + '>' +
      '<span class="check-box">' + (done ? icon('check') : '') + '</span></button>'
    : '<span class="upcoming-icon">' + icon('calendar') + '</span>';
  return '<li class="list-row' + (done ? ' completed' : '') + '">' + checkbox + '<div class="list-copy">' +
    entryTitle(entry, kind, measured) + '<div class="entry-meta">' + statusBadge(entry.status) +
    '<span class="entry-description">' + escapeHtml(description) + '</span>' + categoryBadge(entry.categoryId) + '</div>' + extra + '</div>' +
    editButton(entry, kind) + (measured ? entryDetails(entry, kind) : '') + '</li>';
}

function taskRow(entry) {
  const task = displayEntry(entry);
  const details = task.measurement ? measurementSummary(task) : task.notes;
  const description = taskDate(task) + (details ? ' · ' + details : '');
  return listRow(task, 'task', description, Boolean(task.completedOn));
}

function routineRow(entry, upcoming = false) {
  const routine = displayEntry(entry);
  const { schedule } = routine;
  let date = schedule.dueOn === data.today ? t('Due today', 'Heute fällig') :
    schedule.current === data.today ? t('Today', 'Heute') : '';
  if (schedule.ended) date = t('Ended ', 'Beendet am ') + fmtDate(schedule.endedOn ?? routine.end);
  else if (upcoming) date = fmtDate(schedule.next);
  else if (schedule.done) {
    date = schedule.completedOn === data.today ? t('Done today', 'Heute erledigt') :
      schedule.dueOn === data.today ? t('Done on ', 'Erledigt am ') + fmtDate(schedule.completedOn) :
        schedule.next ? t('Next due ', 'Nächster Termin ') + fmtDate(schedule.next) : t('Done', 'Erledigt');
  } else if (!date) date = t('Since ', 'Seit ') + fmtDate(schedule.current);
  const end = routine.end && !schedule.ended ? ' · ' + t('Ends ', 'Endet am ') + fmtDate(routine.end) : '';
  const amount = routine.measurement && !upcoming && schedule.current ? ' · ' + measurementSummary(routine) : '';
  const description = interval(routine) + ' · ' + date + amount + end;
  const milestone = !upcoming && schedule.current ? milestoneSummary(routine, true) : '';
  return listRow(routine, 'routine', description, !upcoming && schedule.done, !upcoming && !schedule.ended, milestone);
}

function sectionHeader(name, heading, action) {
  return '<div class="card-head"><div class="card-label"><span class="section-icon ' + name + '">' + icon(name) +
    '</span><h2>' + heading + '</h2></div>' + action + '</div>';
}

function goalStepButtons(goal) {
  const title = escapeHtml(goal.title);
  const step = decimalLabel(goal.step ?? 1);
  const minus = t('Decrease progress for ' + title + ' by ' + step,
    'Fortschritt für ' + title + ' um ' + step + ' senken');
  const plus = t('Increase progress for ' + title + ' by ' + step,
    'Fortschritt für ' + title + ' um ' + step + ' erhöhen');
  const button = (direction, name, label, disabled) => '<button type="button" class="button secondary"' +
    entryAction('adjust', 'goal', goal.id) + ' data-direction="' + direction + '" aria-label="' + name + '"' +
    (disabled ? ' disabled' : '') + '>' + label + '</button>';
  return '<div class="goal-step-controls">' + button(-1, minus, '−' + step, goal.progress === 0) +
    button(1, plus, '+' + step, goal.progress === 100000) + '</div>';
}

function goalMeter(goal) {
  const active = goal.activeMilestone;
  const milestone = active && goal.milestones[active.index];
  const label = milestone ? t('Milestone progress for ', 'Zwischenzielfortschritt für ') :
    t('Progress for ', 'Fortschritt für ');
  if (milestone?.days > 1) return { value: active.streak, max: milestone.days, label };
  const target = milestone?.target ?? goal.target;
  if (goal.direction !== 'decrease') return { value: Math.min(goal.progress, target), max: target, label };
  if (!milestone) return { value: goal.ratio, max: 1, label };
  const range = goal.startValue - target;
  const value = range > 0 ? Math.max(0, Math.min(1, (goal.startValue - goal.progress) / range)) : 0;
  return { value, max: 1, label };
}

function goalCard(entry) {
  const goal = displayEntry(entry);
  const title = escapeHtml(goal.title);
  const unit = goal.unit ? ' ' + escapeHtml(goal.unit) : '';
  const decreasing = goal.direction === 'decrease';
  const meter = goalMeter(goal);
  const percent = fmtPercent(meter.value / meter.max);
  const values = '<strong>' + decimalLabel(goal.progress) + '</strong>' +
    (decreasing ? unit + t(' · Target ', ' · Ziel ') : ' / ') + decimalLabel(goal.target) + unit;
  const details = statusBadge(goal.status) +
    (goal.date ? '<small>' + t('By ', 'Bis ') + fmtDate(goal.date) + (goal.dueTime ? t(' at ', ' um ') + escapeHtml(goal.dueTime) : '') + '</small>' : '') +
    categoryBadge(goal.categoryId);
  return '<article class="card goal-card"><div class="goal-top"><span class="section-icon goal">' + icon('goal') + '</span>' +
    '<div>' + entryTitle(goal, 'goal') + (details ? '<div class="entry-meta">' + details + '</div>' : '') +
    '</div>' + editButton(goal, 'goal') +
    '</div><div class="goal-stats"><span>' + values +
    '</span><span>' + percent + '</span></div><progress value="' + escapeHtml(meter.value) + '" max="' + escapeHtml(meter.max) +
    '" aria-label="' + meter.label + title + '"></progress>' + milestoneSummary(goal) +
    '<div class="goal-card-actions"><button type="button" class="goal-update"' + entryAction('expand', 'goal', goal.id) +
    ' data-control="update"' + expandedAttributes('goal', goal.id) + '>' +
    (isExpanded('goal', goal.id) ? t('Hide progress', 'Fortschritt ausblenden') : t('Update progress', 'Stand aktualisieren')) +
    '</button>' + goalStepButtons(goal) + '</div>' +
    entryDetails(goal, 'goal') + '</article>';
}

function renderSummary(page, progress) {
  const title = '<h1 id="page-title">' + page.title + '</h1>';
  const subtitle = '<p class="summary-description">' + page.description + '</p>';
  const { done, total } = progress ?? {};
  const isToday = page.key === 'today';
  const label = isToday ? t('Daily progress', 'Tagesfortschritt') : t('Progress', 'Fortschritt');
  const showMeter = progress && (!isToday || total > 0);
  let count = '';
  if (progress) {
    let message = t(done + ' of ' + total + ' done', done + ' von ' + total + ' erledigt');
    if (!total) message = isToday ? t('Nothing due today.', 'Für heute steht nichts an.') :
      t('No entries yet.', 'Noch keine Einträge.');
    else if (isToday && done === total) message = t('Everything due today is done.', 'Alles für heute erledigt.');
    count = '<p class="summary-count">' + message + '</p>';
  }
  const meter = !showMeter ? '' : '<progress value="' + done + '" max="' + Math.max(total, 1) +
    '" aria-label="' + label + '"></progress>';
  const percent = showMeter ? fmtPercent(total ? done / total : 0) : '';
  summary.innerHTML = '<span class="progress-icon">' + icon(page.icon) + '</span>' +
    '<div class="progress-content">' + title + subtitle + count + meter + '</div>' +
    (percent ? '<span class="progress-number" aria-hidden="true">' + percent + '</span>' : '');
}

function todayEntries() {
  const tasks = data.tasks.filter(({ date }) => date === data.today);
  const routines = data.routines.filter(({ schedule }) => schedule.dueOn === data.today);
  const upcoming = data.routines.filter(({ schedule }) => schedule.dueOn !== data.today && schedule.next &&
    (!schedule.current || (schedule.done && schedule.completedOn < data.today)))
    .sort((a, b) => a.schedule.next.localeCompare(b.schedule.next));
  const total = tasks.length + routines.length;
  const done = tasks.filter((task) => task.completedOn).length + routines.filter(({ schedule }) => schedule.done).length;
  tasks.sort((a, b) => Number(Boolean(a.completedOn)) - Number(Boolean(b.completedOn)));
  routines.sort((a, b) => Number(a.schedule.done) - Number(b.schedule.done));
  return { done, total, tasks, routines, upcoming };
}

function todayPage({ tasks, routines, upcoming }) {
  return '<div class="today-grid"><section class="card list-card">' +
    sectionHeader('task', t('Tasks', 'Aufgaben'), '<a class="subtle-link" href="#tasks">' + t('All tasks', 'Alle Aufgaben') + '</a>') +
    (tasks.length ? '<ul>' + tasks.map(taskRow).join('') + '</ul>' : empty(t('No tasks due.', 'Keine fälligen Aufgaben.'))) +
    addButton('task') + '</section>' +
    '<section class="card list-card">' +
    sectionHeader('routine', t('Routines', 'Routinen'), '<a class="subtle-link" href="#routines">' + t('All routines', 'Alle Routinen') + '</a>') +
    (routines.length ? '<ul>' + routines.map((entry) => routineRow(entry)).join('') + '</ul>' : empty(t('No routines due.', 'Keine fälligen Routinen.'))) +
    (upcoming.length ? '<div class="upcoming"><span>' + t('Up next', 'Als Nächstes') + '</span><ul>' + routineRow(upcoming[0], true) + '</ul></div>' : '') +
    addButton('routine') + '</section></div><section class="goals-section"><div class="section-heading"><h2>' + t('Your goals', 'Deine Ziele') + '</h2>' +
    '<a class="subtle-link" href="#goals">' + t('All goals', 'Alle Ziele') + '</a></div>' +
    (data.goals.length ? '<div class="goals-grid">' + data.goals.slice(0, 2).map(goalCard).join('') + '</div>' :
      '<div class="card">' + empty(t('You have no goals yet.', 'Du hast noch keine Ziele angelegt.')) + '</div>') +
    addButton('goal') + '</section>';
}

function tasksPage() {
  const tasks = filterByCategory(data.tasks).filter((task) => filter === 'alle' || Boolean(task.completedOn) === (filter === 'erledigt'))
    .sort((a, b) => Number(Boolean(a.completedOn)) - Number(Boolean(b.completedOn)) ||
      (a.date || '9999').localeCompare(b.date || '9999'));
  const tabs = ['offen', 'erledigt', 'alle'].map((name) =>
    '<button data-action="filter" data-filter="' + name + '" aria-pressed="' + (filter === name) + '">' +
    { offen: t('Open', 'Offen'), erledigt: t('Done', 'Erledigt'), alle: t('All', 'Alle') }[name] + '</button>').join('');
  return listToolbar('task', '<div class="filters" aria-label="' + t('Filter tasks', 'Aufgaben filtern') + '">' + tabs + '</div>') +
    '<section class="card list-card">' +
    (tasks.length ? '<ul>' + tasks.map(taskRow).join('') + '</ul>' :
      empty(categoryFilter ? t('No tasks match these filters.', 'Keine Aufgaben entsprechen diesen Filtern.') :
        filter === 'erledigt' ? t('Completed tasks appear here.', 'Hier erscheinen deine erledigten Aufgaben.') :
        t('There are no tasks here.', 'Hier gibt es keine Aufgaben.'))) +
    '</section>';
}

function routinesPage() {
  const routines = filterByCategory(data.routines);
  const daily = routines.filter(({ every, unit, weekdays }) => !weekdays?.length && every === 1 && unit === 'days');
  const repeating = routines.filter((entry) => !daily.includes(entry));
  function routineGroup(entries, title, message) {
    return '<section class="card list-card">' + sectionHeader('routine', title, '') +
      (entries.length ? '<ul>' + entries.map((entry) => routineRow(entry, !entry.schedule.current)).join('') +
        '</ul>' : empty(categoryFilter ? t('No routines match this category.', 'Keine Routinen entsprechen dieser Kategorie.') :
          message)) + '</section>';
  }
  return listToolbar('routine') + '<div class="today-grid">' + routineGroup(daily, t('Daily routines', 'Tägliche Routinen'),
    t('You have no daily routines yet.', 'Keine täglichen Routinen angelegt.')) +
    routineGroup(repeating, t('Other recurring routines', 'Routinen im Intervall'),
      t('You have no other recurring routines yet.', 'Keine Routinen mit einem eigenen Intervall angelegt.')) + '</div>';
}

function goalsPage() {
  const goals = filterByCategory(data.goals);
  return listToolbar('goal') + (goals.length ? '<div class="goals-grid">' + goals.map(goalCard).join('') + '</div>' :
    '<div class="card">' + empty(categoryFilter ? t('No goals match this category.', 'Keine Ziele entsprechen dieser Kategorie.') :
      t('You have no goals yet.', 'Du hast noch keine Ziele angelegt.')) + '</div>');
}

function render() {
  const page = currentPage();
  nav();
  if (!data) {
    if (drive && !drive.connected()) {
      renderSummary(page);
      const connect = drive.configured ?
        '<button type="button" class="button primary" data-action="connect-drive"' + (storageBusy ? ' disabled' : '') + '>' +
          t('Connect Google Drive', 'Google Drive verbinden') + '</button>' : '';
      const message = drive.configured ?
        t('Sign in to open your planner.', 'Melde dich an, um deinen Planer zu öffnen.') :
        t('Google Drive is not ready yet.', 'Google Drive ist noch nicht eingerichtet.');
      viewContent.innerHTML = '<div class="card drive-welcome"><p>' +
        t('Daymile helps you plan tasks, routines and goals.', 'Mit Daymile planst du Aufgaben, Routinen und Ziele.') +
        '</p><p>' + message + '</p>' + (connect ? '<div class="workspace-actions">' + connect + '</div>' : '') +
        '<div class="legal-links"><a class="subtle-link" href="./privacy.html">' + t('Privacy', 'Datenschutz') +
        '</a><a class="subtle-link" href="./terms.html">' + t('Terms of use', 'Nutzungsbedingungen') + '</a></div></div>';
      return;
    }
    renderSummary(loadError ? { ...page, description: t('Your workspace is unavailable.',
      'Dein Arbeitsbereich ist gerade nicht erreichbar.') } : page);
    if (loadError) {
      viewContent.innerHTML = '<button class="button primary" data-action="retry">' + t('Try again', 'Erneut laden') + '</button>';
    }
    return;
  }
  if (!data.categories.length || (categoryFilter !== 'uncategorized' &&
    !data.categories.some(({ id }) => id === categoryFilter))) categoryFilter = '';
  const hasCategoryFocus = document.activeElement.id === 'category-filter';
  const active = document.activeElement;
  const focus = main.contains(active) ? active.dataset : null;
  const input = main.querySelector('[data-progress-form] [name="amount"]');
  const draft = input && { id: input.form.dataset.id, value: input.value,
    dirty: input.value !== input.defaultValue, focused: active === input };
  const scrollTop = viewScroll.scrollTop;
  document.title = page.title + ' · Daymile';
  document.querySelector('#topbar-date').innerHTML = icon('calendar') + escapeHtml(fmtDate(data.today, 'full'));
  if (page.key === 'today') {
    const entries = todayEntries();
    renderSummary(page, entries);
    viewContent.innerHTML = todayPage(entries);
  } else {
    const entries = data[page.key].filter((entry) => page.key !== 'routines' || entry.schedule.current);
    renderSummary(page, { total: entries.length, done: entries.filter((entry) => entry.status === 'done').length });
    viewContent.innerHTML = { tasks: tasksPage, routines: routinesPage, goals: goalsPage }[page.key]();
  }
  viewScroll.scrollTop = scrollTop;
  document.querySelector('#clear-examples').hidden = !Object.values(lists)
    .some((list) => data[list].some((entry) => entry.sample));
  document.querySelector('#manage-categories').disabled = false;
  for (const { form, input, key, initial } of workspaceSettings) {
    const value = String(data[key] ?? initial);
    if (!workspace.open || input.value === input.defaultValue) input.value = value;
    input.defaultValue = value;
    form.hidden = false;
  }
  renderCategoryList();
  if (hasCategoryFocus) document.querySelector('#category-filter')?.focus({ preventScroll: true });
  if (draft) {
    const replacement = main.querySelector('[data-progress-form] [name="amount"]');
    if (replacement?.form.dataset.id === draft.id) {
      if (draft.dirty) replacement.value = draft.value;
      if (draft.focused) replacement.focus({ preventScroll: true });
    }
  }
  if (focus?.action) {
    const match = [...main.querySelectorAll('[data-action]')].find((element) =>
      ['action', 'kind', 'id', 'filter', 'direction', 'control'].every((key) => element.dataset[key] === focus[key]));
    match?.focus({ preventScroll: true });
  }
}

function measurementSettings(measurement, milestones = '') {
  const disabled = measurement ? '' : ' disabled';
  const number = (name, label, value) => '<label>' + label + '<input name="' + name +
    '" type="number" min="0.001" max="100000" step="0.001" inputmode="decimal" value="' + value + '" required' + disabled + '></label>';
  return '<div class="measurement-settings"><label class="check-option"><input type="checkbox" name="trackQuantity"' +
    (measurement ? ' checked' : '') + '>' + t('Track an amount', 'Menge erfassen') + '</label>' +
    '<div id="measurement-fields"' + (measurement ? '' : ' hidden') + '><div class="form-grid">' +
    number('targetAmount', t('Target amount', 'Zielmenge'), (measurement?.target ?? 1000) / 1000) +
    number('stepAmount', t('Step size', 'Schrittgröße'), (measurement?.step ?? 1000) / 1000) +
    '</div><label>' + t('Unit', 'Einheit') + ' <span class="optional">optional</span><input name="measurementUnit" maxlength="25" ' +
    'placeholder="' + t('e.g. L, km, pages', 'z. B. l, km, Seiten') + '" value="' + escapeHtml(measurement?.unit) + '"' +
    disabled + '></label>' + milestones + '</div></div>';
}

function routineCadenceFields(entry) {
  const selection = entry?.weekdays ?? [];
  const fixed = selection.length > 0;
  const cadence = fixed ? 'weekdays' : (entry?.unit ?? 'days');
  const option = (value, name) => '<option value="' + value + '"' + (value === cadence ? ' selected' : '') + '>' +
    name + '</option>';
  const choices = [1, 2, 3, 4, 5, 6, 7].map((day) =>
    '<label class="weekday-option"><input type="checkbox" name="weekdays" value="' + day + '" aria-label="' +
    escapeHtml(weekdayName(day, 'long')) + '"' + (selection.includes(day) ? ' checked' : '') +
    (fixed ? '' : ' disabled') + '><span aria-hidden="true">' + escapeHtml(weekdayName(day, 'short')) + '</span></label>'
  ).join('');
  return '<div class="form-grid routine-cadence-fields" data-fixed="' + fixed + '"><div>' +
    '<label for="routine-unit">' + t('Interval', 'Intervall') + '</label><select id="routine-unit" name="cadence">' +
    option('days', t('Daily', 'Täglich')) + option('weeks', t('Weekly', 'Wöchentlich')) +
    option('weekdays', t('Selected weekdays', 'Feste Wochentage')) + '</select></div><label id="routine-count"' +
    (fixed ? ' hidden' : '') + '>' + t('Repeat every', 'Wiederholen alle') +
    '<input name="every" type="number" min="1" max="365" inputmode="numeric" required value="' +
    escapeHtml(entry?.every ?? 1) + '"' + (fixed ? ' disabled' : '') + '></label></div><fieldset id="routine-weekdays"' +
    (fixed ? '' : ' hidden') + '><legend>' + t('Weekdays', 'Wochentage') +
    '</legend><div class="weekday-options">' + choices + '</div></fieldset>';
}

function goalValueFields(entry) {
  const decreasing = entry?.direction === 'decrease';
  return '<label>' + t('Direction', 'Richtung') + '<select name="direction">' +
    '<option value="increase">' + t('Increase', 'Steigern') + '</option><option value="decrease"' +
    (decreasing ? ' selected' : '') + '>' + t('Decrease', 'Senken') + '</option></select></label>' +
    '<div class="form-grid"><label>' + t('Current progress', 'Aktueller Stand') +
    goalDecimalInput('progress', entry?.progress ?? 0, ' required') + '</label><label>' +
    t('Target', 'Zielwert') + goalDecimalInput('target', entry?.target ?? 1, ' required') +
    '</label></div><label id="goal-baseline"' + (decreasing ? '' : ' hidden') + '>' +
    t('Starting value', 'Startwert') + ' <span class="optional">optional</span>' +
    goalDecimalInput('startValue', entry?.startValue, ' aria-describedby="goal-baseline-help"' + (decreasing ? '' : ' disabled')) +
    '<span class="field-help" id="goal-baseline-help">' +
    t('Defaults to the current value when you create the goal.', 'Vorgabe beim Anlegen ist der aktuelle Stand.') +
    '</span></label>';
}

function milestoneRow(milestone, routine) {
  return '<div class="milestone-row"><label>' + t('Milestone value', 'Zwischenzielwert') +
    goalDecimalInput('milestoneTarget', milestone?.target, ' required') + '</label><label>' +
    (routine ? t('Consecutive occurrences', 'Wiederholungen in Folge') : t('Days in a row', 'Tage in Folge')) +
    '<input name="milestoneDays" type="number" min="1" max="365" step="1" ' +
    'inputmode="numeric" value="' + escapeHtml(milestone?.days ?? 1) + '"></label>' +
    '<button type="button" class="icon-button" data-remove-milestone aria-label="' +
    t('Remove milestone', 'Zwischenziel entfernen') + '">' + icon('remove') + '</button></div>';
}

function milestoneFields(entry, routine = false) {
  const milestones = entry?.milestones ?? [];
  return '<details class="goal-times milestone-editor"' + (milestones.length ? ' open' : '') + '><summary>' +
    t('Milestones', 'Zwischenziele') + '</summary><p class="field-help">' +
    (routine ? t('The current milestone is the target for each occurrence. After enough completions in a row, the next target applies to the following occurrence.',
      'Das aktuelle Zwischenziel gilt pro Wiederholung. Nach genug Erledigungen in Folge gilt beim nächsten Termin die nächste Zielmenge.') :
      t('Add milestones in order toward your final target. To count a day, log your progress that day.',
        'Trage die Zwischenziele der Reihe nach ein. Damit ein Tag zählt, erfasse an diesem Tag deinen Stand.')) +
    '</p><div class="milestone-rows">' + milestones.map((milestone) => milestoneRow(milestone, routine)).join('') + '</div>' +
    '<button type="button" class="add-row" data-add-milestone>' + icon('plus') +
    t('Add milestone', 'Zwischenziel hinzufügen') + '</button></details>';
}

function fieldsFor(kind, entry) {
  const title = '<label>' + t('Title', 'Titel') + '<input name="title" required maxlength="110" placeholder="' +
    ({ task: t('e.g. Plan the week', 'z. B. Wochenplanung vorbereiten'),
      routine: t('e.g. Water the plants', 'z. B. Pflanzen gießen'),
      goal: t('e.g. Read 12 books', 'z. B. 12 Bücher lesen') })[kind] +
    '" value="' + escapeHtml(entry?.title) + '"></label>';
  const category = '<div><label for="editor-category">' + t('Category', 'Kategorie') +
    '</label><select id="editor-category" name="categoryId"><option value="">' + t('No category', 'Keine Kategorie') +
    '</option>' + categoryOptions(entry?.categoryId) + '<option value="new">' + t('New category …', 'Neue Kategorie …') +
    '</option></select></div><label id="new-category-field" hidden>' + t('New category name', 'Name der neuen Kategorie') +
    '<input name="newCategoryName" maxlength="48" disabled></label>';
  const notes = '<label>' + t('Notes', 'Notiz') + ' <span class="optional">optional</span><textarea name="notes" maxlength="1000" rows="3">' +
    escapeHtml(entry?.notes) + '</textarea></label>';
  if (kind === 'routine') {
    const start = escapeHtml(entry?.start ?? data.today);
    return title + category + routineCadenceFields(entry) + '<div class="form-grid"><label>' + t('Start date', 'Startdatum') +
      '<input name="start" type="date" required value="' + start + '"></label><label>' + t('End date', 'Enddatum') +
      ' <span class="optional">optional</span><input name="end" type="date" min="' + start + '" value="' +
      escapeHtml(entry?.end) + '"></label></div><div><label>' + t('Deadline time', 'Fälligkeitszeit') +
      ' <span class="optional">optional</span><input name="dueTime" type="time" aria-describedby="routine-deadline-help" value="' +
      escapeHtml(entry?.dueTime) + '"></label><p class="field-help" id="routine-deadline-help">' +
      t('Applies on the last day of each interval.', 'Gilt am letzten Tag jeder Wiederholung.') +
      '</p></div>' + measurementSettings(entry?.measurement, milestoneFields(entry, true)) + notes;
  }
  const start = entry ? entry.start ?? '' : data.today;
  const date = entry?.date ?? (kind === 'task' ? data.today : '');
  const startDate = '<label>' + t('Start date', 'Startdatum') +
    ' <span class="optional">optional</span><input name="start" type="date" value="' + escapeHtml(start) +
    '"></label>';
  const startTime = '<label>' + t('Start time', 'Startzeit') + ' <span class="optional">optional</span>' +
    '<input name="startTime" type="time" value="' + escapeHtml(entry?.startTime) + '"' +
    (start ? '' : ' disabled') + '></label>';
  const dueDate = '<label>' +
    (kind === 'goal' ? t('Target date', 'Zieldatum') : t('Due date', 'Fällig am')) +
    ' <span class="optional">optional</span><input name="date" type="date" value="' + escapeHtml(date) + '"></label>';
  const deadlineTime = '<label>' + t('Deadline time', 'Fälligkeitszeit') +
    ' <span class="optional">optional</span><input name="dueTime" type="time" value="' + escapeHtml(entry?.dueTime) +
    '"' + (date ? '' : ' disabled') + '></label>';
  if (kind === 'task') {
    const dates = '<div class="form-grid"><div class="date-fields">' + startDate + startTime +
      '</div><div class="date-fields">' + dueDate + deadlineTime + '</div></div>';
    return title + category + dates + measurementSettings(entry?.measurement) + notes;
  }
  const dates = '<div class="form-grid">' + startDate + dueDate + '</div>' +
    '<details class="goal-times"><summary>' + t('Adjust times', 'Uhrzeiten anpassen') + '</summary>' +
    '<div class="form-grid">' + startTime + deadlineTime + '</div></details>';
  return title + category + goalValueFields(entry) +
    '<div class="form-grid"><label>' + t('Step size', 'Schrittgröße') +
    goalDecimalInput('step', entry?.step ?? 1, ' required') + '</label><label>' +
    t('Unit', 'Einheit') + ' <span class="optional">optional</span><input name="unit" maxlength="25" placeholder="' +
    t('e.g. books, km', 'z. B. Bücher, km') + '" value="' +
    escapeHtml(entry?.unit) + '"></label></div>' + milestoneFields(entry) + dates + notes;
}

function showEditor(kind, entry) {
  editing = { kind, entry };
  const labels = {
    task: t('Edit task', 'Aufgabe bearbeiten'), routine: t('Edit routine', 'Routine bearbeiten'), goal: t('Edit goal', 'Ziel bearbeiten')
  };
  editor.querySelector('#editor-title').textContent = entry ? labels[kind] : addLabel(kind);
  editor.querySelector('#editor-error').hidden = true;
  editor.querySelector('#delete-entry').hidden = !entry;
  editor.querySelector('#editor-fields').innerHTML = fieldsFor(kind, displayEntry(entry));
  if (!editor.open) editor.showModal();
  editor.querySelector('[name="title"]').focus();
}

function openConfirmation(command, title, text, closeAfter) {
  confirmation.querySelector('#confirm-title').textContent = title;
  confirmation.querySelector('#confirm-text').textContent = text;
  const errorText = confirmation.querySelector('#confirm-error');
  errorText.hidden = true;
  const button = confirmation.querySelector('#confirm-action');
  button.disabled = false;
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (await change(command)) {
        confirmation.close();
        closeAfter?.close();
        notice(t('Removed', 'Entfernt'));
      }
    } catch (error) {
      errorText.textContent = error.message;
      errorText.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
  confirmation.showModal();
}

function editCategory(category) {
  categoryEditing = category;
  categoryForm.elements.name.value = category?.name ?? '';
  categoryForm.querySelector('#save-category').textContent = category ?
    t('Save name', 'Namen speichern') : t('Add category', 'Kategorie anlegen');
  categoryForm.querySelector('#cancel-category-edit').hidden = !category;
  categoryForm.querySelector('#category-error').hidden = true;
}

function renderCategoryList() {
  if (categoryEditing && !data.categories.some(({ id }) => id === categoryEditing.id)) editCategory();
  const container = categoryManager.querySelector('#category-list');
  if (!data.categories.length) {
    container.innerHTML = empty(t('Create categories to group your entries.', 'Lege Kategorien an, um deine Einträge zu gruppieren.'));
    return;
  }
  container.innerHTML = '<ul>' + sortedCategories().map(({ id, name }) => {
    const safeName = escapeHtml(name);
    const safeId = escapeHtml(id);
    const button = (control, label) => '<button type="button" class="icon-button" data-category-control="' + control +
      '" data-id="' + safeId + '" aria-label="' + label + '">' + icon(control) + '</button>';
    return '<li><span>' + safeName + '</span>' +
      button('edit', t('Rename ' + safeName, safeName + ' umbenennen')) +
      button('remove', t('Remove ' + safeName, safeName + ' entfernen')) + '</li>';
  }).join('') + '</ul>';
}

document.querySelector('#manage-categories').addEventListener('click', () => {
  editCategory();
  categoryManager.showModal();
  categoryForm.elements.name.focus();
});

categoryManager.querySelector('#category-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-category-control]');
  if (!button) return;
  const category = data.categories.find(({ id }) => id === button.dataset.id);
  if (!category) return;
  if (button.dataset.categoryControl === 'edit') {
    editCategory(category);
    categoryForm.elements.name.focus();
    categoryForm.elements.name.select();
    return;
  }
  openConfirmation({ action: 'deleteCategory', id: category.id }, t('Remove category?', 'Kategorie entfernen?'),
    t('“' + category.name + '” will be removed. Its tasks, routines and goals will become uncategorized.',
      '„' + category.name + '“ wird entfernt. Zugeordnete Aufgaben, Routinen und Ziele bleiben ohne Kategorie erhalten.'));
});

categoryForm.querySelector('#cancel-category-edit').addEventListener('click', () => {
  editCategory();
  categoryForm.elements.name.focus();
});

categoryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = categoryForm.querySelector('#save-category');
  const errorText = categoryForm.querySelector('#category-error');
  errorText.hidden = true;
  submit.disabled = true;
  try {
    if (await change({ action: 'saveCategory', id: categoryEditing?.id, name: categoryForm.elements.name.value })) {
      editCategory();
      categoryForm.elements.name.focus();
      notice(t('Category saved', 'Kategorie gespeichert'));
    }
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

editor.addEventListener('change', (event) => {
  if (event.target.name === 'direction') {
    const baseline = editor.querySelector('#goal-baseline');
    baseline.hidden = event.target.value !== 'decrease';
    baseline.querySelector('input').disabled = baseline.hidden;
    return;
  }
  if (event.target.name === 'every') {
    if (!event.target.value || event.target.valueAsNumber < 1) event.target.value = '1';
    return;
  }
  if (event.target.id === 'routine-unit') {
    const fixed = event.target.value === 'weekdays';
    const count = editor.querySelector('#routine-count');
    const weekdays = editor.querySelector('#routine-weekdays');
    count.closest('.routine-cadence-fields').dataset.fixed = fixed;
    count.hidden = fixed;
    count.querySelector('input').disabled = fixed;
    weekdays.hidden = !fixed;
    for (const input of weekdays.querySelectorAll('input')) input.disabled = !fixed;
    return;
  }
  if (event.target.name === 'trackQuantity') {
    const fieldset = editor.querySelector('#measurement-fields');
    fieldset.hidden = !event.target.checked;
    for (const input of fieldset.querySelectorAll('input')) {
      input.disabled = !event.target.checked;
    }
    return;
  }
  if (event.target.name === 'start') {
    const end = editor.querySelector('[name="end"]');
    const time = editor.querySelector('[name="startTime"]');
    if (end) end.min = event.target.value;
    if (time) time.disabled = !event.target.value;
    return;
  }
  if (event.target.name === 'date') {
    editor.querySelector('[name="dueTime"]').disabled = !event.target.value;
    return;
  }
  if (event.target.id !== 'editor-category') return;
  const reveal = event.target.value === 'new';
  const field = editor.querySelector('#new-category-field');
  const input = field.querySelector('input');
  field.hidden = !reveal;
  input.disabled = !reveal;
  input.required = reveal;
  if (reveal) input.focus();
});

editor.addEventListener('click', (event) => {
  if (event.target.closest('[data-add-milestone]')) {
    const rows = editor.querySelector('.milestone-rows');
    rows.insertAdjacentHTML('beforeend', milestoneRow(undefined, editing.kind === 'routine'));
    rows.lastElementChild.querySelector('[name="milestoneTarget"]').focus();
  }
  const remove = event.target.closest('[data-remove-milestone]');
  if (remove) {
    remove.closest('.milestone-row').remove();
    editor.querySelector('[data-add-milestone]').focus();
  }
});

main.addEventListener('change', (event) => {
  if (event.target.id !== 'category-filter') return;
  categoryFilter = event.target.value;
  render();
});

function adjustMeasurement(entry, kind, amount, direction) {
  const action = kind === 'task' ? 'adjustTask' : 'adjustRoutine';
  return change({ action, kind, id: entry.id, occurrence: entry.schedule?.current, amount, direction }, true);
}

main.addEventListener('submit', async (event) => {
  const form = event.target;
  const { id, progressForm: kind } = form.dataset;
  if (!kind) return;
  event.preventDefault();
  const entry = data[lists[kind]].find((item) => item.id === id);
  if (!entry) return;
  const input = form.elements.amount;
  const amount = kind === 'goal' ? Number(input.value.replace(',', '.')) : input.valueAsNumber;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const saved = kind === 'goal' ? await change({ action: 'setGoalProgress', kind, id, progress: amount }) :
      await adjustMeasurement(entry, kind, amount, Number(button?.value || 1));
    if (!saved) return;
    if (kind === 'goal' && isExpanded(kind, id)) {
      expandedEntry = undefined;
      render();
      main.querySelector('[data-control="update"][data-id="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
      return;
    }
    const current = main.querySelector('[data-progress-form]');
    if (current?.dataset.id === id) current.reset();
  } catch (error) {
    notice(error.message);
    refresh();
  } finally {
    if (button) button.disabled = false;
  }
});

async function handleAction(button) {
  const { action, kind, id } = button.dataset;
  if (action === 'retry') return refresh();
  if (action === 'connect-drive') return connectDrive();
  if (!data) return;
  const entry = kind && data[lists[kind]].find((item) => item.id === id);
  if (action === 'new') return showEditor(kind);
  if (action === 'edit' && entry) return showEditor(kind, entry);
  if (action === 'expand' && entry) {
    expandedEntry = isExpanded(kind, id) ? undefined : { kind, id };
    return render();
  }
  if (action === 'filter') {
    filter = button.dataset.filter;
    return render();
  }
  if (action === 'adjust' && kind === 'goal' && entry) {
    return change({ action: 'adjustGoal', kind, id, direction: Number(button.dataset.direction) }, true);
  }
  if (action === 'adjust' && entry?.measurement) {
    return adjustMeasurement(entry, kind, entry.measurement.step / 1000, Number(button.dataset.direction));
  }
  if (action === 'toggle' && entry) {
    return change({ action: 'complete', kind, id, occurrence: entry.schedule?.current,
      done: kind === 'task' ? !entry.completedOn : !entry.schedule.done });
  }
}

document.querySelector('#editor-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('[type="submit"]');
  const errorText = form.querySelector('#editor-error');
  const { kind, entry } = editing;
  const formData = new FormData(form);
  const fields = Object.fromEntries(formData);
  if (kind === 'routine') {
    fields.unit = fields.cadence === 'weeks' ? 'weeks' : 'days';
    fields.weekdays = fields.cadence === 'weekdays' ? formData.getAll('weekdays').map(Number) : null;
    fields.every = fields.every || 1;
    delete fields.cadence;
  }
  if (kind === 'task' || kind === 'routine') {
    const { trackQuantity, targetAmount, stepAmount, measurementUnit } = fields;
    fields.measurement = trackQuantity ? { target: Number(targetAmount), step: Number(stepAmount), unit: measurementUnit } : null;
    delete fields.trackQuantity;
    delete fields.targetAmount;
    delete fields.stepAmount;
    delete fields.measurementUnit;
  }
  if (kind === 'goal' || (kind === 'routine' && fields.measurement)) {
    const days = formData.getAll('milestoneDays');
    fields.milestones = formData.getAll('milestoneTarget').map((target, index) => ({
      target: Number(target.replace(',', '.')), days: Number(days[index] || 1)
    }));
    delete fields.milestoneTarget;
    delete fields.milestoneDays;
  }
  for (const key of ['every', 'target', 'progress', 'startValue', 'step']) {
    if (Object.hasOwn(fields, key) && fields[key] !== '') fields[key] = Number(String(fields[key]).replace(',', '.'));
  }
  errorText.hidden = true;
  submit.disabled = true;
  try {
    if (await change({ action: 'save', kind, id: entry?.id, fields })) {
      editor.close();
      notice(t('Saved', 'Gespeichert'));
    }
  } catch (error) {
    errorText.textContent = error.message;
    errorText.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

document.querySelector('#delete-entry').addEventListener('click', () => {
  const { kind, entry } = editing;
  const { title } = displayEntry(entry);
  openConfirmation({ action: 'delete', kind, id: entry.id }, t('Remove entry?', 'Eintrag entfernen?'),
    t('“' + title + '” will be removed from your workspace.', '„' + title + '“ wird aus deinem Arbeitsbereich gelöscht.'), editor);
});
document.querySelector('#clear-examples').addEventListener('click', () => {
  openConfirmation({ action: 'clearExamples' }, t('Remove examples?', 'Beispiele entfernen?'),
    t('Daymile removes the built-in examples. Your own entries and edited examples are kept.',
      'Daymile löscht die mitgelieferten Beispiele. Eigene und bearbeitete Einträge bleiben erhalten.'), workspace);
});
for (const button of document.querySelectorAll('[data-close]')) {
  if (button.classList.contains('icon-button')) button.innerHTML = icon('close');
  button.addEventListener('click', () => { if (!pending) button.closest('dialog').close(); });
}
for (const dialog of [editor, workspace, categoryManager, confirmation]) {
  dialog.addEventListener('cancel', (event) => { if (pending) event.preventDefault(); });
}
const settingsButton = document.querySelector('#workspace-button');
settingsButton.querySelector('.settings-icon').innerHTML = icon('settings');
function openSettings() {
  for (const { form, feedback } of workspaceSettings) {
    form.reset();
    feedback.hidden = true;
  }
  workspace.showModal();
}
settingsButton.addEventListener('click', openSettings);

function openSyncSettings() {
  if (!workspace.open) openSettings();
  syncSection.focus({ preventScroll: true });
  syncSection.scrollIntoView({ block: 'start' });
}

workspace.addEventListener('close', () => {
  if (location.hash === '#sync') history.replaceState(history.state, '', '#today');
});

function storageMessage(message, failed = false) {
  storageFeedback.textContent = message;
  storageFeedback.dataset.error = String(failed);
  storageFeedback.hidden = false;
  if (!workspace.open) notice(message);
}

async function withStorage(action) {
  if (storageBusy || pending) return;
  storageBusy = true;
  storageFeedback.hidden = true;
  renderStorage();
  try {
    await action();
  } catch (error) {
    storageMessage(storageError(error), true);
  } finally {
    storageBusy = false;
    renderStorage();
    if (!data && drive && !drive.connected()) render();
  }
}

function connectDrive() {
  return withStorage(async () => {
    await drive.connect();
    await syncRun;
    clearWorkspaceView();
    status('connecting');
    if (await refresh(true)) storageMessage(t('Google Drive connected.', 'Google Drive ist verbunden.'));
  });
}

function clearWorkspaceView() {
  data = undefined;
  loadError = false;
  categoryFilter = '';
  expandedEntry = undefined;
  viewContent.innerHTML = '<p class="loading" role="status">' + t('Loading Daymile …', 'Daymile wird geladen …') + '</p>';
  document.querySelector('#topbar-date').textContent = '';
  document.querySelector('#clear-examples').hidden = true;
  document.querySelector('#manage-categories').disabled = true;
  for (const { form } of workspaceSettings) form.hidden = true;
  render();
}

connectButton.addEventListener('click', connectDrive);
disconnectButton.addEventListener('click', () => withStorage(async () => {
  await syncRun;
  drive.disconnect();
  clearWorkspaceView();
  status('connect');
}));
refreshButton.addEventListener('click', () => withStorage(async () => {
  await syncRun;
  if (await refresh(true)) storageMessage(t('Latest data loaded.', 'Der aktuelle Stand wurde geladen.'));
}));
importButton.addEventListener('click', () => importFile.click());
importFile.addEventListener('change', () => {
  const [file] = importFile.files;
  importFile.value = '';
  if (!file) return;
  return withStorage(async () => {
    await syncRun;
    if (file.size > 2_000_000) throw new Error('invalid_workspace');
    let snapshot;
    try { snapshot = JSON.parse(await file.text()); } catch { throw new Error('invalid_workspace'); }
    await drive.import(snapshot);
    if (await refresh(true)) storageMessage(t('Backup imported.', 'Sicherung importiert.'));
  });
});
exportButton.addEventListener('click', () => withStorage(async () => {
  await syncRun;
  if (!await refresh(true)) return;
  const link = document.createElement('a');
  link.download = 'daymile.json';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}));
for (const { form, input, feedback, action, key, saved } of workspaceSettings) {
  input.addEventListener('input', () => { feedback.hidden = true; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    const value = input.type === 'number' ? input.valueAsNumber : input.value;
    feedback.hidden = true;
    button.disabled = true;
    try {
      if (await change({ action, [key]: value })) {
        feedback.textContent = saved();
        feedback.dataset.error = 'false';
        feedback.hidden = false;
      }
    } catch (error) {
      feedback.textContent = error.message;
      feedback.dataset.error = 'true';
      feedback.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (button) handleAction(button).catch((error) => {
    notice(error.message);
    refresh();
  });
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#sync') return openSyncSettings();
  if (location.hash === '#content') return;
  filter = 'offen';
  expandedEntry = undefined;
  render();
  viewScroll.scrollTop = 0;
  main.focus({ preventScroll: true });
});
const reloadVisible = () => { if (!document.hidden && !storageBusy) refresh(); };
window.addEventListener('focus', reloadVisible);
document.addEventListener('visibilitychange', reloadVisible);
if (!drive) setInterval(reloadVisible, 10000);
const staticCopy = [...document.querySelectorAll('[data-de], [data-de-aria]')].map((element) => ({
  element, text: element.textContent, label: element.getAttribute('aria-label')
}));
function applyLanguage() {
  document.documentElement.lang = language;
  const description = document.querySelector('meta[name="description"]');
  description.content = t('Your personal planner for tasks, routines and goals.',
    'Dein persönlicher Planer für Aufgaben, Routinen und Ziele.');
  workspaceLanguage.value = language;
  for (const { element, text, label } of staticCopy) {
    if (element.dataset.de) element.textContent = t(text, element.dataset.de);
    if (element.dataset.deAria) element.setAttribute('aria-label', t(label, element.dataset.deAria));
  }
  toast.hidden = true;
  status(syncMode);
  render();
}
workspaceLanguage.addEventListener('change', () => {
  language = workspaceLanguage.value;
  try { localStorage.setItem('daymile-language', language); } catch { /* Continue without persistence. */ }
  applyLanguage();
});
applyLanguage();
if (location.hash === '#sync') openSyncSettings();
refresh();
