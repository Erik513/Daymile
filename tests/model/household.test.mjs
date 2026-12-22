import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository, STORAGE_KEY } from '../../src/data/browser-repository.mjs';
import { isHouseholdContent } from '../../src/data/household-schema.mjs';
import { applyHouseholdChange } from '../../src/model/household/commands.mjs';
import { householdService } from '../../src/model/household/service.mjs';
import { householdContentFromSnapshot } from '../../src/model/household/snapshot.mjs';
import { parseItemInput } from '../../src/model/household/units.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

const HOUSEHOLD_KEY = 'daymile-household';

function setup(storage = memoryStorage()) {
  const repository = browserRepository(storage, { key: HOUSEHOLD_KEY, isContent: isHouseholdContent });
  const household = householdService(repository, () => new Date('2026-12-05T10:00:00Z'));
  const change = (command) => household.change('me', command);
  return { household, change, storage };
}

const article = (data, name) => data.articles.find((entry) => entry.name === name);
const entryFor = (data, name) => data.shopping.find((entry) => entry.articleId === article(data, name)?.id);

test('an article at two storage locations: the total counts, each location has its own amount', () => {
  const content = { name: 'H', members: [{ id: 'm', name: 'Me' }], categories: [], locations: [{ id: 'a', name: 'Kitchen' }, { id: 'b', name: 'Cellar' }], articles: [], shopping: [] };
  const run = (command) => applyHouseholdChange(content, command, { now: new Date('2026-01-01T00:00:00Z') });
  run({ action: 'saveArticle', fields: { name: 'Pasta', stockMode: 'amount', locationId: 'a', otherLocationId: 'b', stock: 2, otherStock: 4, minStock: 8 } });
  const article = () => content.articles[0];
  assert.deepEqual([article().stock, article().otherStock, content.shopping.length], [6000, 4000, 0]);
  run({ action: 'adjustStock', id: article().id, locationId: 'b', delta: -1 });
  run({ action: 'adjustStock', id: article().id, locationId: 'a', delta: -5 });
  assert.deepEqual([article().stock, article().otherStock, content.shopping[0].quantity], [3000, 3000, 5000]);
  // The target for one location only: just that amount counts, and what is bought goes there.
  run({ action: 'saveArticle', id: article().id, fields: { targetLocationId: 'a', stock: 8, otherStock: 3 } });
  assert.equal(content.shopping.length, 0);
  run({ action: 'saveArticle', id: article().id, fields: { targetLocationId: 'b' } });
  run({ action: 'checkItem', id: content.shopping[0].id, checked: true });
  run({ action: 'finishShopping' });
  assert.deepEqual([article().stock, article().otherStock], [16000, 8000]);
  run({ action: 'saveArticle', id: article().id, fields: { targetLocationId: '', stock: 0, otherStock: 3 } });
  run({ action: 'saveArticle', id: article().id, fields: { otherLocationId: '' } });
  assert.deepEqual([article().stock, article().otherStock], [3000, undefined]);
  run({ action: 'saveArticle', id: article().id, fields: { otherLocationId: 'b', stock: 1, otherStock: 2 } });
  run({ action: 'deleteGroup', list: 'locations', id: 'a' });
  assert.deepEqual([article().locationId, article().otherLocationId, article().stock], ['b', undefined, 3000]);
});

test('a new household has its owner and the usual categories and locations, stored apart from the planner', async () => {
  const storage = memoryStorage();
  const { household } = setup(storage);
  const planner = plannerService(browserRepository(storage), () => new Date('2026-12-05T10:00:00Z'));
  const data = await household.read('me');
  await planner.read('me');
  assert.equal(data.members.length, 1);
  assert.equal(data.members[0].role, 'owner');
  assert.deepEqual(data.categories.map(({ name }) => name).slice(0, 3), ['Obst & Gemüse', 'Brot & Backwaren', 'Kühlregal']);
  assert.deepEqual(data.locations.map(({ key }) => key), ['kitchen', 'fridge', 'freezer', 'cupboard', 'sink', 'cellar', 'bathroom']);
  assert.ok(['spices', 'sauces', 'electronics'].every((key) => data.categories.some((category) => category.key === key)));
  assert.deepEqual(data.counts, { open: 0, inCart: 0, low: 0 });
  assert.ok(storage.getItem(HOUSEHOLD_KEY) && storage.getItem(STORAGE_KEY), 'two documents side by side');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).content.articles, undefined);
});

