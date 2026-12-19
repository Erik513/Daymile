import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { isHouseholdContent } from '../../src/data/household-schema.mjs';
import { householdService } from '../../src/model/household/service.mjs';
import { guessCategoryKey } from '../../src/model/household/guess-category.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

function setup() {
  const repository = browserRepository(memoryStorage(), { key: 'daymile-household', isContent: isHouseholdContent });
  const household = householdService(repository, () => new Date('2026-12-14T10:00:00Z'), { basics: true });
  return { household, change: (command) => household.change('me', command) };
}

const byName = (data, name) => data.articles.find((article) => article.name === name);
const entryOf = (data, name) => data.shopping.find((entry) => entry.articleId === byName(data, name)?.id);
const memberId = (data, name) => data.members.find((member) => member.name === name).id;

async function withAnna() {
  const { household, change } = setup();
  await household.read('me');
  const data = await change({ action: 'addMember', name: 'Anna' });
  return { change, data, me: data.members[0].id, anna: memberId(data, 'Anna') };
}

test('people can be added, renamed and removed; the owner and duplicate names are refused', async () => {
  const { change, data, me, anna } = await withAnna();
  assert.deepEqual(data.members.map(({ name, role }) => [name, role]), [['Ich', 'owner'], ['Anna', 'member']]);
  await assert.rejects(change({ action: 'addMember', name: ' anna ' }), /already a person/);
  await assert.rejects(change({ action: 'addMember', name: '' }));
  assert.equal((await change({ action: 'renameMember', id: anna, name: 'Anna K.' })).members[1].name, 'Anna K.');
  await assert.rejects(change({ action: 'removeMember', id: me }), /owner/);
  assert.equal((await change({ action: 'removeMember', id: anna })).members.length, 1);
  await assert.rejects(change({ action: 'removeMember', id: anna }), /already been removed/);
});

test('an entry is for everyone unless it is given persons: command, @Name or the article default', async () => {
  const { change, data: start, anna, me } = await withAnna();
  let data = await change({ action: 'addItem', text: 'Brot' });
  assert.equal(entryOf(data, 'Brot').forIds, undefined, 'default: for everyone');
  data = await change({ action: 'addItem', text: '2 Rasierer @anna' });
  assert.deepEqual(entryOf(data, 'Rasierer').forIds, [anna]);
  assert.deepEqual(byName(data, 'Rasierer').forIds, [anna], 'a new article keeps who it was first bought for');
  assert.equal(entryOf(data, 'Rasierer').quantity, 2000);
  // Who it is for belongs to the article: naming someone for a known one changes it too.
  data = await change({ action: 'addItem', text: 'Zahnpasta @anna' });
  assert.deepEqual(byName(data, 'Zahnpasta').forIds, [anna], 'list and stock show the same persons');
  data = await change({ action: 'addItem', text: 'Käse', forIds: [me] });
  assert.deepEqual(entryOf(data, 'Käse').forIds, [me]);
  // An unknown @word stays in the name; everyone chosen is stored as no list.
  data = await change({ action: 'addItem', text: 'Salat @niemand' });
  assert.ok(byName(data, 'Salat @niemand'));
  data = await change({ action: 'addItem', text: 'Eier', forIds: [me, anna] });
  assert.deepEqual(entryOf(data, 'Eier').forIds, [me, anna], 'all members chosen stay assigned to each');
  await assert.rejects(change({ action: 'addItem', text: 'Tee', forIds: ['nobody'] }));
  assert.equal(start.members.length, 2);
});

test('persons of an entry change on their own; amounts stay when only the persons change', async () => {
  const { change, anna } = await withAnna();
  let data = await change({ action: 'addItem', text: '3 Äpfel' });
  const id = entryOf(data, 'Äpfel').id;
  data = await change({ action: 'updateItem', id, forIds: [anna] });
  assert.deepEqual([entryOf(data, 'Äpfel').forIds, entryOf(data, 'Äpfel').quantity], [[anna], 3000]);
  data = await change({ action: 'updateItem', id, quantity: 5, unit: 'piece' });
  assert.deepEqual([entryOf(data, 'Äpfel').forIds, entryOf(data, 'Äpfel').quantity], [[anna], 5000]);
  data = await change({ action: 'updateItem', id, forIds: [] });
  assert.equal(entryOf(data, 'Äpfel').forIds, undefined);
});

test('removing a person makes what was only for them for everyone again; a low article puts its persons on the list', async () => {
  const { change, anna, me } = await withAnna();
  let data = await change({ action: 'saveArticle', fields: { name: 'Tampons', stockMode: 'level', level: 'ok', forIds: [anna] } });
  data = await change({ action: 'setLevel', id: byName(data, 'Tampons').id, level: 'low' });
  assert.deepEqual(entryOf(data, 'Tampons').forIds, [anna]);
  data = await change({ action: 'addItem', text: 'Rasierer', forIds: [anna] });
  data = await change({ action: 'removeMember', id: anna });
  assert.equal(entryOf(data, 'Tampons').forIds, undefined);
  assert.equal(byName(data, 'Tampons').forIds, undefined);
  assert.equal(entryOf(data, 'Rasierer').forIds, undefined);
  assert.equal(data.members[0].id, me);
});

