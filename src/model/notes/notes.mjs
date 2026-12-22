/**
 * Notes: a title, free text and a list of points to tick off, sorted into folders of their own; finished ones go to the archive.
 * They are personal, so they live in the planner workspace and are part of its backup.
 */
import { NOTE_COLORS, NOTE_LINK_KINDS } from '../../data/workspace-schema.mjs';
import { entryGone, invalid, notFound, PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';
import { newId } from '../shared/ids.mjs';

export { NOTE_COLORS, NOTE_LINK_KINDS };
export const NOTE_LIMITS = Object.freeze({ notes: 1000, title: 120, text: 20_000, items: 100, item: 200, folders: 50, folder: 40 });

const noteGone = () => notFound('This note no longer exists.', 'Diese Notiz gibt es nicht mehr.');
const folderGone = () => notFound('This folder no longer exists.', 'Diesen Ordner gibt es nicht mehr.');
const notesOf = (state) => state.notes ??= [];
const foldersOf = (state) => state.noteFolders ??= [];

function findNote(state, id) {
  const note = notesOf(state).find((candidate) => candidate.id === id);
  if (!note) throw noteGone();
  return note;
}

function checkRoom(notes) {
  if (notes.length >= NOTE_LIMITS.notes) {
    throw new PlannerError('You can keep up to ' + NOTE_LIMITS.notes + ' notes.', 'Du kannst bis zu ' + NOTE_LIMITS.notes + ' Notizen anlegen.');
  }
}

/** The points of a note; empty lines are dropped. */
function validItems(value = []) {
  if (!Array.isArray(value)) throw new PlannerError('The list is invalid.', 'Die Liste ist ungültig.');
  const items = value.filter((item) => String(item?.title ?? '').trim()).map((item) => ({
    id: typeof item.id === 'string' && item.id ? item.id : newId(),
    title: field.text(item.title, NOTE_LIMITS.item, ['A point of the list', 'Ein Punkt der Liste']),
    done: item.done === true
  }));
  if (items.length > NOTE_LIMITS.items) {
    throw new PlannerError('A note can have up to ' + NOTE_LIMITS.items + ' points.', 'Eine Notiz kann bis zu ' + NOTE_LIMITS.items + ' Punkte haben.');
  }
  return items;
}

/** The task, routine, goal or event a note belongs to: `{ kind, id }`, or undefined for none. A link to something that is gone is refused. */
function validLink(state, link, drop = false) {
  if (!link || !link.kind) return undefined;
  if (!Object.hasOwn(NOTE_LINK_KINDS, link.kind) || typeof link.id !== 'string') throw invalid();
  if (!(state[NOTE_LINK_KINDS[link.kind]] ?? []).some(({ id }) => id === link.id)) {
    if (drop) return undefined;
    throw entryGone();
  }
  return { kind: link.kind, id: link.id };
}

/** The fields of a note as the editor sends them. */
function noteFields(state, input = {}) {
  const title = field.text(input.title ?? '', NOTE_LIMITS.title, ['The title', 'Der Titel']);
  const text = field.text(String(input.text ?? '').replace(/\r\n?/g, '\n'), NOTE_LIMITS.text, ['The text', 'Der Text']);
  const items = validItems(input.items);
  if (!title && !text && !items.length) throw new PlannerError('The note is still empty.', 'Die Notiz ist noch leer.');
  const folderId = input.folderId || '';
  if (folderId && !foldersOf(state).some(({ id }) => id === folderId)) throw folderGone();
  const color = input.color || '';
  if (color && !NOTE_COLORS.includes(color)) throw invalid();
  // A reminder is a day, with a time of day only if wanted.
  const remindOn = field.date(input.remindOn ?? '', ['The reminder date', 'Das Erinnerungsdatum']);
  const remindAt = remindOn ? field.time(input.remindAt ?? '', ['The reminder time', 'Die Erinnerungszeit']) : '';
  const link = validLink(state, input.link, input.dropMissingLink);
  return { title, text, items, ...(folderId ? { folderId } : {}), ...(color ? { color } : {}), ...(link ? { link } : {}), ...(input.pinned ? { pinned: true } : {}), ...(input.template ? { template: true } : {}),
    ...(remindOn ? { remindOn } : {}), ...(remindAt ? { remindAt } : {}) };
}

export const noteCommands = {
  saveNote(state, command, { now }) {
    const notes = notesOf(state);
    const fields = noteFields(state, command.note);
    const changedAt = now.toISOString();
    if (command.id) {
      const index = notes.findIndex(({ id }) => id === command.id);
      if (index < 0) throw noteGone();
      const { createdAt, archived } = notes[index];
      notes[index] = { id: command.id, ...fields, ...(createdAt ? { createdAt } : {}), ...(archived ? { archived: true } : {}), changedAt };
      if (archived) delete notes[index].pinned;
    } else {
      checkRoom(notes);
      notes.push({ id: newId(), ...fields, createdAt: changedAt, changedAt });
    }
  },
  /**
   * A copy of a note with every point unticked, in the same folder; neither pinned, archived nor a template.
   * `title` is the title of the copy (the language of the app is known to the UI only). A template makes a note to use again.
   */
  duplicateNote(state, command, { now }) {
    const source = findNote(state, command.id);
    const notes = notesOf(state);
    checkRoom(notes);
    const changedAt = now.toISOString();
    const title = command.title === undefined ? source.title : field.text(command.title, NOTE_LIMITS.title, ['The title', 'Der Titel']);
    notes.push({ id: newId(), ...noteFields(state, { ...source, title, pinned: false, template: false, link: undefined,
      remindOn: '', items: source.items.map((item) => ({ title: item.title, done: false })) }), createdAt: changedAt, changedAt });
  },
  deleteNote(state, command) {
    state.notes = notesOf(state).filter((note) => note !== findNote(state, command.id));
  },
  /** Puts a deleted note back where it was (undo). */
  restoreNote(state, { note, index }) {
    const notes = notesOf(state);
    if (!note || typeof note.id !== 'string' || notes.some(({ id }) => id === note.id)) return;
    checkRoom(notes);
    const folderId = foldersOf(state).some(({ id }) => id === note.folderId) ? note.folderId : '';
    const restored = { id: note.id, ...noteFields(state, { ...note, folderId, dropMissingLink: true }), ...(typeof note.createdAt === 'string' ? { createdAt: note.createdAt } : {}),
      ...(note.archived ? { archived: true } : {}), changedAt: note.changedAt };
    notes.splice(Math.min(Math.max(0, Number.isInteger(index) ? index : notes.length), notes.length), 0, restored);
  },
  /** Pinning and ticking leave `changedAt` alone, so a note does not jump around while it is used. */
  pinNote(state, command) {
    const note = findNote(state, command.id);
    if (command.pinned) note.pinned = true;
    else delete note.pinned;
  },
  /** Archived notes leave the page but are kept; they cannot stay pinned. Like pinning, this does not change when a note was edited. */
  archiveNote(state, command) {
    const note = findNote(state, command.id);
    if (command.archived) {
      note.archived = true;
      delete note.pinned;
    } else delete note.archived;
  },
  /** Sets or (with '') clears the reminder day of a note; the note is not counted as edited. */
  remindNote(state, command) {
    const note = findNote(state, command.id);
    const remindOn = field.date(command.remindOn ?? '', ['The reminder date', 'Das Erinnerungsdatum']);
    if (remindOn) note.remindOn = remindOn;
    else {
      delete note.remindOn;
      delete note.remindAt;
    }
  },
  checkNoteItem(state, command) {
    const item = findNote(state, command.id).items.find(({ id }) => id === command.itemId);
    if (!item) throw noteGone();
    item.done = command.done === true;
  },
  saveNoteFolder(state, command) {
    const folders = foldersOf(state);
    const name = field.text(command.name, NOTE_LIMITS.folder, ['The folder name', 'Der Ordnername'], true);
    if (folders.some((folder) => folder.id !== command.id && folder.name.toLowerCase() === name.toLowerCase())) {
      throw new PlannerError('A folder with this name already exists.', 'Einen Ordner mit diesem Namen gibt es schon.');
    }
    if (command.id) {
      const folder = folders.find(({ id }) => id === command.id);
      if (!folder) throw folderGone();
      folder.name = name;
      return;
    }
    if (folders.length >= NOTE_LIMITS.folders) {
      throw new PlannerError('You can create up to ' + NOTE_LIMITS.folders + ' folders.', 'Du kannst bis zu ' + NOTE_LIMITS.folders + ' Ordner anlegen.');
    }
    folders.push({ id: newId(), name });
  },
  /** Deleting a folder keeps its notes, now without one. */
  deleteNoteFolder(state, command) {
    if (!foldersOf(state).some(({ id }) => id === command.id)) throw folderGone();
    state.noteFolders = state.noteFolders.filter(({ id }) => id !== command.id);
    for (const note of notesOf(state)) if (note.folderId === command.id) delete note.folderId;
  }
};