test('an older household gets kitchen, under the sink, spices, sauces and electronics once; untouched basics move there and are kept by level', async () => {
  const storage = memoryStorage();
  const id = (key) => 'id-' + key;
  const group = (key, name) => ({ id: id(key), key, name });
  const stamp = '2026-12-01T10:00:00Z';
  storage.setItem(HOUSEHOLD_KEY, JSON.stringify({ revision: 3, content: {
    id: 'h1', name: 'Zuhause', members: [{ id: 'm1', name: 'Ich', role: 'owner' }],
    categories: [group('produce', 'Obst & Gemüse'), group('pantry', 'Vorrat & Konserven'), group('drinks', 'Getränke'), group('household', 'Haushalt'), group('other', 'Sonstiges')],
    locations: [group('fridge', 'Kühlschrank'), group('cupboard', 'Vorratsschrank')],
    articles: [
      { id: 'a1', key: 'salt', name: 'Salz', categoryId: id('pantry'), locationId: id('cupboard'), unit: 'pack', stockMode: 'amount', stock: 1000, changedAt: stamp },
      { id: 'a3', key: 'dishsoap', name: 'Spülmittel', categoryId: id('household'), locationId: '', unit: 'piece', stockMode: 'amount', stock: 0, changedAt: stamp },
      { id: 'a2', key: 'pepper', name: 'Pfeffer', categoryId: id('other'), locationId: id('fridge'), unit: 'pack', stockMode: 'amount', stock: 0, changedAt: stamp }
    ],
    shopping: [] } }));
  const { household, change } = setup(storage);
  const data = await household.read('me');
  assert.deepEqual(data.categories.map(({ key }) => key), ['produce', 'pantry', 'spices', 'sauces', 'drinks', 'household', 'electronics', 'other'], 'each at its place');
  assert.deepEqual(data.locations.map(({ key }) => key), ['kitchen', 'fridge', 'cupboard', 'sink']);
  const groupKey = (list, groupId) => data[list].find((entry) => entry.id === groupId)?.key;
  assert.deepEqual([groupKey('categories', article(data, 'Salz').categoryId), groupKey('locations', article(data, 'Salz').locationId)], ['spices', 'kitchen']);
  assert.equal(groupKey('locations', article(data, 'Spülmittel').locationId), 'sink');
  assert.deepEqual([groupKey('categories', article(data, 'Pfeffer').categoryId), groupKey('locations', article(data, 'Pfeffer').locationId)], ['other', 'fridge'], 'what the user chose stays');
  // Basics still at 0 are kept by level, "in stock", from now on; counted ones stay counted.
  assert.deepEqual([article(data, 'Spülmittel').stockMode, article(data, 'Spülmittel').level, article(data, 'Spülmittel').stock], ['level', 'ok', undefined]);
  assert.deepEqual([article(data, 'Salz').stockMode, article(data, 'Salz').stock], ['amount', 1000]);
  assert.equal(data.counts.low, 0, 'nothing goes on the list by it');
  // Removed again by the user: it does not come back.
  const kitchen = data.locations.find(({ key }) => key === 'kitchen');
  await change({ action: 'deleteGroup', list: 'locations', id: kitchen.id });
  assert.equal((await household.read('me')).locations.some(({ key }) => key === 'kitchen'), false);
});