test('a new article lands in the shop section that fits its name', async () => {
  const { household, change } = setup();
  const start = await household.read('me');
  const sectionOf = (data, name) => data.categories.find(({ id }) => id === byName(data, name).categoryId)?.key;
  let data = start;
  for (const text of ['Äpfel', 'Hack', 'Vollkornbrot', 'Spülmittel', 'Quark', 'Gummibärchen']) data = await change({ action: 'addItem', text });
  assert.deepEqual(['Äpfel', 'Hack', 'Vollkornbrot', 'Spülmittel', 'Quark'].map((name) => sectionOf(data, name)), ['produce', 'meat', 'bakery', 'household', 'chilled']);
  assert.equal(sectionOf(data, 'Gummibärchen'), undefined, 'an unknown word stays without a section');
  assert.equal(guessCategoryKey('Eier'), 'chilled');
  assert.equal(guessCategoryKey('Ei'), 'chilled');
  assert.equal(guessCategoryKey('Eisen'), '', 'a short stem only matches a whole word');
});

test('@Name also finds the first word of a longer name, but only when it is unique', async () => {
  const { household, change } = setup();
  await household.read('me');
  let data = await change({ action: 'addMember', name: 'Max Mustermann' });
  data = await change({ action: 'addItem', text: 'Rasierer @max' });
  assert.deepEqual(data.shopping.find((entry) => entry.articleId === byName(data, 'Rasierer')?.id)?.forIds, [memberId(data, 'Max Mustermann')]);
  data = await change({ action: 'addMember', name: 'Max Meier' });
  data = await change({ action: 'addItem', text: 'Duschschwamm @max' });
  assert.ok(byName(data, 'Duschschwamm @max'), 'two people start with Max: nothing is guessed');
});

test('persons are the same in the stock and on the shopping list, whichever side they are changed on', async () => {
  const { change, anna, me } = await withAnna();
  let data = await change({ action: 'saveArticle', fields: { name: 'Duschschwamm', stockMode: 'level', level: 'low' } });
  const id = byName(data, 'Duschschwamm').id;
  const both = () => [byName(data, 'Duschschwamm').forIds, entryOf(data, 'Duschschwamm').forIds];
  data = await change({ action: 'saveArticle', id, fields: { forIds: [anna] } });
  assert.deepEqual(both(), [[anna], [anna]], 'set in the stock, seen on the list');
  data = await change({ action: 'updateItem', id: entryOf(data, 'Duschschwamm').id, forIds: [me] });
  assert.deepEqual(both(), [[me], [me]], 'set on the list, seen in the stock');
  data = await change({ action: 'updateItem', id: entryOf(data, 'Duschschwamm').id, forIds: [] });
  assert.deepEqual(both(), [undefined, undefined]);
});

test('for everyone and on top for one person: by choice, by @alle and by adding for someone what everyone already waits for', async () => {
  const { change, anna, me } = await withAnna();
  const both = (data, name) => [[entryOf(data, name).forIds, entryOf(data, name).forAll], [byName(data, name).forIds, byName(data, name).forAll]];
  let data = await change({ action: 'addItem', text: '2 Hafermilch' });
  data = await change({ action: 'addItem', text: 'Hafermilch @anna' });
  assert.deepEqual(both(data, 'Hafermilch'), [[[anna], true], [[anna], true]]);
  data = await change({ action: 'addItem', text: 'Saft @anna @alle' });
  assert.deepEqual(both(data, 'Saft'), [[[anna], true], [[anna], true]]);
  data = await change({ action: 'addItem', text: 'Nüsse @anna' });
  data = await change({ action: 'addItem', text: 'Nüsse @all' });
  assert.deepEqual(both(data, 'Nüsse'), [[[anna], true], [[anna], true]]);
  data = await change({ action: 'updateItem', id: entryOf(data, 'Nüsse').id, forIds: [me], forAll: false });
  assert.deepEqual(both(data, 'Nüsse'), [[[me], undefined], [[me], undefined]]);
  data = await change({ action: 'updateItem', id: entryOf(data, 'Nüsse').id, forIds: [], forAll: true });
  assert.deepEqual(both(data, 'Nüsse'), [[undefined, undefined], [undefined, undefined]], '"and everyone" alone is just everyone');
  data = await change({ action: 'removeMember', id: anna });
  assert.deepEqual(both(data, 'Saft'), [[undefined, undefined], [undefined, undefined]]);
});
