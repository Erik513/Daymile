/** The settings window and what its sections are built from: folding groups, rows, choices and switches. */
import { escapeHtml, flag, foldingGroup, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { PREFERENCE_OPTIONS, preferences, setPreference } from '../core/preferences.mjs';
import { AREA_PREFERENCE, OPTIONAL_AREAS, optionalAreas, pageInfo } from '../planner/areas.mjs';
import { toggle } from '../ui/blocks.mjs';

export const dialog = document.querySelector('#settings');
export const nav = dialog.querySelector('.settings-nav');
export const panels = dialog.querySelector('.settings-panels');
/** Keep in sync with CATEGORY_COLORS in src/data/workspace-schema.mjs. */
export const CATEGORY_COLORS = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet'];
/** The section shown and the category being edited. */
export const shown = { section: 'general', categoryId: undefined };

/** Which groups are open (`section/group` → true or false); untouched groups: only the first one of a section. */
export const groupState = new Map();

/** A group of settings that folds; untouched, only the first of a section is open. */
export function settingsGroup(key, title, body, { count, first = false } = {}) {
  const id = shown.section + '/' + key;
  return foldingGroup(id, title, body, { count, open: groupState.get(id) ?? first });
}

export function settingRow(label, hint, control, id) {
  // Switches carry their own id, so the visible label names them for screen readers.
  id ??= /id="(pref-[\w-]+)"/.exec(control)?.[1];
  return html`<div class="setting-row"><div class="setting-copy"><label${raw(id ? ' for="' + id + '"' : '')}>${label}</label>${raw(hint ? '<p class="hint">' + escapeHtml(hint) + '</p>' : '')}</div><div class="setting-control">${raw(control)}</div></div>`;
}

export function preferenceSelect(key, labels) {
  const value = preferences()[key];
  return html`<select id="pref-${key}" data-preference="${key}">${raw(PREFERENCE_OPTIONS[key].filter((option) => Object.hasOwn(labels, option)).map((option) =>
    html`<option value="${option}"${flag('selected', option === value)}>${labels[option]}</option>`).join(''))}</select>`;
}

export function preferenceSegments(key, labels) {
  const value = preferences()[key];
  return html`<div class="segmented" role="radiogroup">${raw(PREFERENCE_OPTIONS[key].map((option) =>
    html`<button type="button" role="radio" data-preference="${key}" data-value="${option}" aria-checked="${option === value}">${labels[option]}</button>`).join(''))}</div>`;
}

export function preferenceSwitch(key, locked = false) {
  return toggle({ attributes: html`id="pref-${key}" data-preference="${key}"` + (locked ? ' disabled' : ''), checked: preferences()[key] });
}

/** Today and Plan are fixed; the other areas can be switched off, and two of them given the places after those. */
export function navigationGroup() {
  const areas = optionalAreas();
  const place = (index, label) => areas.length > index ? settingRow(label, '', html`<select id="nav-place-${index}" data-nav-place="${index}">${raw(areas.map((area) =>
    html`<option value="${area}"${flag('selected', area === areas[index])}>${pageInfo(area).title}</option>`).join(''))}</select>`, 'nav-place-' + index) : '';
  return settingsGroup('navigation', t('Navigation', 'Navigation'),
    html`<p class="hint">${t('Today and Plan are always there. On a phone five buttons fit; with six areas the last two are under “More”.',
      'Heute und Planen sind immer da. Am Handy passen fünf Knöpfe nebeneinander; bei sechs Bereichen liegen die letzten zwei unter „Mehr“.')}</p>` +
    OPTIONAL_AREAS.map((area) => settingRow(pageInfo(area).title, '', preferenceSwitch(AREA_PREFERENCE[area]))).join('') +
    place(0, t('Third place', 'Dritter Platz')) + place(1, t('Fourth place', 'Vierter Platz')));
}

/** Gives `area` the place `index` among the optional areas; the one there takes the old place of `area`. */
export function placeArea(area, index) {
  const areas = optionalAreas();
  const from = areas.indexOf(area);
  [areas[index], areas[from]] = [areas[from], areas[index]];
  setPreference('navThird', areas[0]);
  if (areas[1]) setPreference('navFourth', areas[1]);
}