test('the quick input understands an amount and a unit in front of the name', () => {
  const cases = {
    'Milch': ['Milch', null, null],
    '2 Milch': ['Milch', 2000, null],
    '2x Milch': ['Milch', 2000, 'piece'],
    '500 g Hack': ['Hack', 500000, 'g'],
    '500g Hack': ['Hack', 500000, 'g'],
    '1,5 l Wasser': ['Wasser', 1500, 'l'],
    '2 Packungen Kaffee': ['Kaffee', 2000, 'pack'],
    '2 rote Paprika': ['rote Paprika', 2000, null],
    '  3   Eier ': ['Eier', 3000, null],
    '7up': ['7up', null, null],
    'Milch 2': ['Milch', 2000, null],
    'Milch x2': ['Milch', 2000, 'piece'],
    'Milch 2x': ['Milch', 2000, 'piece'],
    'Hack 500 g': ['Hack', 500000, 'g'],
    'Wasser 1,5l': ['Wasser', 1500, 'l'],
    '2 Cola 1 l': ['Cola 1 l', 2000, null],
    'Milch 1,5': ['Milch 1,5', null, null],
    'Mehl 405': ['Mehl 405', null, null],
    'Mehl Type 45': ['Mehl Type 45', null, null],
    'Omega 3': ['Omega 3', null, null],
    'Vitamin B 12': ['Vitamin B 12', null, null],
    'Cola 6 Dosen': ['Cola 6 Dosen', null, null],
    'Vitamin D3': ['Vitamin D3', null, null]
  };
  for (const [input, [name, quantity, unit]] of Object.entries(cases)) {
    assert.deepEqual(parseItemInput(input), { name, quantity, unit }, input);
  }
});

test('adding to the list reuses a known article and adds up amounts instead of a second line', async () => {
  const { household, change } = setup();
  const dairy = (await household.read('me')).categories.find(({ key }) => key === 'chilled');
  await change({ action: 'saveArticle', fields: { name: 'Milch', categoryId: dairy.id, unit: 'l', stockMode: 'amount', stock: 1 } });
  let data = await change({ action: 'addItem', text: '2 milch' });
  assert.equal(data.articles.length, 1, 'matched by name, whatever the case');
  assert.deepEqual([entryFor(data, 'Milch').quantity, entryFor(data, 'Milch').unit], [2000, 'l'], 'a number without unit takes the article unit');
  data = await change({ action: 'addItem', text: '500 ml Milch' });
  assert.equal(data.shopping.length, 1);
  assert.equal(entryFor(data, 'Milch').quantity, 2500);
  // Something unknown becomes a new article that is only on the list, not in the stock.
  data = await change({ action: 'addItem', text: 'Geschenkpapier' });
  assert.equal(article(data, 'Geschenkpapier').stockMode, 'none');
  assert.equal(entryFor(data, 'Geschenkpapier').quantity, undefined);
  assert.equal(data.counts.open, 2);
  // An amount in a unit the stock cannot take is refused with a hint.
  await assert.rejects(change({ action: 'addItem', text: '2 Packungen Milch' }), /kept in stock in l/);
  await assert.rejects(change({ action: 'addItem', text: '   ' }), /name/);
  // A known article whose name ends in a number is not split into name and amount.
  await change({ action: 'saveArticle', fields: { name: 'Pflegestufe 3', stockMode: 'none' } });
  data = await change({ action: 'addItem', text: 'pflegestufe 3' });
  assert.equal(entryFor(data, 'Pflegestufe 3').quantity, undefined);
});

test('an article below its minimum goes on the list once; a removed entry stays off until the stock changes', async () => {
  const { change } = setup();
  let data = await change({ action: 'saveArticle', fields: { name: 'Kaffee', unit: 'pack', stockMode: 'amount', stock: 3, minStock: 3 } });
  assert.equal(data.shopping.length, 0);
  // 2 of 3 is still more than half: not low yet.
  data = await change({ action: 'adjustStock', id: article(data, 'Kaffee').id, delta: -1 });
  assert.equal(article(data, 'Kaffee').low, false);
  // 1 of 3 is less than half: it goes on the list, filled up to the target.
  data = await change({ action: 'adjustStock', id: article(data, 'Kaffee').id, delta: -1 });
  assert.equal(article(data, 'Kaffee').low, true);
  assert.deepEqual([entryFor(data, 'Kaffee').source, entryFor(data, 'Kaffee').quantity], ['lowStock', 2000]);
  data = await change({ action: 'adjustStock', id: article(data, 'Kaffee').id, delta: -1 });
  assert.equal(data.shopping.length, 1, 'no second entry');
  // Removed by hand: it does not come back by itself …
  data = await change({ action: 'removeItem', id: entryFor(data, 'Kaffee').id });
  data = await change({ action: 'addItem', text: 'Brot' });
  assert.equal(entryFor(data, 'Kaffee'), undefined);
  // … only when the stock changes again.
  data = await change({ action: 'setStock', id: article(data, 'Kaffee').id, stock: 1 });
  assert.equal(entryFor(data, 'Kaffee').quantity, 2000);
  // Enough again: the automatic entry goes away.
  data = await change({ action: 'adjustStock', id: article(data, 'Kaffee').id, delta: 2 });
  assert.equal(entryFor(data, 'Kaffee'), undefined);
  // An article kept by level goes on the list when it is "low" or "empty".
  data = await change({ action: 'saveArticle', fields: { name: 'Salz', stockMode: 'level' } });
  data = await change({ action: 'setLevel', id: article(data, 'Salz').id, level: 'empty' });
  assert.equal(entryFor(data, 'Salz').quantity, undefined);
  assert.equal(data.counts.low, 1);
});

