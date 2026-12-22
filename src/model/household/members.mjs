/**
 * The people of a household and who an article or a shopping entry is for. `forIds` lists member
 * ids; no list (or an empty one) means everyone, which is the default. With `forAll` it is for
 * everyone and, on top of that, especially for the listed people. Everything is by id, so a
 * later database can link a member to an account without touching the articles.
 */
import * as field from '../shared/fields.mjs';
import { conflict, invalid, notFound } from '../shared/errors.mjs';
import { sameName } from './units.mjs';
import { newId } from '../shared/ids.mjs';

export const MEMBER_NAME_MAX = 40;

/** The stored form of `ids`: only members that exist, each once; nobody is stored as no list. Choosing all members keeps them: they are then each assigned. */
export function personIds(content, ids) {
  if (ids === undefined || ids === null) return undefined;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw invalid();
  const chosen = content.members.filter(({ id }) => ids.includes(id)).map(({ id }) => id);
  if (chosen.length !== new Set(ids).size) throw invalid();
  return chosen.length ? chosen : undefined;
}

/** Sets or clears `forIds` and `forAll` of a record (an article or an entry); `forAll` only says something next to persons. */
export function setPersons(record, ids, all = false) {
  if (ids) record.forIds = ids;
  else delete record.forIds;
  if (ids && all) record.forAll = true;
  else delete record.forAll;
}

/**
 * Who something is for belongs to the article: the stock and every line of the shopping list show the same persons,
 * so a change on either side goes to both.
 */
export function assignPersons(content, article, ids, all, stamp) {
  for (const record of [article, ...content.shopping.filter((entry) => entry.articleId === article.id)]) {
    if ((record.forIds ?? []).join() === (ids ?? []).join() && Boolean(record.forAll) === Boolean(ids && all)) continue;
    setPersons(record, ids && [...ids], all);
    record.changedAt = stamp;
  }
}

function memberOf(content, id) {
  const member = content.members.find((entry) => entry.id === id);
  if (!member) throw notFound('This person has already been removed.', 'Diese Person wurde bereits entfernt.');
  return member;
}

function validMemberName(content, name, member) {
  const value = field.text(name ?? '', MEMBER_NAME_MAX, ['The name', 'Der Name'], true);
  if (content.members.some((other) => other !== member && sameName(other.name, value))) {
    throw conflict('There is already a person called ' + value + '.', 'Es gibt schon eine Person „' + value + '“.');
  }
  return value;
}

/** Finds `@Name` and `@alle` words of a quick input and returns the text without them, the ids they name and whether everyone was named. */
export function takeMentions(content, text) {
  const ids = [];
  let all = false;
  const rest = String(text ?? '').replace(/(^|\s)@(\S+)/g, (whole, space, word) => {
    // The whole name, or the first word of a longer name when only one person starts with it ("@Max" for "Max Mustermann").
    const firstWord = content.members.filter(({ name }) => sameName(name.split(/\s+/)[0], word));
    const member = content.members.find(({ name }) => sameName(name, word)) ?? (firstWord.length === 1 ? firstWord[0] : undefined);
    if (!member && (sameName(word, 'alle') || sameName(word, 'all'))) {
      all = true;
      return space;
    }
    if (!member) return whole;
    if (!ids.includes(member.id)) ids.push(member.id);
    return space;
  }).replace(/\s+/g, ' ').trim();
  return { text: rest, ids, all };
}

export const memberCommands = {
  addMember(content, command) {
    content.members.push({ id: newId(), name: validMemberName(content, command.name), role: 'member' });
  },

  renameMember(content, command) {
    const member = memberOf(content, command.id);
    member.name = validMemberName(content, command.name, member);
  },

  /** Removes a person; what was for them only is for everyone again. The owner stays. */
  removeMember(content, command) {
    const member = memberOf(content, command.id);
    if (member.role === 'owner') throw conflict('The owner of the household cannot be removed.', 'Der Besitzer des Haushalts kann nicht entfernt werden.');
    content.members.splice(content.members.indexOf(member), 1);
    for (const record of [...content.articles, ...content.shopping]) {
      if (!record.forIds?.includes(member.id)) continue;
      setPersons(record, personIds(content, record.forIds.filter((id) => id !== member.id)), record.forAll);
    }
  }
};
