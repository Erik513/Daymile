/** Drawing what is shown: navigation, header and page, keeping focus, scroll position and typed text. */
import { formatDate, formatPercent, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { store } from '../core/store.mjs';
import { FITNESS_TABS, fitnessToday } from '../fitness/fitness.mjs';
import { HOUSEHOLD_PAGES } from '../household/household.mjs';
import { household } from '../household/household-store.mjs';
import { keepAwake } from '../ui/wake-lock.mjs';
import { areaOf, areaTarget, BOTTOM_BAR_SLOTS, navigationAreas, pageInfo, PLAN_PAGES, saveView, view, visiblePages } from './areas.mjs';
import { eventsSoon, pageProgress, renderPage } from '../planner/views.mjs';
import { backupNotice } from '../settings/backup.mjs';
import { isQuietTripRender } from '../trips/forms.mjs';
import { fitTextareas } from '../ui/autogrow.mjs';
import { fitNotes } from '../notes/notes.mjs';
import { TRIP_PAGES } from '../trips/trips.mjs';
import { enter, keepBars, settle } from '../ui/motion.mjs';

export const main = document.querySelector('main');
export const moreMenu = document.querySelector('#more-menu');
export const newMenu = document.querySelector('#new-menu');
const navigation = document.querySelector('#navigation');
const header = document.querySelector('#page-header');
export const viewScroll = document.querySelector('#view-scroll');
export const viewContent = document.querySelector('#view-content');

export const currentPage = () => {
  const pages = visiblePages();
  const key = location.hash.slice(1);
  if (pages.includes(key)) return key;
  return pages.includes(preferences().startPage) ? preferences().startPage : 'today';
};

/* ----- Rendering ----- */

function navLink(key, active, extraClass = '') {
  const { icon: name, title } = pageInfo(key);
  const progress = (page) => pageProgress(page, store.data);
  const count = !store.data || key === 'trips' || key === 'notes' ? null : key === 'household' ? progress('household') : key === 'plan' ?
    ['tasks', 'routines'].filter((page) => visiblePages().includes(page)).map(progress).reduce((sum, item) => ({ done: sum.done + item.done, total: sum.total + item.total }), { done: 0, total: 0 }) : progress(key);
  // Fitness counts what is missing today (steps, weight), never the trainings of the week.
  const open = key === 'fitness' ? fitnessToday(store.data).missing.length : count ? Math.max(0, count.total - count.done) : 0;
  return html`<a href="#${areaTarget(key)}"${raw(extraClass ? ' class="' + extraClass + '"' : '')}${raw(key === active ? ' aria-current="page"' : '')}>${raw(icon(name))}<span>${title}</span>${raw(open ? '<span class="nav-count">' + open + '</span>' : '')}</a>`;
}

/** Sidebar on computers; on phones the first areas plus "More" when they do not all fit. */
function renderNavigation() {
  const active = areaOf(currentPage());
  const pages = navigationAreas();
  const overflow = pages.length > BOTTOM_BAR_SLOTS ? pages.slice(BOTTOM_BAR_SLOTS - 1) : [];
  const more = overflow.length ? html`<button type="button" class="nav-more"${raw(overflow.includes(active) ? ' aria-current="page"' : '')} data-action="more-menu" aria-haspopup="dialog">${raw(icon('more'))}<span>${t('More', 'Mehr')}</span></button>` : '';
  navigation.innerHTML = pages.map((key) => navLink(key, active, overflow.includes(key) ? 'nav-overflow' : '')).join('') + more;
  moreMenu.querySelector('.more-links').innerHTML = overflow.map((key) => navLink(key, active)).join('');
}

/** "Steps and weight missing", "Weight missing", or all entered: the header of Fitness. */
const fitnessMessage = (missing) => !missing.length ? t('Everything entered today', 'Heute alles eingetragen') :
  missing.length === 2 ? t('Steps and weight missing', 'Schritte und Körpergewicht fehlen') :
  missing[0] === 'steps' ? t('Steps missing', 'Schritte fehlen') : t('Weight missing', 'Körpergewicht fehlt');

function renderHeader(key) {
  // The heading names the area, like the navigation does ("Plan", "Household"); its switch shows the page.
  const { title } = pageInfo(areaOf(key));
  const { description } = pageInfo(key);
  const date = store.data ? formatDate(store.data.today, 'full') : '';
  let progress = '';
  let status = '';
  // Today shows its own summary card instead of the header ring; events have nothing to finish, only a count.
  if (store.data && key === 'events') {
    const soon = eventsSoon(store.data);
    const message = soon ? t(soon + (soon === 1 ? ' event' : ' events') + ' in the next 7 days', soon + (soon === 1 ? ' Termin' : ' Termine') + ' in den nächsten 7 Tagen') :
      t('Nothing in the next 7 days', 'Nichts in den nächsten 7 Tagen');
    status = html`<p class="header-status" aria-hidden="true">${message}</p>`;
    progress = html`<div class="header-progress is-text"><span class="header-progress-text">${message}</span></div>`;
  }
  if (store.data && key === 'notes') {
    // Archived notes and templates are not on the page by default, so they are not counted here.
    const count = store.data.notes.filter((note) => !note.archived && !note.template).length;
    const message = t(count + (count === 1 ? ' note' : ' notes'), count + (count === 1 ? ' Notiz' : ' Notizen'));
    status = html`<p class="header-status" aria-hidden="true">${message}</p>`;
    progress = html`<div class="header-progress is-text"><span class="header-progress-text">${message}</span></div>`;
  }
  // The shopping list needs no ring: the list itself shows what is left, and every line counts on a phone.
  if (store.data && !['today', 'events', 'notes', 'shopping'].includes(key)) {
    const { done, total, articles } = pageProgress(key, store.data);
    const ratio = total ? done / total : 0;
    const message = key === 'stock' ? (!total ? (articles ? t('No targets set yet', 'Noch kein Soll festgelegt') : t('Nothing in stock yet', 'Noch nichts im Vorrat')) : done === total ? t('Everything in stock', 'Alles vorrätig') : t((total - done) + ' running low', (total - done) + ' knapp')) :
      key === 'fitness' && fitnessToday(store.data).total ? fitnessMessage(fitnessToday(store.data).missing) :
      !total ? (TRIP_PAGES.includes(key) ? t('Nothing planned yet', 'Noch nichts geplant') : key === 'fitness' ? t('No plan yet', 'Noch kein Plan') : t('No entries yet', 'Noch keine Einträge')) :
      done === total ? t('All done', 'Alles erledigt') :
      key === 'fitness' ? t(done + ' of ' + total + ' trainings this week', done + ' von ' + total + ' Trainings diese Woche') :
      t(done + ' of ' + total + ' done', done + ' von ' + total + ' erledigt');
    progress = !total ? html`<div class="header-progress is-text"><span class="header-progress-text">${message}</span></div>` : html`<div class="header-progress">
      <div class="ring" data-complete="${total > 0 && done === total}"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" pathLength="100"/>${raw(total ? html`<circle class="ring-value" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.round(ratio * 100)} 100"/>` : '')}</svg><span>${total ? formatPercent(ratio) : '–'}</span></div>
      <span class="header-progress-text">${message}</span></div>`;
    // On a phone the same words stand under the heading, the ring alone on the right.
    status = html`<p class="header-status" aria-hidden="true">${message}</p>`;
  }
  header.innerHTML = html`<div class="header-copy"><p class="eyebrow">${date}</p><h1 id="page-title">${title}</h1><p class="header-description">${description}</p>${raw(status)}</div>${raw(progress)}`;
}

/** Keeps focus, scroll position and unsaved amount input across a re-render. */
function preserveInteraction(renderContent) {
  const active = document.activeElement;
  const focus = main.contains(active) ? { ...active.dataset, elementId: active.id } : null;
  const input = main.querySelector('[data-progress-form] [name="amount"]');
  const draft = input && { id: input.form.dataset.id, value: input.value, dirty: input.value !== input.defaultValue, focused: active === input };
  const search = ['search', 'stock-search', 'note-search'].includes(active?.id) ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
  // The quick input of the shopping list keeps what is being typed while the list re-renders.
  const quick = active?.matches?.('.trip-add-form input') ? active : main.querySelector('#shopping-input');
  const typing = quick && { value: quick.value, focused: active === quick, start: quick.selectionStart, end: quick.selectionEnd };
  const scrollTop = viewScroll.scrollTop;
  renderContent();
  if (draft) {
    const replacement = main.querySelector('[data-progress-form] [name="amount"]');
    if (replacement?.form.dataset.id === draft.id) {
      if (draft.dirty) replacement.value = draft.value;
      if (draft.focused) replacement.focus({ preventScroll: true });
    }
  }
  const quickField = typing && main.querySelector('#' + quick.id);
  if (quickField) {
    quickField.value = typing.value;
    if (typing.focused) {
      quickField.focus({ preventScroll: true });
      quickField.setSelectionRange(typing.start, typing.end);
    }
  }
  if (search) {
    const field = main.querySelector('#' + search.id);
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(search.start, search.end);
  } else if (focus?.tripInput && focus.elementId) {
    // A field of a trip keeps the focus (the next one after a field was saved).
    main.querySelector('#' + CSS.escape(focus.elementId))?.focus({ preventScroll: true });
  } else if (focus?.elementId === 'category-filter') {
    main.querySelector('#category-filter')?.focus({ preventScroll: true });
  } else if (focus?.stockFilter) {
    main.querySelector(`[data-stock-filter="${focus.stockFilter}"]`)?.focus({ preventScroll: true });
  } else if (focus?.action) {
    const match = [...main.querySelectorAll('[data-action]')].find((element) =>
      ['action', 'kind', 'id', 'filter', 'direction', 'control', 'item', 'time', 'mode', 'place', 'plan', 'day', 'exercise', 'date', 'offset', 'preset'].every((key) => element.dataset[key] === focus[key]));
    match?.focus({ preventScroll: true });
  }
}

/**
 * Where the shown view lies: area (in the order of the navigation, which can be rearranged), page within the area
 * (in the order of its switch), view of that page, week. Moving to a higher number comes in from the right, to a
 * lower one from the left: the same side the tapped button or tab lies on.
 */
let shownPlace;
function placeOf(key) {
  const area = areaOf(key);
  const siblings = { plan: PLAN_PAGES, household: HOUSEHOLD_PAGES, trips: TRIP_PAGES }[area] ?? [key];
  const [views, shown] = key === 'today' ? [['day', 'tomorrow', 'week'], view.todayMode] : key === 'tasks' ? [['open', 'done', 'all'], view.taskFilter] :
    key === 'fitness' ? [FITNESS_TABS, view.fitnessTab] : [[], undefined];
  return [navigationAreas().indexOf(area), siblings.filter((page) => visiblePages().includes(page)).indexOf(key), views.indexOf(shown), key === 'today' ? view.reviewOffset : 0];
}

export function render() {
  const key = currentPage();
  if (PLAN_PAGES.includes(key)) view.lastPlan = key;
  if (HOUSEHOLD_PAGES.includes(key)) view.lastHousehold = key;
  if (TRIP_PAGES.includes(key)) view.lastTrip = key;
  if (isQuietTripRender() && TRIP_PAGES.includes(key) && key === renderedPage) return;
  saveView();
  const place = placeOf(key);
  const direction = shownPlace ? Math.sign(place.map((value, index) => value - shownPlace[index]).find(Boolean) ?? 0) : 0;
  const bars = keepBars(main);
  renderNavigation();
  document.title = (globalThis.DAYMILE_DEV ? 'DEV · ' : '') + pageInfo(key).title + ' · Daymile';
  renderHeader(key);
  if (!store.data) {
    viewContent.innerHTML = store.loadError ?
      html`<div class="card welcome"><h2>${t('Your planner could not be loaded', 'Dein Planer konnte nicht geladen werden')}</h2><p class="hint">${store.loadError}</p><div class="button-row"><button type="button" class="button primary" data-action="restore">${t('Restore backup', 'Sicherung einspielen')}</button><button type="button" class="button ghost" data-action="retry">${t('Try again', 'Erneut laden')}</button></div></div>` :
      html`<div class="skeleton" role="status" aria-label="${t('Loading Daymile …', 'Daymile wird geladen …')}"><div></div><div></div><div></div></div>`;
    return;
  }
  if (renderTripLive(key)) return;
  tripRenderPending = false;
  renderedPage = key;
  const { data } = store;
  if (view.categoryFilter && view.categoryFilter !== 'uncategorized' && !data.categories.some(({ id }) => id === view.categoryFilter)) {
    view.categoryFilter = '';
  }
  preserveInteraction(() => { viewContent.innerHTML = (key === 'today' ? backupNotice(data) : '') + renderPage(key, data); });
  // Bars that stay at the top stack: the search and filters sit right below the switch.
  fitTextareas(viewContent);
  fitNotes(viewContent);
  viewContent.style.setProperty('--area-bar-h', (viewContent.querySelector('.area-bar')?.offsetHeight ?? 0) + 'px');
  // A view that was just opened comes in and fills its bars; the same view drawn again only moves what changed.
  bars(Boolean(direction));
  // Another tab or view starts at its top.
  if (direction) viewScroll.scrollTop = 0;
  if (direction) enter(viewContent, direction);
  else settle(viewContent);
  shownPlace = place;
  keepAwake(key === 'shopping' && preferences().shoppingWakeLock && Boolean(household.data?.counts.open));
}

/**
 * While a field of a trip has the focus, only the calculated parts (arrival times, summaries, warnings)
 * are drawn again, so moving from field to field keeps the keyboard; the rest follows once the focus leaves.
 */
let tripRenderPending = false;
/** The page drawn last in full: only the same page can be updated in part. */
let renderedPage;
function renderTripLive(key) {
  const active = document.activeElement;
  if (!TRIP_PAGES.includes(key) || key !== renderedPage || !active?.matches('[data-trip-input]') || !viewContent.contains(active)) return false;
  const next = document.createElement('div');
  next.innerHTML = renderPage(key, store.data);
  for (const element of viewContent.querySelectorAll('[data-live]')) {
    const fresh = next.querySelector('#' + CSS.escape(element.id));
    if (!fresh) continue;
    element.innerHTML = fresh.innerHTML;
    element.hidden = fresh.hidden;
  }
  tripRenderPending = true;
  return true;
}
viewContent.addEventListener('focusout', () => setTimeout(() => {
  if (tripRenderPending && !document.activeElement?.matches('[data-trip-input]')) render();
}));