test('finishing the shopping adds what was bought to the stock, and can be taken back right after', async () => {
  const { change } = setup();
  await change({ action: 'saveArticle', fields: { name: 'Mehl', unit: 'kg', stockMode: 'amount', stock: 0.5 } });
  await change({ action: 'saveArticle', fields: { name: 'Salz', stockMode: 'level', level: 'empty' } });
  await change({ action: 'addItem', text: '500 g Mehl' });
  let data = await change({ action: 'addItem', text: 'Kerzen' });
  await assert.rejects(change({ action: 'finishShopping' }), /Nothing is ticked/);
  for (const name of ['Mehl', 'Salz', 'Kerzen']) data = await change({ action: 'checkItem', id: entryFor(data, name).id, checked: true });
  assert.deepEqual([data.counts.open, data.counts.inCart], [0, 3]);
  assert.equal(article(data, 'Mehl').stock, 500, 'ticking alone does not change the stock');
  data = await change({ action: 'finishShopping' });
  assert.equal(article(data, 'Mehl').stock, 1000, '500 g added to a stock kept in kg');
  assert.equal(article(data, 'Salz').level, 'ok');
  assert.equal(data.shopping.length, 0);
  assert.equal(data.canUndoFinish, true);
  data = await change({ action: 'undoFinishShopping' });
  assert.equal(article(data, 'Mehl').stock, 500);
  assert.equal(article(data, 'Salz').level, 'empty');
  assert.equal(data.counts.inCart, 3);
  // Only right after: any other change ends the chance to take it back.
  await change({ action: 'finishShopping' });
  data = await change({ action: 'addItem', text: 'Milch' });
  assert.equal(data.canUndoFinish, false);
  await assert.rejects(change({ action: 'undoFinishShopping' }), /nothing to take back/);
});

test('categories and locations can be renamed, moved and deleted; a deleted article can be restored', async () => {
  const { change } = setup();
  let data = await change({ action: 'saveArticle', fields: { name: 'Eis', stockMode: 'amount', stock: 2 } });
  const freezer = data.locations.find(({ key }) => key === 'freezer');
  data = await change({ action: 'saveArticle', id: article(data, 'Eis').id, fields: { locationId: freezer.id } });
  data = await change({ action: 'saveGroup', list: 'locations', id: freezer.id, name: 'Gefriertruhe' });
  assert.deepEqual([data.locations[2].name, data.locations[2].key], ['Gefriertruhe', undefined]);
  data = await change({ action: 'moveGroup', list: 'locations', id: freezer.id, direction: -1 });
  assert.equal(data.locations[1].id, freezer.id);
  await assert.rejects(change({ action: 'saveGroup', list: 'locations', name: 'kühlschrank' }), /already exists/);
  data = await change({ action: 'deleteGroup', list: 'locations', id: freezer.id });
  assert.equal(article(data, 'Eis').locationId, '');
  // Delete with undo: the article and its entries come back.
  data = await change({ action: 'addItem', text: 'Eis' });
  const backup = { articles: [article(data, 'Eis')].map(({ low, ...stored }) => stored), shopping: [entryFor(data, 'Eis')] };
  data = await change({ action: 'deleteArticle', id: article(data, 'Eis').id });
  assert.deepEqual([data.articles.length, data.shopping.length], [0, 0]);
  data = await change({ action: 'restore', ...backup });
  assert.deepEqual([article(data, 'Eis').stock, data.shopping.length], [2000, 1]);
  await assert.rejects(change({ action: 'saveArticle', fields: { name: 'eis' } }), /already an article/);
});

