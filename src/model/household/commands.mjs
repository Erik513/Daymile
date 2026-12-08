/**
 * Changes to the household: the shopping list, the stock and the categories and
 * storage locations. Every change is a command (`{ action, ... }`) applied to the
 * stored content, the same way the planner works; a later sync sends the same
 * commands to the database.
 *
 * Rules:
 * - An article whose stock falls to half of its target or less (or whose level is "low" or "empty")
 *   gets an entry on the shopping list, once: removing that entry by hand keeps it off
 *   until the stock changes again.
 * - An article can have a second storage location. `stock` is always the total (target and shopping
 *   list use it); `otherStock` is the part of it at the second location. The target counts for both,
 *   or only for `targetLocationId`; what is bought goes there, else to the first location.
 * - Ticking an entry only puts it in the cart; "finish shopping" adds what was bought
 *   to the stock and clears the ticked entries. It can be taken back right after.
 */
import { isHouseholdRecord, LEVELS, STOCK_MODES, UNITS } from '../../data/household-schema.mjs';
import { conflict, invalid, notFound, PlannerError } from '../errors.mjs';
import * as field from '../fields.mjs';
import { newId } from '../ids.mjs';
import { addBasics, BASICS, isUnusedBasic } from './basics.mjs';
import { convert, parseItemInput, sameName } from './units.mjs';

const ARTICLE_NAME_MAX = 80;
const GROUP_NAME_MAX = 40;
const HOUSEHOLD_NAME_MAX = 40;
const NOTES_MAX = 1000;
const GROUP_LISTS = ['categories', 'locations'];

const UNIT_NAMES = {
  piece: ['pieces', 'Stück'], pack: ['packs', 'Packungen'], g: ['g', 'g'], kg: ['kg', 'kg'], ml: ['ml', 'ml'], l: ['l', 'l']
};

const gone = () => notFound('This item has already been removed.', 'Dieser Eintrag wurde bereits entfernt.');

function articleOf(content, id) {
  const article = content.articles.find((entry) => entry.id === id);
  if (!article) throw gone();
  return article;
}

function entryOf(content, id) {
  const entry = content.shopping.find((item) => item.id === id);
  if (!entry) throw gone();
  return entry;
}

const oneOf = (value, list) => {
  if (!list.includes(value)) throw invalid();
  return value;
};

/** '' or the id of an existing category or location. */
function groupId(content, list, id) {
  if (id === undefined || id === null || id === '') return '';
  if (typeof id !== 'string' || !content[list].some((group) => group.id === id)) throw invalid();
  return id;
}

/** An amount entered as a decimal number, stored in thousandths; '' or null for none. */
const optionalAmount = (value, label, minimum = 0) => value === '' || value === null || value === undefined ? null : field.quantity(value, label, minimum);

/** How much of an article is at `locationId`: the second location holds `otherStock`, the first one the rest. */
export function stockAt(article, locationId) {
  const other = article.otherStock ?? 0;
  return article.otherLocationId && locationId === article.otherLocationId ? other : article.stock - other;
}

/** The amount the target is compared with: the total, or what is at the one location the target is for. */
export const targetStock = (article) => article.targetLocationId ? stockAt(article, article.targetLocationId) : article.stock;

/** Drops the second location; the whole amount is then at the first one. */
function dropSecond(article) {
  delete article.otherLocationId;
  delete article.otherStock;
  delete article.targetLocationId;
}

/** Sets the amount at `locationId` (the first location unless it is the second one); the total follows. */
function setStockAt(article, locationId, amount) {
  const second = Boolean(article.otherLocationId) && locationId === article.otherLocationId;
  const rest = article.stock - stockAt(article, locationId);
  const next = Math.min(Math.max(0, amount), field.MAX_QUANTITY - rest);
  article.stock = rest + next;
  if (second) article.otherStock = next;
}

