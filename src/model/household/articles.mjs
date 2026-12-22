/** The rules for articles, categories and locations: limits, stock at a location, low stock and the fields an article is saved with. */
import * as field from '../shared/fields.mjs';
import { LEVELS, STOCK_MODES, UNITS } from '../../data/household-schema.mjs';
import { conflict, invalid, notFound, PlannerError } from '../shared/errors.mjs';
import { convert, sameName } from './units.mjs';
import { personIds, setPersons } from './members.mjs';
import { newId } from '../shared/ids.mjs';

export const ARTICLE_NAME_MAX = 80;
const GROUP_NAME_MAX = 40;
export const HOUSEHOLD_NAME_MAX = 40;
const NOTES_MAX = 1000;
export const GROUP_LISTS = ['categories', 'locations'];

const UNIT_NAMES = {
  piece: ['pieces', 'Stück'], pack: ['packs', 'Packungen'], g: ['g', 'g'], kg: ['kg', 'kg'], ml: ['ml', 'ml'], l: ['l', 'l']
};

export const gone = () => notFound('This item has already been removed.', 'Dieser Eintrag wurde bereits entfernt.');

export function articleOf(content, id) {
  const article = content.articles.find((entry) => entry.id === id);
  if (!article) throw gone();
  return article;
}

export function entryOf(content, id) {
  const entry = content.shopping.find((item) => item.id === id);
  if (!entry) throw gone();
  return entry;
}

export const oneOf = (value, list) => {
  if (!list.includes(value)) throw invalid();
  return value;
};

/** '' or the id of an existing category or location. */
export function groupId(content, list, id) {
  if (id === undefined || id === null || id === '') return '';
  if (typeof id !== 'string' || !content[list].some((group) => group.id === id)) throw invalid();
  return id;
}

/** An amount entered as a decimal number, stored in thousandths; '' or null for none. */
export const optionalAmount = (value, label, minimum = 0) => value === '' || value === null || value === undefined ? null : field.quantity(value, label, minimum);

/** How much of an article is at `locationId`: the second location holds `otherStock`, the first one the rest. */
export function stockAt(article, locationId) {
  const other = article.otherStock ?? 0;
  return article.otherLocationId && locationId === article.otherLocationId ? other : article.stock - other;
}

/** The amount the target is compared with: the total, or what is at the one location the target is for. */
export const targetStock = (article) => article.targetLocationId ? stockAt(article, article.targetLocationId) : article.stock;

/** Drops the second location; the whole amount is then at the first one. */
export function dropSecond(article) {
  delete article.otherLocationId;
  delete article.otherStock;
  delete article.targetLocationId;
}

/** Sets the amount at `locationId` (the first location unless it is the second one); the total follows. */
export function setStockAt(article, locationId, amount) {
  const second = Boolean(article.otherLocationId) && locationId === article.otherLocationId;
  const rest = article.stock - stockAt(article, locationId);
  const next = Math.min(Math.max(0, amount), field.MAX_QUANTITY - rest);
  article.stock = rest + next;
  if (second) article.otherStock = next;
}

/** Marks an article as changed: a basic article is no longer "unused" (see isUnusedBasic). */
export function touch(article, stamp) {
  article.changedAt = stamp;
  delete article.fresh;
}

/** A shopping entry for an article tracked by amount must be in a unit that converts to the article's unit. */
export function checkUnit(article, unit) {
  if (article.stockMode !== 'amount' || !unit || convert(1, unit, article.unit) !== null) return;
  const [english, german] = UNIT_NAMES[article.unit];
  const other = { g: 'kg', kg: 'g', ml: 'l', l: 'ml' }[article.unit];
  throw new PlannerError(
    article.name + ' is kept in stock in ' + english + '. Enter the amount in ' + english + (other ? ' or ' + other : '') + '.',
    article.name + ' wird im Vorrat in ' + german + ' geführt. Gib die Menge in ' + german + (other ? ' oder ' + other : '') + ' an.');
}

/**
 * True if the article should be bought: half of what it should be or less (7 of 8 bottles is still plenty,
 * 4 of 8 is low; then the list fills it up to the target again), or marked "low" or "empty".
 */
export function isLow(article) {
  if (article.stockMode === 'amount') return article.minStock != null && targetStock(article) * 2 <= article.minStock;
  return article.stockMode === 'level' && (article.level === 'low' || article.level === 'empty');
}

/** How much a low article needs to reach its minimum again, in whole units; null for articles kept by level. */
function missingAmount(article) {
  if (article.stockMode !== 'amount') return null;
  return Math.ceil((article.minStock - targetStock(article)) / field.QUANTITY_SCALE) * field.QUANTITY_SCALE;
}