test('damaged household data is refused instead of being shown half', async () => {
  const storage = memoryStorage();
  storage.setItem(HOUSEHOLD_KEY, JSON.stringify({ revision: 1, content: { id: 'h', name: 'Haushalt', members: [], categories: [], locations: [], articles: [], shopping: [] } }));
  await assert.rejects(setup(storage).household.read('me'), /invalid_workspace/);
});

test('a new household can start with examples; "remove examples" keeps edited ones; a backup round-trips', async () => {
  const storage = memoryStorage();
  const repository = browserRepository(storage, { key: HOUSEHOLD_KEY, isContent: isHouseholdContent });
  const household = householdService(repository, () => new Date('2026-12-05T10:00:00Z'), { examples: true });
  let data = await household.read('me');
  assert.equal(data.articles.length, 5);
  assert.ok(data.articles.every((entry) => entry.sample));
  assert.deepEqual(data.counts, { open: 3, inCart: 0, low: 2 }, 'coffee and washing-up liquid are low and on the list, apples too');
  // A backup holds the snapshot; it converts back into content the household can read.
  const content = householdContentFromSnapshot(JSON.parse(JSON.stringify(data)));
  assert.ok(isHouseholdContent(content));
  assert.equal(content.articles[0].low, undefined, 'derived fields are dropped');
  assert.throws(() => householdContentFromSnapshot({ ...data, articles: 'none' }));
  // Edit one example: it is the user's own from now on.
  const milk = article(data, 'Milch');
  data = await household.change('me', { action: 'saveArticle', id: milk.id, fields: { name: 'Hafermilch' } });
  data = await household.change('me', { action: 'clearExamples' });
  assert.deepEqual(data.articles.map(({ name }) => name), ['Hafermilch']);
  assert.equal(data.shopping.length, 0, 'their entries went with them');
});

