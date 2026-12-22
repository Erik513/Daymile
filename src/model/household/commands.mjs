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
import * as field from '../shared/fields.mjs';
import { isHouseholdRecord, LEVELS, UNITS } from '../../data/household-schema.mjs';
import { conflict, invalid } from '../shared/errors.mjs';
import { ARTICLE_NAME_MAX, articleFields, articleOf, checkUnit, dropSecond, entryOf, gone, GROUP_LISTS, groupId, HOUSEHOLD_NAME_MAX, oneOf, optionalAmount, setStockAt, stockAt, syncLow, touch, validGroupName } from './articles.mjs';
import { addBasics, BASICS, isUnusedBasic } from './basics.mjs';
import { guessCategoryKey } from './guess-category.mjs';
import { memberCommands, personIds, setPersons, takeMentions, assignPersons } from './members.mjs';
import { convert, parseItemInput, sameName } from './units.mjs';
import { newId } from '../shared/ids.mjs';

const listOf = (command) => {
  if (!GROUP_LISTS.includes(command.list)) throw invalid();
  return command.list;
};

/** One thing for the shopping list, from its part of the quick input. */
function addOne(content, command, mentioned, { stamp }) {
  // An article that is called exactly like the input keeps its number ("Cola 3" stays "Cola 3").
  const known = content.articles.find((entry) => sameName(entry.name, mentioned.text));
  const parsed = known ? { name: known.name, quantity: null, unit: null } : parseItemInput(mentioned.text);
  const name = field.text(parsed.name, ARTICLE_NAME_MAX, ['The name', 'Der Name'], true);
  const named = mentioned.ids.length || mentioned.all;
  const persons = personIds(content, named ? (mentioned.ids.length ? mentioned.ids : undefined) : command.forIds);
  const all = named ? mentioned.all : command.forAll === true;
  let article = content.articles.find((entry) => sameName(entry.name, name));
  if (!article) {
    const basic = BASICS.find(([, german, english]) => sameName(german, name) || sameName(english, name));
    const categoryKey = basic?.[3] ?? guessCategoryKey(name);
    const categoryId = groupId(content, 'categories', command.categoryId) || content.categories.find(({ key }) => categoryKey && key === categoryKey)?.id || '';
    article = { id: newId(), name, categoryId, locationId: '', unit: parsed.unit ?? 'piece', stockMode: 'none', notes: '', changedAt: stamp };
    if (persons) setPersons(article, persons, all);
    content.articles.push(article);
  }
  const unit = parsed.quantity ? parsed.unit ?? article.unit : null;
  checkUnit(article, unit);
  const forIds = persons ?? article.forIds;
  const forAll = persons ? all : all || article.forAll;
  // The same article already waiting on the list gets the amount added instead of a second line.
  const waiting = content.shopping.find((entry) => entry.articleId === article.id && !entry.checkedAt);
  if (waiting && (!parsed.quantity || !waiting.quantity || convert(parsed.quantity, unit, waiting.unit) !== null)) {
    if (parsed.quantity) {
      waiting.quantity = waiting.quantity ? waiting.quantity + convert(parsed.quantity, unit, waiting.unit) : parsed.quantity;
      waiting.unit = waiting.unit ?? unit;
    }
    // Added again for someone: the line is then for them as well; a line for everyone stays for everyone on top.
    if (persons || (all && waiting.forIds)) {
      const ids = personIds(content, [...new Set([...waiting.forIds ?? [], ...persons ?? []])]);
      assignPersons(content, article, ids, all || Boolean(waiting.forAll) || !waiting.forIds, stamp);
    }
    waiting.source = 'manual';
    waiting.changedAt = stamp;
    return;
  }
  if (persons || (all && article.forIds)) assignPersons(content, article, forIds, forAll, stamp);
  content.shopping.push({
    id: newId(), articleId: article.id, ...(parsed.quantity ? { quantity: parsed.quantity, unit } : {}),
    ...(forIds ? { forIds: [...forIds], ...(forAll ? { forAll: true } : {}) } : {}),
    source: 'manual', addedBy: content.members[0].id, changedAt: stamp
  });
}

const commands = {
  ...memberCommands,

  /**
   * Quick input of the shopping list: "2 Milch", "500 g Hack", "Zahnpasta @Anna". A known article keeps its category,
   * unit and persons; a new one gets the category of a basic article or a guess from its name. `@Name`/`@alle` (or else
   * `command.forIds`/`forAll`) say who it is for; without them the entry is for whoever the article is for, else for everyone.
   */
  addItem(content, command, context) {
    const mentioned = takeMentions(content, command.text);
    // "Milch, Eier, Brot" (or one per line) are three things; "Milch 1,5" and an article with a comma in its name are one.
    const known = content.articles.some((entry) => sameName(entry.name, mentioned.text));
    const parts = known ? [] : mentioned.text.split(/,\s+|;|\n/).map((part) => part.trim().replace(/,$/, '')).filter(Boolean);
    for (const text of parts.length ? parts : [mentioned.text]) addOne(content, command, { ...mentioned, text }, context);
  },
  /** Changes the amount of a shopping entry ('' for none) and/or who it is for (`forIds`, none for everyone; `forAll` for everyone on top); only what is given changes. */
  updateItem(content, command, { stamp }) {
    const entry = entryOf(content, command.id);
    if (Object.hasOwn(command, 'quantity')) {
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
    }
    if (Object.hasOwn(command, 'forIds')) assignPersons(content, articleOf(content, entry.articleId), personIds(content, command.forIds ?? []), command.forAll === true, stamp);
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
      if (!before.articles.some(({ id }) => id === article.id)) before.articles.push(structuredClone(article));
      // Counted for the suggestions of the shopping list.
      article.bought = (article.bought ?? 0) + 1;
      if (article.stockMode === 'none') continue;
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
    if (Object.hasOwn(command.fields, 'forIds')) assignPersons(content, next, next.forIds, next.forAll, stamp);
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
