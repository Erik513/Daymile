/** Notes and their folders: saving, ticking, pinning, undo and what a backup keeps. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyChange } from '../../src/model/planner/commands.mjs';
import { contentFromSnapshot, buildSnapshot } from '../../src/model/planner/snapshot.mjs';
import { NOTE_LIMITS } from '../../src/model/notes/notes.mjs';

const now = new Date('2026-12-10T12:00:00Z');
const empty = () => ({ tasks: [], routines: [], goals: [], categories: [] });
const calendar = { today: () => '2026-12-10', timeZone: 'Europe/Berlin' };
const run = (state, command) => applyChange(state, command, { today: '2026-12-10', calendar, now });

test('a note keeps title, text and its list; empty points are dropped, an empty note is refused', () => {
  const state = empty();
  assert.throws(() => run(state, { action: 'saveNote', note: { title: ' ', text: '', items: [{ title: '' }] } }), /empty/);
  run(state, { action: 'saveNote', note: { title: ' Ideas ', text: 'one\r\ntwo', items: [{ title: 'Milk' }, { title: '  ' }] } });
  const [note] = state.notes;
  assert.equal(note.title, 'Ideas');
  assert.equal(note.text, 'one\ntwo');
  assert.deepEqual(note.items.map(({ title, done }) => [title, done]), [['Milk', false]]);
  assert.throws(() => run(state, { action: 'saveNote', note: { text: 'x'.repeat(NOTE_LIMITS.text + 1) } }), /text/i);
});

test('ticking and pinning do not change when a note was last edited; deleting can be undone', () => {
  const state = empty();
  run(state, { action: 'saveNote', note: { title: 'A', items: [{ title: 'x' }] } });
  run(state, { action: 'saveNote', note: { title: 'B' } });
  const [first] = state.notes;
  const { changedAt } = first;
  applyChange(state, { action: 'checkNoteItem', id: first.id, itemId: first.items[0].id, done: true }, { today: '2026-12-11', calendar, now: new Date('2026-12-11T12:00:00Z') });
  run(state, { action: 'pinNote', id: first.id, pinned: true });
  assert.equal(first.items[0].done, true);
  assert.equal(first.pinned, true);
  assert.equal(first.changedAt, changedAt);
  const stored = structuredClone(first);
  run(state, { action: 'deleteNote', id: first.id });
  assert.deepEqual(state.notes.map((note) => note.title), ['B']);
  run(state, { action: 'restoreNote', note: stored, index: 0 });
  assert.deepEqual(state.notes.map((note) => note.title), ['A', 'B']);
});

test('archiving takes a note off the page, unpins it, keeps it through edits and can be undone', () => {
  const state = empty();
  run(state, { action: 'saveNote', note: { title: 'A', pinned: true } });
  const [note] = state.notes;
  assert.equal(note.createdAt, note.changedAt);
  const { changedAt } = note;
  run(state, { action: 'archiveNote', id: note.id, archived: true });
  assert.equal(state.notes[0].archived, true);
  assert.equal(state.notes[0].pinned, undefined);
  assert.equal(state.notes[0].changedAt, changedAt);
  applyChange(state, { action: 'saveNote', id: note.id, note: { title: 'A2', pinned: true } }, { today: '2026-12-11', calendar, now: new Date('2026-12-11T08:00:00Z') });
  assert.equal(state.notes[0].archived, true);
  assert.equal(state.notes[0].pinned, undefined);
  assert.equal(state.notes[0].createdAt, changedAt);
  assert.notEqual(state.notes[0].changedAt, changedAt);
  run(state, { action: 'archiveNote', id: note.id, archived: false });
  assert.equal(state.notes[0].archived, undefined);
  const stored = structuredClone({ ...state.notes[0], archived: true });
  run(state, { action: 'deleteNote', id: note.id });
  run(state, { action: 'restoreNote', note: stored, index: 0 });
  assert.equal(state.notes[0].archived, true);
});

test('a copy of a note has every point unticked and is neither pinned nor archived; templates are copied the same way', () => {
  const state = empty();
  run(state, { action: 'saveNote', note: { title: 'Packliste', text: 'Sommer', pinned: true, template: true, items: [{ title: 'Pass', done: true }, { title: 'Hut' }] } });
  const [source] = state.notes;
  run(state, { action: 'duplicateNote', id: source.id, title: 'Packliste' });
  const copy = state.notes[1];
  assert.notEqual(copy.id, source.id);
  assert.deepEqual(copy.items.map(({ title, done }) => [title, done]), [['Pass', false], ['Hut', false]]);
  assert.notEqual(copy.items[0].id, source.items[0].id);
  assert.equal(copy.pinned, undefined);
  assert.equal(copy.template, undefined);
  assert.equal(copy.text, 'Sommer');
  assert.equal(source.template, true);
  assert.throws(() => run(state, { action: 'duplicateNote', id: 'missing' }), /no longer exists|gibt es nicht/);
});

test('a note can have a colour and a reminder day; only known colours and real dates are accepted', () => {
  const state = empty();
  run(state, { action: 'saveNote', note: { title: 'A', color: 'teal', remindOn: '2026-12-14', remindAt: '09:30' } });
  const [note] = state.notes;
  assert.deepEqual([note.color, note.remindOn, note.remindAt], ['teal', '2026-12-14', '09:30']);
  const { changedAt } = note;
  run(state, { action: 'remindNote', id: note.id, remindOn: '2026-12-15' });
  assert.equal(note.remindOn, '2026-12-15');
  assert.equal(note.changedAt, changedAt);
  run(state, { action: 'remindNote', id: note.id, remindOn: '' });
  assert.deepEqual([note.remindOn, note.remindAt], [undefined, undefined]);
  assert.throws(() => run(state, { action: 'saveNote', note: { title: 'B', color: 'pink' } }));
  assert.throws(() => run(state, { action: 'saveNote', note: { title: 'B', remindOn: '2026-02-30' } }), /ungültig|invalid/);
  run(state, { action: 'saveNote', note: { title: 'C', remindAt: '10:00' } });
  assert.equal(state.notes[1].remindAt, undefined);
});

test('a note can be linked to a task, routine, goal or event; a link to something gone is refused or dropped', () => {
  const state = { ...empty(), events: [], tasks: [{ id: 'task-1', title: 'Steuer' }] };
  run(state, { action: 'saveNote', note: { title: 'Belege', link: { kind: 'task', id: 'task-1' } } });
  assert.deepEqual(state.notes[0].link, { kind: 'task', id: 'task-1' });
  assert.throws(() => run(state, { action: 'saveNote', note: { title: 'X', link: { kind: 'task', id: 'weg' } } }), /removed|entfernt/);
  assert.throws(() => run(state, { action: 'saveNote', note: { title: 'X', link: { kind: 'note', id: 'task-1' } } }));
  run(state, { action: 'saveNote', id: state.notes[0].id, note: { title: 'Belege', link: { kind: '', id: '' } } });
  assert.equal(state.notes[0].link, undefined);
  run(state, { action: 'saveNote', note: { title: 'Zweite', link: { kind: 'task', id: 'task-1' } } });
  const stored = structuredClone(state.notes[1]);
  run(state, { action: 'deleteNote', id: stored.id });
  state.tasks = [];
  run(state, { action: 'restoreNote', note: stored, index: 1 });
  assert.equal(state.notes[1].link, undefined);
  run(state, { action: 'saveNote', note: { title: 'Dritte' } });
});

test('folders have unique names and keep their notes when they are deleted; a backup carries both', () => {
  const state = empty();
  run(state, { action: 'saveNoteFolder', name: 'Home' });
  assert.throws(() => run(state, { action: 'saveNoteFolder', name: 'home' }), /already exists/);
  const [folder] = state.noteFolders;
  run(state, { action: 'saveNote', note: { title: 'Plan', folderId: folder.id } });
  assert.throws(() => run(state, { action: 'saveNote', note: { title: 'x', folderId: 'gone' } }), /folder/i);
  const content = contentFromSnapshot(buildSnapshot({ revision: 0, content: state }, now));
  assert.equal(content.notes[0].folderId, folder.id);
  assert.equal(content.noteFolders[0].name, 'Home');
  run(state, { action: 'deleteNoteFolder', id: folder.id });
  assert.equal(state.noteFolders.length, 0);
  assert.equal(state.notes[0].folderId, undefined);
});
