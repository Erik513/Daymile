/**
 * Settings dialog with sections for device preferences (stored in this
 * browser) and planner settings (stored with your planner data).
 */
import { formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { PREFERENCE_OPTIONS, moveTodayBlock, preferences, resetPreferences, setPreference } from '../core/preferences.mjs';
import { change, store } from '../core/store.mjs';
import { openHouseholdMenu } from '../household/household-manage.mjs';
import { stockActions } from '../household/household-stock.mjs';
import { onHouseholdChange } from '../household/household-store.mjs';
import { noteActions } from '../notes/notes.mjs';
import { pageInfo } from '../shell/areas.mjs';
import { removeExamples } from '../planner/examples.mjs';
import { exportCalendar } from '../planner/calendar-exchange.mjs';
import { exportFitness } from '../fitness/fitness-details.mjs';
import { askForWeightFile } from '../fitness/import-help.mjs';
import { trips } from '../trips/trips-store.mjs';
import { fitnessPanel, generalPanel, householdPanel, notesPanel, todayPanel, tripsPanel } from './area-panels.mjs';
import { readAutoBackup } from './autobackup.mjs';
import { downloadBackup, restoreBackup, shareBackup } from './backup.mjs';
import { aboutPanel, dataPanel, fillAutoBackups } from './data-panels.mjs';
import { openInstallGuide } from './install-guide.mjs';
import { onInstallChange } from './install.mjs';
import { dialog, groupState, nav, panels, placeArea, shown } from './parts.mjs';
import { plannerPanel } from './planner-panels.mjs';
import { exportTrip, openTripsMenu } from '../trips/trips-menu.mjs';
import { confirmAction, deferWhileEditing, notify, showError } from '../ui/dialogs.mjs';
import { enter } from '../ui/motion.mjs';

/** One section for what applies everywhere, one for Today, one per area (under "Areas"), then data and about. */
const AREA_SECTIONS = ['planner', 'household', 'notes', 'fitness', 'trips'];
const sections = () => [
  { key: 'general', icon: 'globe', title: t('General', 'Allgemein') },
  { key: 'today', icon: 'today', title: t('Today', 'Heute') },
  { key: 'planner', icon: pageInfo('plan').icon, title: pageInfo('plan').title },
  { key: 'household', icon: pageInfo('household').icon, title: pageInfo('household').title },
  { key: 'notes', icon: pageInfo('notes').icon, title: pageInfo('notes').title },
  { key: 'fitness', icon: pageInfo('fitness').icon, title: pageInfo('fitness').title },
  { key: 'trips', icon: pageInfo('trips').icon, title: pageInfo('trips').title },
  { key: 'data', icon: 'download', title: t('Data', 'Daten') },
  { key: 'about', icon: 'info', title: t('About', 'Über') }
];

const panelRenderers = { general: generalPanel, today: todayPanel, planner: plannerPanel, fitness: fitnessPanel, household: householdPanel, notes: notesPanel, trips: tripsPanel, data: dataPanel, about: aboutPanel };

function renderNav() {
  nav.innerHTML = sections().map(({ key, icon: name, title }) => (key === AREA_SECTIONS[0] ? html`<span class="settings-nav-group" role="presentation">${t('Areas', 'Bereiche')}</span>` : '') +
    html`<button type="button" role="tab" data-section="${key}" aria-selected="${String(key === shown.section)}"${raw(AREA_SECTIONS.includes(key) ? ' class="is-area"' : '')}${raw(key === shown.section ? '' : ' tabindex="-1"')}>${raw(icon(name))}<span>${title}</span></button>`).join('');
}

function renderPanel() {
  // Keep open what is open now (also when the 'toggle' event has not arrived yet).
  for (const group of panels.querySelectorAll('[data-group]')) groupState.set(group.dataset.group, group.open);
  if (!sections().some(({ key }) => key === shown.section)) shown.section = 'general';
  const section = sections().find(({ key }) => key === shown.section);
  panels.innerHTML = html`<h3 class="panel-title">${section.title}</h3>` + panelRenderers[shown.section]();
  if (shown.section === 'data') fillAutoBackups();
}

dialog.querySelector('.settings-back').innerHTML = icon('left');

onHouseholdChange(() => renderSettings());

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

/** On a phone the settings are a list of the sections that leads to one page each; `section` opens that page at once. */
export function openSettings(section) {
  dialog.dataset.view = section ? 'panel' : 'list';
  if (section) shown.section = section;
  shown.categoryId = undefined;
  if (!dialog.open) dialog.showModal();
  renderNav();
  renderPanel();
  nav.querySelector('[aria-selected="true"]')?.focus();
}

function selectSection(key) {
  const order = sections().map((section) => section.key);
  const direction = Math.sign(order.indexOf(key) - order.indexOf(shown.section));
  shown.section = key;
  dialog.dataset.view = 'panel';
  shown.categoryId = undefined;
  renderNav();
  renderPanel();
  // Another section starts at its top.
  panels.scrollTop = 0;
  panels.closest('.dialog-body')?.scrollTo(0, 0);
  if (direction) enter(panels, direction);
}

dialog.querySelector('.settings-back').addEventListener('click', () => {
  dialog.dataset.view = 'list';
  nav.querySelector('[aria-selected="true"]')?.focus();
});

nav.addEventListener('click', (event) => {
  const button = event.target.closest('[data-section]');
  if (button) selectSection(button.dataset.section);
});

nav.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  const keys = sections().map(({ key }) => key);
  const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
  selectSection(keys[(keys.indexOf(shown.section) + step + keys.length) % keys.length]);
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
  const { todayBlock } = event.target.dataset;
  if (todayBlock !== undefined) {
    const shownNow = event.target.checked;
    if (todayBlock === 'goals') return void setPreference('todayGoals', shownNow ? 2 : 0);
    return void setPreference('today' + todayBlock[0].toUpperCase() + todayBlock.slice(1), shownNow);
  }
  const { preference, navPlace } = event.target.dataset;
  if (navPlace !== undefined) return void placeArea(event.target.value, Number(navPlace));
  if (!preference) return;
  const input = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
  const option = PREFERENCE_OPTIONS[preference].find((value) => String(value) === String(input));
  setPreference(preference, option);
});

