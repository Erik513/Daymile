/** Daymile browser app: wires routing, rendering and user input together. */
import { onHoldRelease } from './app/core/hold.mjs';
import { t, translateStatic } from './app/core/i18n.mjs';
import { icon } from './app/core/icons.mjs';
import { applyAppearance, onPreferenceChange, preferences } from './app/core/preferences.mjs';
import { onChange, refresh, store } from './app/core/store.mjs';
import { renderFitnessDetails } from './app/fitness/fitness-details.mjs';
import { openPlanEditor } from './app/fitness/plan-editor.mjs';
import { renderPlansView } from './app/fitness/plans-view.mjs';
import { onHouseholdChange, refreshHousehold } from './app/household/household-store.mjs';
import { HOUSEHOLD_PAGES, renderHouseholdDialog } from './app/household/household.mjs';
import { noteView, openNote, renderNoteDialogs } from './app/notes/notes.mjs';
import { renderActions } from './app/planner/actions.mjs';
import { areaOf, areaTarget, navigationAreas, saveView, view } from './app/shell/areas.mjs';
import { openEditor } from './app/planner/editor/editor.mjs';
import { showDailySummary, updateAppBadge } from './app/planner/reminders.mjs';
import { openSearch } from './app/planner/search.mjs';
import { todayEntries } from './app/planner/today-page.mjs';
import { scheduleAutoBackup } from './app/settings/autobackup.mjs';
import { openInstallGuide } from './app/settings/install-guide.mjs';
import { installState, onInstallChange } from './app/settings/install.mjs';
import { openSettings, renderSettings } from './app/settings/settings.mjs';
import { setupActions } from './app/shell/actions.mjs';
import { setupInputs } from './app/shell/inputs.mjs';
import { wideScreen } from './app/planner/today-page.mjs';
import { currentPage, main, moreMenu, render, viewContent, viewScroll } from './app/shell/render.mjs';
import { offerSharedTrip } from './app/trips/trips-menu.mjs';
import { activeTrip, onTripsChange, refreshTrips, setTripsDay } from './app/trips/trips-store.mjs';
import { renderTripsDialogs } from './app/trips/trips.mjs';
import { celebrate } from './app/ui/celebrate.mjs';
import { setupAutogrow } from './app/ui/autogrow.mjs';
import { setupDialogs } from './app/ui/dialogs.mjs';
import { setupMotion } from './app/ui/motion.mjs';
import { reloadApp, setupPullToRefresh } from './app/ui/refresh.mjs';

setupAutogrow();
setupActions();
setupInputs();

/* Keyboard shortcuts: n = new entry, / = search, Ctrl+K = search everything, 1–9 = switch page. */
// Enter in a field of a trip saves it (by leaving it), as the device keyboard's "done" does.
main.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.matches('input[data-trip-input]')) {
    event.preventDefault();
    event.target.blur();
  }
});

wideScreen.addEventListener('change', () => render());

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && store.data && !document.querySelector('dialog[open]')) {
    openSearch();
    event.preventDefault();
    return;
  }
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const page = currentPage();
  if (event.key === 'n' && store.data) {
    if (HOUSEHOLD_PAGES.includes(page)) main.querySelector('#shopping-input')?.focus();
    else if (page === 'notes') openNote();
    else if (page === 'fitness') openPlanEditor();
    else openEditor({ today: 'task', tasks: 'task', routines: 'routine', goals: 'goal' }[page]);
    event.preventDefault();
  } else if (event.key === '/' && store.data) {
    // Lists have their own filter field; everywhere else "/" searches everything.
    const field = main.querySelector('#search, #note-search');
    if (field) field.focus();
    else openSearch();
    event.preventDefault();
  } else if (/^[1-9]$/.test(event.key) && navigationAreas()[Number(event.key) - 1]) {
    location.hash = areaTarget(navigationAreas()[Number(event.key) - 1]);
  }
});

document.querySelector('#settings-button').addEventListener('click', () => {
  // The settings open at the section of the current area (Fitness → Fitness settings).
  const area = areaOf(currentPage());
  openSettings({ plan: 'planner', fitness: 'fitness', household: 'household', notes: 'notes', trips: 'trips', today: 'today' }[area]);
});
document.querySelector('#reload-button').addEventListener('click', (event) => {
  event.currentTarget.classList.add('loading');
  reloadApp();
});
document.querySelector('#search-button').addEventListener('click', () => store.data && openSearch());
const installButton = document.querySelector('#install-button');
installButton.addEventListener('click', openInstallGuide);
// The install button disappears once Daymile runs as an installed app (or from a local file).
const updateInstallButton = () => { installButton.hidden = installState() === 'installed' || !location.protocol.startsWith('http'); };
onInstallChange(updateInstallButton);
updateInstallButton();