/** Marks an article as changed: a basic article is no longer "unused" (see isUnusedBasic). */
function touch(article, stamp) {
  article.changedAt = stamp;
  delete article.fresh;
}

/** A shopping entry for an article tracked by amount must be in a unit that converts to the article's unit. */
function checkUnit(article, unit) {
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
function syncLow(content, article, stamp) {
  const listed = content.shopping.find((entry) => entry.articleId === article.id);
  if (isLow(article)) {
    if (listed) return;
    const quantity = missingAmount(article);
    content.shopping.push({
      id: newId(), articleId: article.id, ...(quantity ? { quantity, unit: article.unit } : {}),
      source: 'lowStock', addedBy: content.members[0].id, changedAt: stamp
    });
  } else if (listed && listed.source === 'lowStock' && !listed.checkedAt) {
    content.shopping.splice(content.shopping.indexOf(listed), 1);
  }
}

/** Validates the fields of an article (new or changed) and returns the stored form. */
function articleFields(content, input, article, stamp) {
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
  if (stockMode === 'level') next.level = oneOf(value('level') ?? 'ok', LEVELS);
  return next;
}

/** Validates the name of a category or storage location. */
function validGroupName(content, list, name, group) {
  const value = field.text(name ?? '', GROUP_NAME_MAX, ['The name', 'Der Name'], true);
  if (content[list].some((other) => other !== group && sameName(other.name, value))) {
    throw conflict('This name already exists.', 'Diesen Namen gibt es schon.');
  }
  return value;
}

const listOf = (command) => {
  if (!GROUP_LISTS.includes(command.list)) throw invalid();
  return command.list;
};

const commands = {
  /** Quick input of the shopping list: "2 Milch", "500 g Hack". A known article keeps its category and unit. */
  addItem(content, command, { stamp }) {
    const parsed = parseItemInput(command.text);
    const name = field.text(parsed.name, ARTICLE_NAME_MAX, ['The name', 'Der Name'], true);
    let article = content.articles.find((entry) => sameName(entry.name, name));
    if (!article) {
      article = { id: newId(), name, categoryId: groupId(content, 'categories', command.categoryId), locationId: '',
        unit: parsed.unit ?? 'piece', stockMode: 'none', notes: '', changedAt: stamp };
      content.articles.push(article);
    }
    const unit = parsed.quantity ? parsed.unit ?? article.unit : null;
    checkUnit(article, unit);
    // The same article already waiting on the list gets the amount added instead of a second line.
    const waiting = content.shopping.find((entry) => entry.articleId === article.id && !entry.checkedAt);
    if (waiting && (!parsed.quantity || !waiting.quantity || convert(parsed.quantity, unit, waiting.unit) !== null)) {
      if (parsed.quantity) {
        waiting.quantity = waiting.quantity ? waiting.quantity + convert(parsed.quantity, unit, waiting.unit) : parsed.quantity;
        waiting.unit = waiting.unit ?? unit;
      }
      waiting.source = 'manual';
      waiting.changedAt = stamp;
      return;
    }
    content.shopping.push({
      id: newId(), articleId: article.id, ...(parsed.quantity ? { quantity: parsed.quantity, unit } : {}),
      source: 'manual', addedBy: content.members[0].id, changedAt: stamp
    });
  },

  /** Changes the amount of a shopping entry ('' for none). */
  updateItem(content, command, { stamp }) {
    const entry = entryOf(content, command.id);
    const quantity = optionalAmount(command.quantity, ['The amount', 'Die Menge'], 1);
    const unit = quantity === null ? null : oneOf(command.unit ?? entry.unit ?? articleOf(content, entry.articleId).unit, UNITS);
    checkUnit(articleOf(content, entry.articleId), unit);
    if (quantity === null) {
      delete entry.quantity;
      delete entry.unit;
    } else {
      entry.quantity = quantity;
      entry.unit = unit;
    }
    entry.source = 'manual';
    entry.changedAt = stamp;
  },

  /** Puts an entry in the cart, or takes it out again. The stock only changes when the shopping is finished. */
  checkItem(content, command, { stamp }) {
    if (typeof command.checked !== 'boolean') throw invalid();
    const entry = entryOf(content, command.id);
    if (command.checked) entry.checkedAt = stamp;
    else delete entry.checkedAt;
    entry.changedAt = stamp;
  },

  removeItem(content, command) {
    content.shopping.splice(content.shopping.indexOf(entryOf(content, command.id)), 1);
  },

  /** Adds everything in the cart to the stock and clears it from the list. */
  finishShopping(content, _command, { stamp }) {
    const bought = content.shopping.filter((entry) => entry.checkedAt);
    if (!bought.length) throw conflict('Nothing is ticked yet.', 'Es ist noch nichts abgehakt.');
    const before = { shopping: structuredClone(content.shopping), articles: [] };
    const touched = [];
    for (const entry of bought) {
      const article = articleOf(content, entry.articleId);
      if (article.stockMode === 'none') continue;
      if (!before.articles.some(({ id }) => id === article.id)) before.articles.push(structuredClone(article));
      if (article.stockMode === 'level') article.level = 'ok';
      else {
        const added = entry.quantity ? convert(entry.quantity, entry.unit, article.unit) : field.QUANTITY_SCALE;
        if (added === null) checkUnit(article, entry.unit);
        setStockAt(article, article.targetLocationId, stockAt(article, article.targetLocationId) + added);
      }
      touch(article, stamp);
      touched.push(article);
    }
    content.shopping = content.shopping.filter((entry) => !entry.checkedAt);
    for (const article of touched) syncLow(content, article, stamp);
    content.lastFinish = before;
  },

  /** Takes back the last "finish shopping" (only right after it, before any other change). */
  undoFinishShopping(content) {
    const last = content.lastFinish;
    if (!last) throw conflict('There is nothing to take back.', 'Es gibt nichts zurückzunehmen.');
    content.shopping = last.shopping.filter((entry) => content.articles.some(({ id }) => id === entry.articleId));
    for (const article of last.articles) {
      const index = content.articles.findIndex(({ id }) => id === article.id);
      if (index >= 0) content.articles[index] = article;
    }
    delete content.lastFinish;
  },

  /** Creates an article (no `id`) or changes one. */
  saveArticle(content, command, { stamp }) {
    const article = command.id ? articleOf(content, command.id) : undefined;
    const next = articleFields(content, command.fields, article, stamp);
    if (article) content.articles[content.articles.indexOf(article)] = next;
    else content.articles.push(next);
    syncLow(content, next, stamp);
  },

  /** Deletes an article together with its entries on the shopping list. */
  deleteArticle(content, command) {
    const article = articleOf(content, command.id);
    content.articles.splice(content.articles.indexOf(article), 1);
    content.shopping = content.shopping.filter((entry) => entry.articleId !== article.id);
  },

  /** Puts deleted articles and entries back (undo of a delete). */
  restore(content, command) {
    const articles = command.articles ?? [];
    const shopping = command.shopping ?? [];
    if (!Array.isArray(articles) || !Array.isArray(shopping) ||
        !articles.every((article) => isHouseholdRecord('article', article)) || !shopping.every((entry) => isHouseholdRecord('entry', entry))) {
      throw invalid();
    }
    for (const article of articles) {
      if (!content.articles.some(({ id }) => id === article.id)) content.articles.push(structuredClone(article));
    }
    for (const entry of shopping) {
      if (!content.shopping.some(({ id }) => id === entry.id) && content.articles.some(({ id }) => id === entry.articleId)) {
        content.shopping.push(structuredClone(entry));
      }
    }
  },

  /** Adds `delta` (a decimal, negative to use something up) to the stock of an article kept by amount. */
  adjustStock(content, command, { stamp }) {
    const article = articleOf(content, command.id);
    if (article.stockMode !== 'amount' || typeof command.delta !== 'number' || command.delta === 0) throw invalid();
    const delta = field.quantity(Math.abs(command.delta), ['The change', 'Die Änderung']) * Math.sign(command.delta);
    setStockAt(article, command.locationId, stockAt(article, command.locationId) + delta);
    touch(article, stamp);
    syncLow(content, article, stamp);
  },

  setStock(content, command, { stamp }) {
    const article = articleOf(content, command.id);
    if (article.stockMode !== 'amount') throw invalid();
    setStockAt(article, command.locationId, field.quantity(command.stock, ['The stock', 'Der Bestand'], 0));
    touch(article, stamp);
    syncLow(content, article, stamp);
  },

  /** Sets "in stock", "low" or "empty" for an article kept by level. */
  setLevel(content, command, { stamp }) {
    const article = articleOf(content, command.id);
    if (article.stockMode !== 'level') throw invalid();
    article.level = oneOf(command.level, LEVELS);
    touch(article, stamp);
    syncLow(content, article, stamp);
  },

  /** Creates (no `id`) or renames a category or storage location (`list`: 'categories' or 'locations'). */
  saveGroup(content, command) {
    const list = listOf(command);
    const group = command.id ? content[list].find(({ id }) => id === command.id) : undefined;
    if (command.id && !group) throw gone();
    const name = validGroupName(content, list, command.name, group);
    if (!group) {
      content[list].push({ id: newId(), name });
      return;
    }
    if (group.name !== name) {
      group.name = name;
      delete group.key; // A renamed default is the user's own name from now on.
    }
  },

  /** Deletes a category or storage location; its articles keep going without one. */
  deleteGroup(content, command) {
    const list = listOf(command);
    const index = content[list].findIndex(({ id }) => id === command.id);
    if (index < 0) throw gone();
    content[list].splice(index, 1);
    const key = list === 'categories' ? 'categoryId' : 'locationId';
    for (const article of content.articles) {
      if (list === 'locations' && article.otherLocationId === command.id) {
        // The amount stays, now all at the first location.
        dropSecond(article);
      }
      if (article[key] !== command.id) continue;
      article[key] = '';
      if (list === 'locations' && article.otherLocationId) {
        // The second location becomes the first one; the amounts of both are kept in the total.
        article.locationId = article.otherLocationId;
        dropSecond(article);
      }
    }
  },

  /** Removes the example articles (and their entries); edited ones are no longer examples and stay. */
  clearExamples(content) {
    const examples = new Set(content.articles.filter((article) => article.sample).map(({ id }) => id));
    content.articles = content.articles.filter(({ id }) => !examples.has(id));
    content.shopping = content.shopping.filter((entry) => !examples.has(entry.articleId));
  },

  /** Makes a storage location private (only for the member who owns it, once the household is shared) or visible to all. */
  setGroupPrivate(content, command) {
    if (command.list !== 'locations' || typeof command.private !== 'boolean') throw invalid();
    const group = content.locations.find(({ id }) => id === command.id);
    if (!group) throw gone();
    if (command.private) {
      group.private = true;
      group.ownerId = group.ownerId || content.members[0].id;
    } else {
      delete group.private;
      delete group.ownerId;
    }
  },

  renameHousehold(content, command) {
    content.name = field.text(command.name ?? '', HOUSEHOLD_NAME_MAX, ['The name', 'Der Name'], true);
  },

  /** Adds the basic articles the household does not have yet (stock 0, no target). */
  addBasics(content, _command, { stamp }) {
    addBasics(content, stamp);
  },

  /** Removes basic articles that were never used (no stock, no target, not on the list). */
  removeUnusedBasics(content) {
    content.articles = content.articles.filter((article) => !isUnusedBasic(content, article));
  },

  /**
   * Quick input of the stock: "3 Nudeln" sets the stock of Nudeln to 3 (creating the article, kept by
   * amount, with the category, location and unit of a basic article of that name, or in `locationId`);
   * "Nudeln" without an amount keeps it by level, "in stock".
   */
  addStockItem(content, command, { stamp }) {
    const parsed = parseItemInput(command.text);
    const name = field.text(parsed.name, ARTICLE_NAME_MAX, ['The name', 'Der Name'], true);
    let article = content.articles.find((entry) => sameName(entry.name, name));
    if (!article) {
      const basic = BASICS.find(([, german, english]) => sameName(german, name) || sameName(english, name));
      const group = (list, key) => content[list].find((entry) => entry.key === key)?.id ?? '';
      article = {
        id: newId(), name, categoryId: basic ? group('categories', basic[3]) : '',
        locationId: groupId(content, 'locations', command.locationId) || (basic?.[4] ? group('locations', basic[4]) : ''),
        unit: parsed.unit ?? basic?.[5] ?? 'piece', ...(parsed.quantity ? { stockMode: 'amount', stock: 0 } : { stockMode: 'level', level: 'ok' }), notes: '', changedAt: stamp
      };
      content.articles.push(article);
    } else if (!parsed.quantity && article.stockMode !== 'amount') {
      // "Nudeln" without an amount: there is some; kept by level it is "in stock" again.
      article.stockMode = 'level';
      article.level = 'ok';
    } else if (article.stockMode !== 'amount') {
      article.stockMode = 'amount';
      article.stock = 0;
      delete article.level;
      if (parsed.unit) article.unit = parsed.unit;
    }
    if (parsed.quantity) {
      const amount = parsed.unit ? convert(parsed.quantity, parsed.unit, article.unit) : parsed.quantity;
      if (amount === null) checkUnit(article, parsed.unit);
      setStockAt(article, command.locationId, amount);
    }
    touch(article, stamp);
    syncLow(content, article, stamp);
  },

  /** Changes the target ("should have") by `delta` (a decimal); at 0 or below the article has no target any more. */
  adjustTarget(content, command, { stamp }) {
    const article = articleOf(content, command.id);
    if (article.stockMode !== 'amount' || typeof command.delta !== 'number' || command.delta === 0) throw invalid();
    const delta = field.quantity(Math.abs(command.delta), ['The change', 'Die Änderung']) * Math.sign(command.delta);
    const target = Math.min((article.minStock ?? 0) + delta, field.MAX_QUANTITY);
    if (target > 0) article.minStock = target;
    else delete article.minStock;
    touch(article, stamp);
    syncLow(content, article, stamp);
  },

  /** Sets the target ("should have") of an article kept by amount; '' or null for none. */
  setTarget(content, command, { stamp }) {
    const article = articleOf(content, command.id);
    if (article.stockMode !== 'amount') throw invalid();
    const target = optionalAmount(command.target, ['The target', 'Das Soll']);
    if (target === null) delete article.minStock;
    else article.minStock = target;
    touch(article, stamp);
    syncLow(content, article, stamp);
  },

  /** Moves a category or storage location one place up (-1) or down (1). */
  moveGroup(content, command) {
    const list = listOf(command);
    if (command.direction !== -1 && command.direction !== 1) throw invalid();
    const groups = content[list];
    const index = groups.findIndex(({ id }) => id === command.id);
    if (index < 0) throw gone();
    const target = index + command.direction;
    if (target < 0 || target >= groups.length) return;
    [groups[index], groups[target]] = [groups[target], groups[index]];
  }
};

/** Applies `command` to the household content. `context.now` is the time of the change. */
export function applyHouseholdChange(content, command, { now }) {
  if (!command || typeof command !== 'object' || !Object.hasOwn(commands, command.action)) throw invalid();
  // Undo of "finish shopping" is only offered right after it.
  if (command.action !== 'finishShopping' && command.action !== 'undoFinishShopping') delete content.lastFinish;
  commands[command.action](content, command, { stamp: now.toISOString() });
}
