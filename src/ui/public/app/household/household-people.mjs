/**
 * Who a thing is for: the people of the household, the filter "for whom" on the shopping list and the stock,
 * the small name tags on rows and the choice of people. No person chosen means everyone, which is the
 * default; "Everyone" and people together mean everyone and those on top (see model/household/members.mjs).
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

/** Who is chosen, short enough for a button: "Everyone", "Anna", "I, A" or "Everyone + A". */
export function personSummary(data, forIds, forAll) {
  const members = data.members.filter(({ id }) => forIds?.includes(id));
  if (!members.length) return t('Everyone', 'Alle');
  const who = members.length === 1 && !forAll ? memberName(members[0]) : members.map((member) => initials(member, data.members)).join(', ');
  return forAll ? t('Everyone', 'Alle') + ' + ' + who : who;
}

/** The small tags after a name: who it is for. Nothing for everyone alone, so the common case stays quiet. */
export function personTags(data, record) {
  if (!hasPeople(data) || !record?.forIds?.length) return '';
  const members = record.forIds.map((id) => data.members.find((member) => member.id === id)).filter(Boolean);
  if (!members.length) return '';
  const words = t('For ', 'Für ') + (record.forAll ? t('everyone and ', 'alle und ') : '') + members.map(memberName).join(', ');
  const tags = (record.forAll ? [t('All', 'Alle')] : []).concat(members.map((member) => initials(member, data.members)));
  return html`<span class="person-tags" title="${words}">${raw(tags.map((tag) => html`<span class="person-tag">${tag}</span>`).join(''))}<span class="sr-only">${words}</span></span>`;
}

/**
 * The choice of people: "Everyone", one or more people, or both, as chips. Used inside an element
 * with `data-persons` so the handler below keeps them sensible.
 */
export function personChips(data, record = {}, name = 'forIds') {
  const forIds = record?.forIds ?? [];
  const everyone = !forIds.length || Boolean(record.forAll);
  const chip = (value, label, isChecked) => html`<label class="chip"><input type="checkbox" name="${name}" value="${value}"${flag('checked', isChecked)}><span>${label}</span></label>`;
  return html`<div class="chips person-chips" data-persons role="group" aria-label="${t('For', 'Für')}">${raw(chip('', t('Everyone', 'Alle'), everyone) +
    data.members.map((member) => chip(member.id, memberName(member), forIds.includes(member.id))).join(''))}</div>`;
}

/** The choice made in `personChips` inside `root`, as the fields of a command: `forIds` (none = everyone) and `forAll`. */
export function chosenPeople(root, name = 'forIds') {
  const checked = [...root.querySelectorAll(`[data-persons] input[name="${name}"]:checked`)].map((input) => input.value);
  const forIds = checked.filter(Boolean);
  return { forIds, forAll: forIds.length > 0 && checked.includes('') };
}

/**
 * The first person tapped takes the place of "Everyone"; "Everyone" tapped afterwards comes on top.
 * With nobody chosen it is everyone.
 */
document.addEventListener('change', (event) => {
  const input = event.target;
  const group = input.closest?.('[data-persons]');
  if (!group || input.type !== 'checkbox') return;
  const boxes = [...group.querySelectorAll('input')];
  const everyone = boxes.find((box) => box.value === '');
  const people = boxes.filter((box) => box.value !== '');
  if (input !== everyone && input.checked && people.filter((box) => box.checked).length === 1) everyone.checked = false;
  if (!people.some((box) => box.checked)) everyone.checked = true;
});

document.addEventListener('change', (event) => {
  if (!('personFilter' in (event.target.dataset ?? {}))) return;
  chosen = event.target.value;
  remember('householdPerson', chosen);
  redrawHousehold();
});
