/** Daymile browser app: wires routing, rendering and user input together. */
import { notify, setupDialogs } from './app/dialogs.mjs';
import { openActions, renderActions } from './app/actions.mjs';
import { openEditor } from './app/editor.mjs';
import { formatDate, formatPercent, html, raw } from './app/format.mjs';
import { t, translateStatic } from './app/i18n.mjs';
import { icon } from './app/icons.mjs';
import { applyAppearance, onPreferenceChange, preferences } from './app/preferences.mjs';
import { connectDrive, openSettings, renderSettings } from './app/settings.mjs';
import { change, drive, onChange, onStatus, refresh, store } from './app/store.mjs';
import { KIND_LIST, PAGES, pageInfo, pageProgress, renderPage, view } from './app/views.mjs';

const main = document.querySelector('main');
const navigation = document.querySelector('#navigation');
const header = document.querySelector('#page-header');
const viewScroll = document.querySelector('#view-scroll');
const viewContent = document.querySelector('#view-content');
const syncStatus = document.querySelector('#sync-status');

const currentPage = () => {
  const key = location.hash.slice(1);
  return PAGES.includes(key) ? key : preferences().startPage;
};

/* ----- Rendering ----- */

function renderNavigation() {
  const active = currentPage();
  navigation.innerHTML = PAGES.map((key) => {
    const { icon: name, title } = pageInfo(key);
    const count = store.data && key !== 'goals' ? pageProgress(key, store.data) : null;
    const open = count ? count.total - count.done : 0;
    return html`<a href="#${key}"${raw(key === active ? ' aria-current="page"' : '')}>${raw(icon(name))}<span>${title}</span>${raw(open ? '<span class="nav-count">' + open + '</span>' : '')}</a>`;
  }).join('');
}

function renderHeader(key) {
  const { title, description } = pageInfo(key);
  const date = store.data ? formatDate(store.data.today, 'full') : '';
  let progress = '';
  if (store.data) {
    const { done, total } = pageProgress(key, store.data);
    const ratio = total ? done / total : 0;
    const message = !total ? (key === 'today' ? t('Nothing due today', 'Heute steht nichts an') : t('No entries yet', 'Noch keine Einträge')) :
      done === total ? t('All done', 'Alles erledigt') : t(done + ' of ' + total + ' done', done + ' von ' + total + ' erledigt');
    progress = html`<div class="header-progress">
      <div class="ring" data-complete="${total > 0 && done === total}"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" pathLength="100"/><circle class="ring-value" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.round(ratio * 100)} 100"/></svg><span>${formatPercent(ratio)}</span></div>
      <span class="header-progress-text">${message}</span></div>`;
  }
  header.innerHTML = html`<div class="header-copy"><p class="eyebrow">${date}</p><h1 id="page-title">${title}</h1><p class="header-description">${description}</p></div>${raw(progress)}`;
}

function renderWelcome() {
  const message = drive.configured ?
    t('Connect Google Drive to open your planner. Your data stays in your own Drive.', 'Verbinde Google Drive, um deinen Planer zu öffnen. Deine Daten bleiben in deinem eigenen Drive.') :
    t('Google Drive is not set up for this version yet.', 'Google Drive ist für diese Version noch nicht eingerichtet.');
  viewContent.innerHTML = html`<div class="card welcome"><img src="./mark.svg" width="56" height="56" alt="">
    <h2>${t('Welcome to Daymile', 'Willkommen bei Daymile')}</h2>
    <p>${t('Plan tasks, routines and goals in one calm place.', 'Plane Aufgaben, Routinen und Ziele an einem ruhigen Ort.')}</p>
    <p class="hint">${message}</p>
    ${raw(drive.configured ? html`<button type="button" class="button primary" data-action="connect-drive"${raw(store.storageBusy ? ' disabled' : '')}>${raw(icon('cloud'))}${t('Connect Google Drive', 'Google Drive verbinden')}</button>` : '')}
    <div class="button-row"><a class="link" href="./privacy.html">${t('Privacy', 'Datenschutz')}</a><a class="link" href="./terms.html">${t('Terms of use', 'Nutzungsbedingungen')}</a></div>
  </div>`;
}

