/**
 * Who a thing is for: the people of the household, the filter "for whom" on the shopping list and the stock,
 * the small name tags on rows and the choice of people in the dialogs. No person chosen means everyone,
 * which is the default (see model/household/members.mjs).
 */
import { flag, html, raw } from '../core/format.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { t } from '../core/i18n.mjs';
import { household, redrawHousehold } from './household-store.mjs';
import { selectField } from '../ui/blocks.mjs';

/** The name as shown: the default owner name "Ich" is stored in German. */
export const memberName = (member) => member.role === 'owner' && member.name === 'Ich' ? t('Me', 'Ich') : member.name;

/** One letter, two when another person starts with the same one ("An" and "Ak"). */
function initials(member, members) {
  const letters = Array.from(memberName(member).trim());
  const first = letters[0]?.toLocaleUpperCase() ?? '?';
  const clash = members.some((other) => other !== member && Array.from(memberName(other).trim())[0]?.toLocaleUpperCase() === first);
  return clash ? letters.slice(0, 2).join('') : first;
}

/** The person the pages are filtered by ('' for everyone); a person who is gone no longer filters. */
let chosen = remembered('householdPerson', '');
export function personFilter(data = household.data) {
  if (chosen && !data?.members.some(({ id }) => id === chosen)) chosen = '';
  return chosen;
}

/** More than one person: only then the pages show persons at all. */
export const hasPeople = (data = household.data) => (data?.members.length ?? 0) > 1;

/** True if something for `forIds` (none = everyone) shows under the current filter: with a person chosen only what is assigned to them. */
export const isShown = (forIds, data = household.data) => {
  const person = personFilter(data);
  return !person || Boolean(forIds?.includes(person));
};

/** The filter at the top of a page: one compact drop-down, so it takes the same room for any number of people. Empty while there is only one person. */
export function personFilterBar(data) {
  if (!hasPeople(data)) return '';
  const active = personFilter(data);
  const option = (value, label) => html`<option value="${value}"${flag('selected', value === active)}>${label}</option>`;
  return selectField({ iconName: 'users', label: t('Show things for', 'Zeige Dinge für'), active,
    control: html`<select data-person-filter title="${t('Show things for', 'Zeige Dinge für')}">${raw(option('', t('Everyone', 'Alle')) + data.members.map((member) => option(member.id, memberName(member))).join(''))}</select>` });
}

/** The small tags after a name: who it is for. Nothing for everyone, so the common case stays quiet. */
export function personTags(data, forIds) {
  if (!hasPeople(data) || !forIds?.length) return '';
  const members = forIds.map((id) => data.members.find((member) => member.id === id)).filter(Boolean);
  if (!members.length) return '';
  return html`<span class="person-tags" title="${t('For ', 'Für ') + members.map(memberName).join(', ')}">${raw(members.map((member) => html`<span class="person-tag">${initials(member, data.members)}</span>`).join(''))}<span class="sr-only">${t('For ', 'Für ') + members.map(memberName).join(', ')}</span></span>`;
}

/**
 * The choice of people for a dialog: "Everyone" or one or more people, as chips. Used inside a `.field`
 * with `data-persons` so `wirePersonChips` keeps "Everyone" and the people apart.
 */
export function personChips(data, forIds = [], name = 'forIds') {
  const everyone = !forIds?.length;
  const chip = (value, label, isChecked) => html`<label class="chip"><input type="checkbox" name="${name}" value="${value}"${flag('checked', isChecked)}><span>${label}</span></label>`;
  return html`<div class="chips person-chips" data-persons role="group" aria-label="${t('For', 'Für')}">${raw(chip('', t('Everyone', 'Alle'), everyone) +
    data.members.map((member) => chip(member.id, memberName(member), !everyone && forIds.includes(member.id))).join(''))}</div>`;
}

/** The ids chosen in `personChips` inside `root`; none when "Everyone" is on. */
export const chosenPeople = (root, name = 'forIds') => [...root.querySelectorAll(`[data-persons] input[name="${name}"]:checked`)].map((input) => input.value).filter(Boolean);

/** "Everyone" and the people exclude each other; with nothing chosen, it is everyone. */
document.addEventListener('change', (event) => {
  const input = event.target;
  const group = input.closest?.('[data-persons]');
  if (!group || input.type !== 'checkbox') return;
  const boxes = [...group.querySelectorAll('input')];
  const everyone = boxes.find((box) => box.value === '');
  const people = boxes.filter((box) => box.value !== '');
  if (input === everyone) for (const box of people) box.checked = false;
  else if (input.checked) everyone.checked = false;
  if (!people.some((box) => box.checked)) everyone.checked = true;
});

document.addEventListener('change', (event) => {
  if (!('personFilter' in (event.target.dataset ?? {}))) return;
  chosen = event.target.value;
  remember('householdPerson', chosen);
  redrawHousehold();
});