/**
 * After the stock of an article changed: puts a low article on the shopping list (if it is not there yet),
 * and takes an untouched automatic entry off again once the article is no longer low.
 */
export function syncLow(content, article, stamp) {
  const listed = content.shopping.find((entry) => entry.articleId === article.id);
  if (isLow(article)) {
    if (listed) return;
    const quantity = missingAmount(article);
    content.shopping.push({
      id: newId(), articleId: article.id, ...(quantity ? { quantity, unit: article.unit } : {}), ...(article.forIds ? { forIds: [...article.forIds], ...(article.forAll ? { forAll: true } : {}) } : {}),
      source: 'lowStock', addedBy: content.members[0].id, changedAt: stamp
    });
  } else if (listed && listed.source === 'lowStock' && !listed.checkedAt) {
    content.shopping.splice(content.shopping.indexOf(listed), 1);
  }
}

/** Validates the fields of an article (new or changed) and returns the stored form. */
export function articleFields(content, input, article, stamp) {
  if (!input || typeof input !== 'object') throw invalid();
  const value = (key) => Object.hasOwn(input, key) ? input[key] : article?.[key];
  const name = field.text(value('name') ?? '', ARTICLE_NAME_MAX, ['The name', 'Der Name'], true);
  if (content.articles.some((other) => other !== article && sameName(other.name, name))) {
    throw conflict('There is already an article called ' + name + '.', 'Es gibt schon einen Artikel „' + name + '“.');
  }
  const stockMode = oneOf(value('stockMode') ?? 'none', STOCK_MODES);
  const next = {
    id: article?.id ?? newId(),
    name,
    categoryId: groupId(content, 'categories', value('categoryId')),
    locationId: groupId(content, 'locations', value('locationId')),
    unit: oneOf(value('unit') ?? 'piece', UNITS),
    stockMode,
    notes: field.text(value('notes') ?? '', NOTES_MAX, ['The note', 'Die Notiz']),
    changedAt: stamp
  };
  if (Object.hasOwn(input, 'forIds')) setPersons(next, personIds(content, input.forIds ?? []), input.forAll === true);
  else if (article?.forIds) setPersons(next, personIds(content, article.forIds.filter((id) => content.members.some((member) => member.id === id))), article.forAll);
  let second = groupId(content, 'locations', value('otherLocationId'));
  if (second && !next.locationId) next.locationId = second;
  if (second === next.locationId) second = '';
  if (second) {
    next.otherLocationId = second;
    const scope = value('targetLocationId');
    if (scope === next.locationId || scope === second) next.targetLocationId = scope;
  }
  // A basic article keeps its key (and so its English name) until it is renamed.
  if (article?.key && article.name === name) next.key = article.key;
  if (stockMode === 'amount') {
    // A changed stock or minimum is entered as a decimal; an unchanged one is already stored in thousandths.
    // `stock` and `otherStock` of the input are the amounts at the first and the second location.
    const counted = article?.stockMode === 'amount';
    const kept = (amount) => counted ? convert(amount, article.unit, next.unit) ?? amount : 0;
    const entered = (key) => optionalAmount(input[key], ['The stock', 'Der Bestand']) ?? 0;
    const keptOther = kept(article?.otherStock ?? 0);
    const keptFirst = kept(article?.stock ?? 0) - keptOther;
    const other = !second ? 0 : Object.hasOwn(input, 'otherStock') ? entered('otherStock') : keptOther;
    // Without a second location any more, its amount moves to the first one.
    const first = Object.hasOwn(input, 'stock') ? entered('stock') : second ? keptFirst : keptFirst + keptOther;
    next.stock = Math.min(first + other, field.MAX_QUANTITY);
    if (second) next.otherStock = Math.min(other, next.stock);
    const minimum = Object.hasOwn(input, 'minStock') ? optionalAmount(input.minStock, ['The minimum stock', 'Der Mindestbestand']) :
      article?.stockMode === 'amount' && article.minStock != null ? convert(article.minStock, article.unit, next.unit) ?? article.minStock : null;
    if (minimum !== null) next.minStock = minimum;
  }
  // How often it was bought stays with the article (suggestions of the shopping list).
  if (article?.bought) next.bought = article.bought;
  if (stockMode === 'level') next.level = oneOf(value('level') ?? 'ok', LEVELS);
  return next;
}

/** Validates the name of a category or storage location. */
export function validGroupName(content, list, name, group) {
  const value = field.text(name ?? '', GROUP_NAME_MAX, ['The name', 'Der Name'], true);
  if (content[list].some((other) => other !== group && sameName(other.name, value))) {
    throw conflict('This name already exists.', 'Diesen Namen gibt es schon.');
  }
  return value;
}