/** Keeps focus, scroll position and unsaved amount input across a re-render. */
function preserveInteraction(renderContent) {
  const active = document.activeElement;
  const focus = main.contains(active) ? { ...active.dataset, elementId: active.id } : null;
  const input = main.querySelector('[data-progress-form] [name="amount"]');
  const draft = input && { id: input.form.dataset.id, value: input.value, dirty: input.value !== input.defaultValue, focused: active === input };
  const search = active?.id === 'search' ? { start: active.selectionStart, end: active.selectionEnd } : null;
  const scrollTop = viewScroll.scrollTop;
  renderContent();
  viewScroll.scrollTop = scrollTop;
  if (draft) {
    const replacement = main.querySelector('[data-progress-form] [name="amount"]');
    if (replacement?.form.dataset.id === draft.id) {
      if (draft.dirty) replacement.value = draft.value;
      if (draft.focused) replacement.focus({ preventScroll: true });
    }
  }
  if (search) {
    const field = main.querySelector('#search');
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(search.start, search.end);
  } else if (focus?.elementId === 'category-filter') {
    main.querySelector('#category-filter')?.focus({ preventScroll: true });
  } else if (focus?.action) {
    const match = [...main.querySelectorAll('[data-action]')].find((element) =>
      ['action', 'kind', 'id', 'filter', 'direction', 'control'].every((key) => element.dataset[key] === focus[key]));
    match?.focus({ preventScroll: true });
  }
}

function render() {
  const key = currentPage();
  renderNavigation();
  document.title = pageInfo(key).title + ' · Daymile';
  renderHeader(key);
  if (!store.data) {
    if (drive && !drive.connected()) return renderWelcome();
    viewContent.innerHTML = store.loadError ?
      html`<div class="card welcome"><h2>${t('Your workspace is unavailable', 'Dein Arbeitsbereich ist nicht erreichbar')}</h2><p class="hint">${t('Check your connection and try again.', 'Prüfe deine Verbindung und versuche es erneut.')}</p><button type="button" class="button primary" data-action="retry">${t('Try again', 'Erneut laden')}</button></div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading Daymile …', 'Daymile wird geladen …')}"><div></div><div></div><div></div></div>`;
    return;
  }
  const { data } = store;
  if (view.categoryFilter && view.categoryFilter !== 'uncategorized' && !data.categories.some(({ id }) => id === view.categoryFilter)) {
    view.categoryFilter = '';
  }
  preserveInteraction(() => { viewContent.innerHTML = renderPage(key, data); });
}

function renderStatus() {
  const labels = {
    connecting: t('Connecting', 'Verbinde'), online: t('Synced', 'Synchronisiert'), offline: t('Offline', 'Offline'),
    saving: t('Saving …', 'Speichert …'), check: t('Check your change', 'Änderung prüfen'), connect: t('Not connected', 'Nicht verbunden')
  };
  syncStatus.querySelector('.sync-label').textContent = labels[store.syncMode];
  syncStatus.dataset.mode = store.syncMode === 'check' ? 'offline' : store.syncMode;
  renderSettings();
}

/* ----- Input ----- */

const entryOf = (kind, id) => kind && store.data?.[KIND_LIST[kind]]?.find((entry) => entry.id === id);

function adjustMeasurement(entry, kind, amount, direction) {
  const action = kind === 'task' ? 'adjustTask' : 'adjustRoutine';
  return change({ action, kind, id: entry.id, occurrence: entry.schedule?.current, amount, direction }, true);
}