test('the basic stock: kept by level and in stock, quick input, have and should have, unused ones go', async () => {
  const storage = memoryStorage();
  const repository = browserRepository(storage, { key: HOUSEHOLD_KEY, isContent: isHouseholdContent });
  const household = householdService(repository, () => new Date('2026-12-05T10:00:00Z'), { basics: true, name: 'WG' });
  const change = (command) => household.change('me', command);
  let data = await household.read('me');
  assert.equal(data.name, 'WG');
  assert.ok(data.articles.length > 40);
  assert.ok(data.articles.every((entry) => entry.stockMode === 'level' && entry.level === 'ok' && entry.key));
  assert.deepEqual(data.counts, { open: 0, inCart: 0, low: 0 }, 'nothing is low or on the list yet');
  const pasta = article(data, 'Nudeln');
  assert.equal(pasta.locationId, data.locations.find(({ key }) => key === 'cupboard').id);
  // Adding them again adds nothing twice.
  data = await change({ action: 'addBasics' });
  assert.equal(data.articles.filter(({ key }) => key === 'pasta').length, 1);

  // Have 3, should have 2: more than enough is fine. Should have 5: still more than half. Should have 7: 4 go on the list.
  data = await change({ action: 'addStockItem', text: '3 Nudeln' });
  assert.equal(article(data, 'Nudeln').stock, 3000);
  data = await change({ action: 'setTarget', id: pasta.id, target: 2 });
  assert.equal(article(data, 'Nudeln').low, false);
  data = await change({ action: 'setTarget', id: pasta.id, target: 5 });
  assert.equal(entryFor(data, 'Nudeln'), undefined);
  data = await change({ action: 'setTarget', id: pasta.id, target: 7 });
  assert.equal(entryFor(data, 'Nudeln').quantity, 4000);
  // The target in steps: one more, then down to nothing (no target any more).
  data = await change({ action: 'adjustTarget', id: pasta.id, delta: 1 });
  assert.equal(article(data, 'Nudeln').minStock, 8000);
  for (let step = 0; step < 8; step++) data = await change({ action: 'adjustTarget', id: pasta.id, delta: -1 });
  assert.equal(article(data, 'Nudeln').minStock, undefined);
  data = await change({ action: 'setTarget', id: pasta.id, target: 7 });
  data = await change({ action: 'setTarget', id: pasta.id, target: '' });
  assert.equal(article(data, 'Nudeln').minStock, undefined);
  assert.equal(entryFor(data, 'Nudeln'), undefined, 'the automatic entry goes again');

  // Without an amount the quick input keeps a new article by level, in stock.
  data = await change({ action: 'addStockItem', text: 'Kapern' });
  assert.deepEqual([article(data, 'Kapern').stockMode, article(data, 'Kapern').level], ['level', 'ok']);
  // A basic article marked "low" is used: it goes on the list and is not removed with the unused ones.
  data = await change({ action: 'setLevel', id: article(data, 'Salz').id, level: 'low' });
  assert.ok(entryFor(data, 'Salz'));

  // A new name from the quick input: kept by amount, in the location of the page.
  const cellar = data.locations.find(({ key }) => key === 'cellar').id;
  data = await change({ action: 'addStockItem', text: '6 Bier', locationId: cellar });
  assert.deepEqual([article(data, 'Bier').stock, article(data, 'Bier').locationId, article(data, 'Bier').stockMode], [6000, cellar, 'amount']);

  // Renaming a basic article makes it the user's own.
  data = await change({ action: 'saveArticle', id: pasta.id, fields: { notes: 'Vollkorn' } });
  assert.equal(article(data, 'Nudeln').key, 'pasta');
  data = await change({ action: 'saveArticle', id: pasta.id, fields: { name: 'Spaghetti' } });
  assert.equal(article(data, 'Spaghetti').key, undefined);

  // Unused basic articles can be removed at once; used and own ones stay.
  const before = data.articles.length;
  data = await change({ action: 'removeUnusedBasics' });
  assert.deepEqual(data.articles.map(({ name }) => name).sort(), ['Bier', 'Kapern', 'Salz', 'Spaghetti']);
  assert.ok(before > data.articles.length);

  // A private storage location, and the name of the household.
  data = await change({ action: 'setGroupPrivate', list: 'locations', id: cellar, private: true });
  assert.deepEqual([data.locations.find(({ id }) => id === cellar).private, data.locations.find(({ id }) => id === cellar).ownerId], [true, data.members[0].id]);
  data = await change({ action: 'setGroupPrivate', list: 'locations', id: cellar, private: false });
  assert.equal(data.locations.find(({ id }) => id === cellar).private, undefined);
  await assert.rejects(change({ action: 'setGroupPrivate', list: 'categories', id: data.categories[0].id, private: true }), /Invalid/);
  data = await change({ action: 'renameHousehold', name: 'Mein Zimmer' });
  assert.equal(data.name, 'Mein Zimmer');
  assert.ok(isHouseholdContent(householdContentFromSnapshot(JSON.parse(JSON.stringify(data)))));
});

test('several things typed at once become several entries', async () => {
  const { change } = setup();
  const data = await change({ action: 'addItem', text: '2 Milch, Eier, Mehl 405, Saft 1,5 l' });
  assert.deepEqual(data.shopping.map((entry) => [data.articles.find(({ id }) => id === entry.articleId).name, entry.quantity ?? null]),
    [['Milch', 2000], ['Eier', null], ['Mehl 405', null], ['Saft', 1500]]);
});

test('how often something was bought is counted, kept by the editor and taken back with the finish', async () => {
  const { change } = setup();
  let data = await change({ action: 'addItem', text: 'Kerzen' });
  await change({ action: 'checkItem', id: entryFor(data, 'Kerzen').id, checked: true });
  data = await change({ action: 'finishShopping' });
  assert.equal(article(data, 'Kerzen').bought, 1, 'also for an article that is not kept in stock');
  data = await change({ action: 'undoFinishShopping' });
  assert.equal(article(data, 'Kerzen').bought, undefined);
  data = await change({ action: 'finishShopping' });
  data = await change({ action: 'saveArticle', id: article(data, 'Kerzen').id, fields: { notes: 'weiß' } });
  assert.equal(article(data, 'Kerzen').bought, 1);
});