moreMenu.addEventListener('click', (event) => { if (event.target.closest('a')) moreMenu.close(); });

window.addEventListener('hashchange', () => {
  if (location.hash === '#content') return;
  view.taskFilter = 'open';
  view.search = '';
  noteView.search = '';
  view.importantOnly = false;
  view.expanded = undefined;
  render();
  viewScroll.scrollTop = 0;
  main.focus({ preventScroll: true });
});

// Reload when the app returns to the foreground and once a minute, so statuses and the day stay current.
const reloadVisible = () => {
  if (document.hidden) return;
  refresh();
  refreshHousehold();
  refreshTrips();
};
window.addEventListener('focus', reloadVisible);
document.addEventListener('visibilitychange', reloadVisible);
setInterval(reloadVisible, 60_000);

/* ----- Startup ----- */

function applyLanguage() {
  translateStatic();
  document.querySelector('meta[name="description"]').content =
    t('Your personal planner for tasks, routines and goals.', 'Dein persönlicher Planer für Aufgaben, Routinen und Ziele.');
  render();
  renderSettings();
}

/** Celebrates the moment the last entry due today gets done (not when opening an already finished day). */
let remainingToday;
function celebrateFinishedDay() {
  if (!store.data) return;
  const { remaining, doneCount } = todayEntries(store.data);
  const finished = remainingToday > 0 && remaining === 0 && doneCount > 0;
  remainingToday = remaining;
  if (finished && preferences().celebrate) celebrate();
}

// An entry that was held in its place (hold.mjs) goes where it belongs once the hold has run out.
onHoldRelease(() => render());

onHouseholdChange(() => {
  if (store.data) scheduleAutoBackup(store.data);
  render();
  renderSettings();
  renderHouseholdDialog();
});

/** Celebrates the moment everything of the open trip is ticked (not when opening a finished trip). */
let tripOpen;
onTripsChange(() => {
  const trip = activeTrip();
  const open = trip ? { id: trip.id, left: trip.progress.total - trip.progress.done } : undefined;
  if (open && tripOpen?.id === open.id && tripOpen.left > 0 && open.left === 0 && trip.progress.total && preferences().celebrate) celebrate();
  tripOpen = open;
  if (store.data) scheduleAutoBackup(store.data);
  render();
  renderTripsDialogs();
});

onChange(() => {
  setTripsDay(store.data?.today);
  scheduleAutoBackup(store.data);
  renderFitnessDetails();
  renderPlansView();
  renderNoteDialogs();
  celebrateFinishedDay();
  updateAppBadge(store.data);
  // Today says the same in its own summary card; the notice is for when Daymile opens on another page.
  showDailySummary(store.data, currentPage() !== 'today');
  render();
  renderSettings();
  renderActions();
});
onPreferenceChange((_preferences, key) => {
  if (key === 'appBadge' || key === null) updateAppBadge(store.data);
  applyAppearance();
  if (key === null || key === 'language') applyLanguage();
  else render();
  if (key === 'fitnessAlcohol' || key === null) renderFitnessDetails();
  renderSettings();
});

document.querySelector('#settings-button .icon-slot').innerHTML = icon('settings');
document.querySelector('#search-button .icon-slot').innerHTML = icon('search');
document.querySelector('#install-button .icon-slot').innerHTML = icon('download');
document.querySelector('#reload-button .icon-slot').innerHTML = icon('refresh');
setupDialogs();
setupMotion();
// Feels like an app: no web context menu (long press) except in text fields.
document.addEventListener('contextmenu', (event) => { if (!event.target.closest?.('input, textarea, [contenteditable]')) event.preventDefault(); });
setupPullToRefresh(viewScroll);
// Remember which folded sections on Today are open (the toggle event does not bubble).
viewContent.addEventListener('toggle', (event) => {
  const section = event.target.dataset?.section;
  if (!section) return;
  view.openSections[event.target.open ? 'add' : 'delete'](section);
  saveView();
}, true);
applyAppearance();
applyLanguage();
refresh();
refreshHousehold();
refreshTrips().then(offerSharedTrip);