const actions = {
  retry: () => refresh(),
  'connect-drive': () => connectDrive(),
  new: ({ kind }) => store.data && openEditor(kind),
  edit: ({ kind }, entry) => entry && openEditor(kind, entry),
  menu: ({ kind }, entry) => entry && openActions(kind, entry),
  expand({ kind, id }, entry) {
    if (!entry) return;
    view.expanded = view.expanded?.kind === kind && view.expanded.id === id ? undefined : { kind, id };
    render();
  },
  filter({ filter }) {
    view.taskFilter = filter;
    render();
  },
  adjust({ kind, id, direction }, entry) {
    if (!entry) return;
    if (kind === 'goal') return change({ action: 'adjustGoal', kind, id, direction: Number(direction) }, true);
    if (entry.measurement) return adjustMeasurement(entry, kind, entry.measurement.step / 1000, Number(direction));
  },
  toggle: ({ kind, id }, entry) => entry && change({
    action: 'complete', kind, id, occurrence: entry.schedule?.current,
    done: kind === 'task' ? !entry.completedOn : !entry.schedule.done
  })
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || !Object.hasOwn(actions, button.dataset.action)) return;
  const { dataset } = button;
  Promise.resolve(actions[dataset.action](dataset, entryOf(dataset.kind, dataset.id))).catch((error) => {
    notify(error.message, 'error');
    refresh();
  });
});

main.addEventListener('input', (event) => {
  if (event.target.id !== 'search') return;
  view.search = event.target.value;
  render();
});

main.addEventListener('change', (event) => {
  if (event.target.id !== 'category-filter') return;
  view.categoryFilter = event.target.value;
  render();
});

main.addEventListener('submit', async (event) => {
  const form = event.target;
  const { id, progressForm: kind } = form.dataset;
  if (!kind) return;
  event.preventDefault();
  const entry = entryOf(kind, id);
  if (!entry) return;
  const input = form.elements.amount;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const saved = kind === 'goal' ?
      await change({ action: 'setGoalProgress', kind, id, progress: Number(input.value.replace(',', '.')) }) :
      await adjustMeasurement(entry, kind, input.valueAsNumber, Number(button?.value || 1));
    if (!saved) return;
    if (kind === 'goal') {
      view.expanded = undefined;
      render();
      return;
    }
    main.querySelector('[data-progress-form]')?.reset();
  } catch (error) {
    notify(error.message, 'error');
    refresh();
  } finally {
    if (button) button.disabled = false;
  }
});

/* Keyboard shortcuts: n = new entry, / = search, 1–4 = switch page. */
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const page = currentPage();
  if (event.key === 'n' && store.data) {
    openEditor({ today: 'task', tasks: 'task', routines: 'routine', goals: 'goal' }[page]);
    event.preventDefault();
  } else if (event.key === '/' && main.querySelector('#search')) {
    main.querySelector('#search').focus();
    event.preventDefault();
  } else if (['1', '2', '3', '4'].includes(event.key)) {
    location.hash = PAGES[Number(event.key) - 1];
  }
});

document.querySelector('#settings-button').addEventListener('click', () => openSettings());

window.addEventListener('hashchange', () => {
  if (location.hash === '#sync') return openSettings('sync');
  if (location.hash === '#content') return;
  view.taskFilter = 'open';
  view.search = '';
  view.expanded = undefined;
  render();
  viewScroll.scrollTop = 0;
  main.focus({ preventScroll: true });
});

const reloadVisible = () => { if (!document.hidden && !store.storageBusy) refresh(); };
window.addEventListener('focus', reloadVisible);
document.addEventListener('visibilitychange', reloadVisible);
if (!drive) setInterval(reloadVisible, 10000);

/* ----- Startup ----- */

function applyLanguage() {
  translateStatic();
  document.querySelector('meta[name="description"]').content =
    t('Your personal planner for tasks, routines and goals.', 'Dein persönlicher Planer für Aufgaben, Routinen und Ziele.');
  renderStatus();
  render();
}

onChange(() => {
  render();
  renderSettings();
  renderActions();
});
onStatus(renderStatus);
onPreferenceChange((_preferences, key) => {
  applyAppearance();
  if (key === null || key === 'language') applyLanguage();
  else render();
  renderSettings();
});

document.querySelector('#settings-button .icon-slot').innerHTML = icon('settings');
setupDialogs();
applyAppearance();
applyLanguage();
if (location.hash === '#sync') openSettings('sync');
refresh();
