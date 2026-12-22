/**
 * The building blocks the pages share. A card head, an empty list, a switch between views or a filter look
 * and behave the same everywhere because every area builds them here.
 */
import { flag, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

/** The head of a card: the coloured icon and the title, what belongs to the title (`note`), then the card's `tools`. */
export const cardHead = ({ tone, iconName, title, note = '', tools = '' }) =>
  html`<header class="card-head"><div class="card-title"><span class="tile-icon ${tone}">${raw(icon(iconName))}</span><h2>${title}</h2>${raw(note)}</div>${raw(tools)}</header>`;

/** Under "could not be loaded": a backup is the way back when stored data is damaged. */
export const restoreButton = () => html`<div class="button-row"><button type="button" class="button primary" data-action="restore">${t('Restore backup', 'Sicherung einspielen')}</button></div>`;

/** The number of entries behind a title or a button. */
export const countBadge = (count) => html`<span class="count">${count}</span>`;

/** What a card shows while it has nothing to list: an icon, a sentence and optionally a way to add something. */
export const emptyState = (iconName, message, extra = '') => html`<div class="empty">${raw(icon(iconName))}<p>${message}</p>${raw(extra)}</div>`;

/**
 * Buttons side by side of which one is chosen. `options` are [value, label, extra] and each button carries
 * `data-action` and the value as `data-<key>`.
 */
export const segmented = ({ label, action, key, options, active, className = '' }) =>
  html`<div class="segmented${raw(className && ' ' + className)}" role="group" aria-label="${label}">${raw(options.map(([value, text, extra = '']) =>
    html`<button type="button" data-action="${action}" data-${raw(key)}="${value}" aria-pressed="${value === active}">${text}${raw(extra)}</button>`).join(''))}</div>`;

/** The bar below the page title that stays at the top while the page scrolls: a switch and what belongs next to it. */
export const areaBar = (content, className = '') => html`<div class="${raw(className && className + ' ')}area-bar">${raw(content)}</div>`;

/** An on/off switch. `attributes` name it; without a visible `text` pass `hidden` for screen readers. */
export const toggle = ({ attributes, checked, text, hidden }) =>
  html`<label class="switch"><input type="checkbox" ${raw(attributes)}${flag('checked', checked)}>${raw(
    text ? html`<span>${text}</span>` : hidden ? html`<span class="sr-only">${hidden}</span>` : '')}</label>`;

/** A compact drop-down for filtering or sorting; its label is read out, not shown. */
export const selectField = ({ iconName, label, control, active }) =>
  html`<label class="select-field compact${raw(active ? ' is-active' : '')}">${raw(iconName ? icon(iconName) : '')}<span class="sr-only">${label}</span>
    ${raw(control)}</label>`;

/** Which toolbars have their filters open. */
const openFilters = new Set();

/**
 * The bar above a list, the same on every page: search, a button for the filters, "+ New". The filters unfold
 * below it; the button shows how many are set. `search` and `add` are HTML (empty to leave them out).
 */
export function listToolbar({ key, search = '', filters = '', count = 0, add = '', before = '' }) {
  const open = openFilters.has(key);
  const label = t('Filter and order', 'Filtern und sortieren');
  return html`<div class="toolbar list-toolbar">${raw(before)}
    <div class="list-toolbar-main">${raw(search)}${raw(filters ? html`<button type="button" class="icon-button filter-button${raw(count ? ' is-active' : '')}" data-filters="${key}" aria-expanded="${String(open)}" aria-label="${label + (count ? ' (' + count + ')' : '')}" title="${label}">${raw(icon('filter'))}${raw(count ? html`<span class="filter-count">${count}</span>` : '')}</button>` : '')}${raw(add)}</div>
    ${raw(filters ? html`<div class="list-filters"${flag('hidden', !open)}>${raw(filters)}</div>` : '')}
  </div>`;
}

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-filters]');
  if (!button) return;
  const { filters: key } = button.dataset;
  const open = !openFilters.has(key);
  if (open) openFilters.add(key);
  else openFilters.delete(key);
  button.setAttribute('aria-expanded', String(open));
  const panel = button.closest('.list-toolbar').querySelector('.list-filters');
  panel.hidden = !open;
  panel.classList.toggle('is-unfolding', open);
});

/** The field that filters the list below it. */
export const searchField = ({ id, label, value }) =>
  html`<label class="search-field"><span class="sr-only">${label}</span>
    <input id="${id}" type="search" placeholder="${t('Search …', 'Suchen …')}" value="${value}" autocomplete="off"></label>`;
