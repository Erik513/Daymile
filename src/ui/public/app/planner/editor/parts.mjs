/** The window of the editor and the folded option every part of it is built from. */
import { DECIMAL_PATTERN, decimalInputValue, html, raw } from '../../core/format.mjs';
import { t } from '../../core/i18n.mjs';
import { icon } from '../../core/icons.mjs';

export const dialog = document.querySelector('#editor');
export const form = dialog.querySelector('form');
export const fieldsContainer = dialog.querySelector('#editor-fields');
export const errorText = dialog.querySelector('#editor-error');
/** What the open window is editing. */
export const state = { editing: undefined };

export const optional = () => html` <span class="optional">${t('optional', 'optional')}</span>`;

export const decimalInput = (name, value, extra = '') =>
  html`<input name="${name}" type="text" inputmode="decimal" pattern="${DECIMAL_PATTERN}" value="${decimalInputValue(value)}"${raw(extra)}>`;

/** One folded option; its summary (right side) is filled in by `updateSummaries`. */
export function optionRow(key, iconName, title, body, id = '') {
  return html`<details class="option" data-option="${key}"${raw(id ? ' id="' + id + '"' : '')}>
    <summary>${raw(icon(iconName))}<span class="option-title">${title}</span><span class="option-summary"></span></summary>
    <div class="option-body">${raw(body)}</div>
  </details>`;
}
export const optionList = (rows) => html`<div class="option-list">${raw(rows.join(''))}</div>`;

export function toggleFields(container, enabled) {
  container.hidden = !enabled;
  for (const input of container.querySelectorAll('input, select')) input.disabled = !enabled;
}
