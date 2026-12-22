/**
 * Suggestions under the quick input of the shopping list: while typing, the known articles that match; with an
 * empty field, what is bought often. An article that already waits on the list is not suggested.
 */
import { parseItemInput } from '../../../../model/household/units.mjs';
import { html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { preferences } from '../core/preferences.mjs';
import { articleName } from './household-format.mjs';
import { household } from './household-store.mjs';

const MOST = 6;

/** What is typed, kept so that a re-render shows the same suggestions. */
let typed = '';

/**
 * The suggestions for `input`: `[{ label, text }]`, where `text` is what goes to the list. Of several things
 * ("Milch, Ei") only the last one is completed, and an amount typed with it stays ("500 g Ha" → "500 g Hack").
 */
export function suggestions(data, input) {
  if (!data || input.includes('@')) return [];
  const [, before = '', last = ''] = /^(.*(?:,\s+|;\s*))?(.*)$/s.exec(input) ?? [];
  const waiting = new Set(data.shopping.filter((entry) => !entry.checkedAt).map((entry) => entry.articleId));
  const often = (a, b) => (b.bought ?? 0) - (a.bought ?? 0) || articleName(a).localeCompare(articleName(b), preferences().language);
  const free = data.articles.filter((article) => !waiting.has(article.id));
  if (!last.trim()) {
    return before ? [] : free.filter((article) => article.bought).sort(often).slice(0, MOST).map((article) => ({ label: articleName(article), text: article.name }));
  }
  const { name } = parseItemInput(last);
  const at = last.indexOf(name);
  const query = name.toLocaleLowerCase();
  if (at < 0 || !query) return [];
  const names = (article) => [articleName(article), article.name].map((value) => value.toLocaleLowerCase());
  const starts = (article) => names(article).some((value) => value.startsWith(query));
  return free.filter((article) => names(article).some((value) => value.includes(query)))
    .sort((a, b) => Number(starts(b)) - Number(starts(a)) || often(a, b)).slice(0, MOST)
    .map((article) => ({ label: articleName(article), text: before + last.slice(0, at) + article.name + last.slice(at + name.length) }));
}

function chips(data) {
  const found = preferences().shoppingSuggestions ? suggestions(data, typed) : [];
  if (!found.length) return '';
  const title = typed.trim() ? '' : html`<span class="suggest-title">${t('Often bought', 'Oft gekauft')}</span>`;
  return title + found.map(({ label, text }) => html`<button type="button" class="suggest-chip" data-action="shopping-suggest" data-text="${text}">${raw(icon('plus'))}<span>${label}</span></button>`).join('');
}

/** The strip below the input; it shows while the field has the focus. */
export const suggestionStrip = (data) => html`<div class="shopping-suggest" id="shopping-suggest">${raw(chips(data))}</div>`;

/** Forgets what was typed (after adding it, or when the page is left). */
export function resetSuggestions() {
  typed = '';
  const strip = document.querySelector('#shopping-suggest');
  if (strip) strip.innerHTML = chips(household.data);
}

document.addEventListener('input', (event) => {
  if (event.target.id !== 'shopping-input') return;
  typed = event.target.value;
  const strip = document.querySelector('#shopping-suggest');
  if (strip) strip.innerHTML = chips(household.data);
});
window.addEventListener('hashchange', () => { typed = ''; });

// The strip closes a moment after the field is left, so that a tap on it (or on a row below) lands where it was aimed.
document.addEventListener('focusin', (event) => {
  if (event.target.id === 'shopping-input') event.target.form.classList.add('is-typing');
});
document.addEventListener('focusout', (event) => {
  if (event.target.id !== 'shopping-input') return;
  const form = event.target.form;
  setTimeout(() => { if (!form.contains(document.activeElement)) form.classList.remove('is-typing'); }, 200);
});
// A tap on a suggestion keeps the focus (and the keyboard) in the field.
document.addEventListener('mousedown', (event) => {
  if (event.target.closest?.('.shopping-suggest')) event.preventDefault();
});
