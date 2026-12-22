import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { markChanges, mergeDocuments, unitsOf } from '../../src/data/changes.mjs';
import { memoryStorage } from '../helpers/memory-storage.mjs';

const base = () => ({
  dayStart: '04:00',
  tasks: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }],
  notes: [{ id: 'n', title: 'Note', items: [{ id: 'x', title: 'X', done: false }, { id: 'y', title: 'Y', done: false }] }],
  fitness: { weights: { '2026-01-01': 80 }, plans: [] }
});

/** A copy of `document` after `edit` at `at`. */
function after(document, at, edit) {
  const content = structuredClone(document.content);
  edit(content);
  return { content, marks: markChanges(document.content, content, document.marks, at) };
}

test('only what was added, changed or removed is marked', () => {
  const { marks } = after({ content: base() }, '2026-02-01', (content) => {
    content.tasks[0].title = 'A2';
    content.tasks.splice(1, 1);
    content.notes[0].items[1].done = true;
  });
  assert.deepEqual(marks, {
    '["tasks","#a"]': { at: '2026-02-01' },
    '["tasks","#b"]': { at: '2026-02-01', gone: true },
    '["tasks","@order"]': { at: '2026-02-01' },
    '["notes","#n","items","#y"]': { at: '2026-02-01' }
  });
});

test('the same content in another key order is no change', () => {
  assert.deepEqual(markChanges(base(), { ...base(), tasks: [{ title: 'A', id: 'a' }, { id: 'b', title: 'B' }] }), {});
});

test('merging keeps the changes of both devices, and a removed entry stays removed', () => {
  const start = { content: base(), marks: {} };
  const phone = after(start, '2026-02-01', (content) => {
    content.tasks.splice(1, 1);
    content.notes[0].items[0].done = true;
    content.fitness.weights['2026-01-02'] = 81;
  });
  const computer = after(start, '2026-02-02', (content) => {
    content.tasks[0].title = 'A2';
    content.tasks.push({ id: 'c', title: 'C' });
    content.notes[0].items[1].done = true;
    delete content.fitness.weights['2026-01-01'];
  });
  for (const merged of [mergeDocuments(phone, computer), mergeDocuments(computer, phone)]) {
    assert.deepEqual(merged.content.tasks.map((task) => task.title), ['A2', 'C']);
    assert.deepEqual(merged.content.notes[0].items.map((item) => item.done), [true, true]);
    assert.deepEqual(merged.content.fitness.weights, { '2026-01-02': 81 });
  }
});

test('the later change of the same entry wins; data without marks counts as oldest', () => {
  const old = { content: base() };
  const changed = after(old, '2026-02-01', (content) => { content.dayStart = '05:00'; content.tasks[1].title = 'B2'; });
  assert.deepEqual(mergeDocuments(old, changed).content, changed.content);
  const later = after(old, '2026-03-01', (content) => { content.tasks[1].title = 'B3'; });
  assert.equal(mergeDocuments(later, changed).content.tasks[1].title, 'B3');
  assert.equal(mergeDocuments(later, changed).content.dayStart, '05:00');
});

test('merging a document with itself changes nothing', () => {
  assert.deepEqual(mergeDocuments({ content: base() }, { content: base() }).content, base());
  assert.ok(unitsOf(base()).size > 5);
});

test('the browser storage writes the marks, also when a backup replaces everything', async () => {
  const storage = memoryStorage();
  let day = '2026-02-01';
  const repository = browserRepository(storage, { key: 'k', isContent: () => true, now: () => new Date(day) });
  await repository.create('me', base());
  assert.equal((await repository.find('me')).marks, undefined);
  const content = base();
  content.tasks[0].title = 'A2';
  await repository.update('me', 0, content);
  day = '2026-02-02';
  await repository.replace(base());
  const stored = await repository.find('me');
  assert.equal(stored.marks['["tasks","#a"]'].at, '2026-02-02T00:00:00.000Z');
});