/* ----- Clicks inside panels ----- */

panels.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { preference, value, categoryColor, categoryEdit, categoryDelete, useDeviceZone, autoRestore, autoDownload } = target.dataset;
  if (preference && value !== undefined) {
    setPreference(preference, PREFERENCE_OPTIONS[preference].find((option) => String(option) === value));
    return;
  }
  if (target.dataset.todayMove) {
    // Hidden areas are not listed, so a block moves past its visible neighbour.
    const keys = [...panels.querySelectorAll('[data-today-move="1"]')].map((button) => button.dataset.block);
    const { block } = target.dataset;
    const neighbour = keys[keys.indexOf(block) + Number(target.dataset.todayMove)];
    while (neighbour && (preferences().todayOrder.indexOf(block) - preferences().todayOrder.indexOf(neighbour)) * Number(target.dataset.todayMove) < 0) moveTodayBlock(block, Number(target.dataset.todayMove));
    return;
  }
  if (target.dataset.headerButton) {
    dialog.close();
    document.getElementById(target.dataset.headerButton).click();
    return;
  }
  if (target.dataset.openHousehold) {
    // Its window opens on top of the settings; closing it leads back here.
    openHouseholdMenu(target.dataset.openHousehold);
    return;
  }
  if (target.dataset.basics) {
    stockActions[target.dataset.basics]().catch((error) => notify(error.message, 'error'));
    return;
  }
  if ('openNoteFolders' in target.dataset) {
    dialog.close();
    if (location.hash !== '#notes') location.hash = '#notes';
    noteActions['note-folders']();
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
    notify(t('Backup downloaded', 'Sicherung heruntergeladen'));
    renderSettings();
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
        notify(t('Copy downloaded', 'Kopie heruntergeladen'));
        return;
      }
      confirmRestore(file, t('the copy of ' + formatDate(autoRestore), 'die Kopie vom ' + formatDate(autoRestore)));
    }).catch((error) => notify(error.message, 'error'));
    return;
  }
  if ('install' in target.dataset) return openInstallGuide();
  if ('calendarExport' in target.dataset) return exportCalendar(store.data.events);
  if ('calendarImport' in target.dataset) return document.querySelector('#calendar-file').click();
  if ('fitnessImport' in target.dataset) return askForWeightFile();
  if (target.dataset.fitnessExport) return exportFitness(target.dataset.fitnessExport);
  if ('tripFileImport' in target.dataset) return document.querySelector('#trip-import-file').click();
  if ('tripFileExport' in target.dataset) return exportTrip(trips.data.trips.find(({ id }) => id === panels.querySelector('#export-trip').value));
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
    shown.categoryId = categoryEdit;
    renderPanel();
    panels.querySelector('#category-form [name="name"]').select();
    return;
  }
  if ('categoryCancel' in target.dataset) {
    shown.categoryId = undefined;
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
  if ('resetPreferences' in target.dataset) {
    // It also hides areas that are off by default, so it asks first.
    confirmAction({
      apply: async () => { resetPreferences(); return true; },
      title: t('Reset this device?', 'Gerät zurücksetzen?'),
      text: t('Language, appearance, start page and navigation go back to their defaults, so areas such as Fitness and Trips are hidden again. Your entries are kept.',
        'Sprache, Darstellung, Startseite und Navigation werden auf den Anfang gesetzt, Bereiche wie Fitness und Reisen sind dann wieder ausgeblendet. Deine Einträge bleiben erhalten.'),
      confirmLabel: t('Reset', 'Zurücksetzen'),
      done: t('Device settings reset', 'Geräteeinstellungen zurückgesetzt')
    });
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
    if (await change({ action: 'saveCategory', id: shown.categoryId, name: form.elements.name.value, color })) {
      notify(shown.categoryId ? t('Category saved', 'Kategorie gespeichert') : t('Category added', 'Kategorie angelegt'));
      shown.categoryId = undefined;
      renderPanel();
      panels.querySelector('#category-form [name="name"]').focus();
    }
  } catch (error) {
    showError(errorText, error);
  }
}

panels.addEventListener('change', (event) => {
  if (event.target.id !== 'restore-file') return;
  const [file] = event.target.files;
  event.target.value = '';
  if (file) confirmRestore(file, t('“' + file.name + '”', '„' + file.name + '“'));
});

/** Asks before a backup (`name` says which one) replaces everything in this browser. */
function confirmRestore(file, name) {
  confirmAction({
    apply: async () => { await restoreBackup(file); return true; },
    title: t('Restore backup?', 'Sicherung einspielen?'),
    text: t('All data in this browser is replaced with ' + name + '. This cannot be undone.',
      'Alle Daten in diesem Browser werden durch ' + name + ' ersetzt. Das lässt sich nicht rückgängig machen.'),
    confirmLabel: t('Replace', 'Ersetzen'),
    done: t('Backup restored', 'Sicherung eingespielt')
  });
}

onInstallChange(() => renderSettings());
