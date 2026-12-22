/**
 * Structural validation of the stored household (shopping list and stock).
 *
 * The household is its own document next to the planner workspace, because it
 * can later be shared with other members while the planner stays personal.
 * Every article and shopping entry is a record of its own (id, changedAt), so
 * a later database can keep one row per record. Amounts are integers in
 * thousandths, as in the planner. Business rules live in the model.
 */

import { hasId, isInstant, isText } from './checks.mjs';

export const UNITS = Object.freeze(['piece', 'pack', 'g', 'kg', 'ml', 'l']);
export const STOCK_MODES = Object.freeze(['amount', 'level', 'none']);
export const LEVELS = Object.freeze(['ok', 'low', 'empty']);
const ROLES = Object.freeze(['owner', 'member']);

const isAmount = (value) => Number.isSafeInteger(value) && value >= 0;
const optional = (check) => (value) => value === undefined || value === null || check(value);
const optionalId = (value) => value === undefined || value === '' || isText(value);
const listOf = (check) => (value) => Array.isArray(value) && value.every(check);

/** Who an article or an entry is for: the ids of members; none means everyone. */
const optionalForAll = (value) => value === undefined || value === true;
const optionalPersons = (value) => value === undefined || (Array.isArray(value) && value.length > 0 && value.every(isText));

const isMember = (member) => hasId(member) && isText(member.name) && ROLES.includes(member.role);

/**
 * A category (shop section) or a storage location; the list order is the order shown.
 * A private location (`private`, with the member who owns it) is only for that member once the
 * household is shared; everything else is seen by all members.
 */
const isGroup = (group) => hasId(group) && isText(group.name) && (group.key === undefined || isText(group.key)) &&
  (group.private === undefined || group.private === true) && optionalId(group.ownerId);

const isArticle = (article) => hasId(article) && isText(article.name) && article.name.length > 0 &&
  optionalId(article.categoryId) && optionalId(article.locationId) && optionalId(article.otherLocationId) && optionalId(article.targetLocationId) &&
  optional(isAmount)(article.otherStock) &&
  UNITS.includes(article.unit) && STOCK_MODES.includes(article.stockMode) &&
  optional(isAmount)(article.stock) && optional(isAmount)(article.minStock) &&
  (article.level === undefined || LEVELS.includes(article.level)) &&
  (article.notes === undefined || isText(article.notes)) && isInstant(article.changedAt) &&
  (article.sample === undefined || article.sample === true) && (article.key === undefined || isText(article.key)) &&
  (article.fresh === undefined || article.fresh === true) && optional(isAmount)(article.bought) && optionalPersons(article.forIds) && optionalForAll(article.forAll);

const isShoppingEntry = (entry) => hasId(entry) && isText(entry.articleId) && entry.articleId.length > 0 &&
  optional(isAmount)(entry.quantity) && (entry.unit === undefined || entry.unit === null || UNITS.includes(entry.unit)) &&
  optional(isInstant)(entry.checkedAt) && ['manual', 'lowStock'].includes(entry.source) &&
  optionalId(entry.addedBy) && isInstant(entry.changedAt) && optionalPersons(entry.forIds) && optionalForAll(entry.forAll);

/** The list and the articles as they were before the last "finish shopping", so it can be taken back. */
const isLastFinish = (value) => value === undefined || (Boolean(value) && listOf(isShoppingEntry)(value.shopping) && listOf(isArticle)(value.articles));

export function isHouseholdContent(content) {
  return Boolean(content) && typeof content === 'object' && hasId(content) && isText(content.name) &&
    listOf(isMember)(content.members) && content.members.length > 0 &&
    listOf(isGroup)(content.categories) && listOf(isGroup)(content.locations) &&
    listOf(isArticle)(content.articles) && listOf(isShoppingEntry)(content.shopping) &&
    content.shopping.every((entry) => content.articles.some(({ id }) => id === entry.articleId)) &&
    isLastFinish(content.lastFinish) &&
    (content.defaultsVersion === undefined || (Number.isInteger(content.defaultsVersion) && content.defaultsVersion > 0));
}

/** Validates a single stored record: 'article' or 'entry' (a shopping list entry). */
export const isHouseholdRecord = (kind, record) => ({ article: isArticle, entry: isShoppingEntry })[kind]?.(record) ?? false;
