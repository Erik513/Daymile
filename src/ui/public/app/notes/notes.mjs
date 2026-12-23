/**
 * The notes area: the page with its note cards, the editor of a note and the folders.
 * A note has a title, free text and points to tick off; pinned notes stand first.
 */
import { plainText, shareNote } from './share.mjs';
import { flag, formatDate, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { change, store } from '../core/store.mjs';
import { emptyState, listToolbar, searchField, selectField, toggle } from '../ui/blocks.mjs';
import { confirmAction, notify, notifyUndo, showError } from '../ui/dialogs.mjs';
import { addDays } from '../../../../model/shared/calendar.mjs';
import { NOTE_COLORS, NOTE_LIMITS, NOTE_LINK_KINDS } from '../../../../model/notes/notes.mjs';
import { markupFromEditor, noteTextHtml, plainLine, withoutSign } from './note-text.mjs';
import { syncDateInput } from '../ui/date-dialog.mjs';

/** UI-only state: the folder shown ('' all, 'none' without one), which notes ('all', 'lists', 'open', 'reminders', 'templates' or 'archive'), their order and what is searched for. */
export const noteView = { folder: remembered('noteFolder', ''), show: remembered('noteShow', 'all'), sort: remembered('noteSort', 'changed'), search: '' };
const SHOW = ['all', 'lists', 'open', 'reminders', 'templates', 'archive'];
const SORT = ['changed', 'created', 'title'];
/** The notes unfolded on the page. */
const unfolded = new Set(remembered('noteOpen', []));

const editor = document.querySelector('#note-editor');
const form = editor.querySelector('form');
const textBox = editor.querySelector('#note-editor-text');
const itemList = editor.querySelector('#note-editor-items');
const errorText = editor.querySelector('#note-editor-error');
const deleteButton = editor.querySelector('#note-delete');
const copyButton = editor.querySelector('#note-copy');
const folderDialog = document.querySelector('#note-folders');
const folderBody = folderDialog.querySelector('.dialog-body');

const folderName = (data, id) => data.noteFolders.find((folder) => folder.id === id)?.name ?? '';
const noteName = (note) => note.title || plainLine(note.text.split('\n')[0]) || note.items[0]?.title || '';
/** For messages: an untitled note is named by its first line, which can be a whole paragraph. */
const shortName = (note) => noteName(note).length > 40 ? noteName(note).slice(0, 39).trimEnd() + '…' : noteName(note);

const sorters = {
  changed: (a, b) => b.changedAt.localeCompare(a.changedAt),
  created: (a, b) => (b.createdAt ?? b.changedAt).localeCompare(a.createdAt ?? a.changedAt),
  title: (a, b) => noteName(a).localeCompare(noteName(b), undefined, { sensitivity: 'base', numeric: true })
};

/** The notes the page shows: of the chosen folder and kind, matching the search, in the chosen order. */
function shownNotes(data) {
  const words = noteView.search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const { show } = noteView;
  return data.notes.filter((note) => {
    if (Boolean(note.archived) !== (show === 'archive')) return false;
    if (!note.archived && Boolean(note.template) !== (show === 'templates')) return false;
    if (show === 'lists' && !note.items.length) return false;
    if (show === 'open' && !note.items.some((item) => !item.done)) return false;
    if (show === 'reminders' && !note.remindOn) return false;
    if (noteView.folder && (note.folderId ?? 'none') !== noteView.folder) return false;
    const haystack = [note.title, note.text, ...note.items.map((item) => item.title), folderName(data, note.folderId)].join(' ').toLocaleLowerCase();
    return words.every((word) => haystack.includes(word));
  }).sort(sorters[noteView.sort] ?? sorters.changed);
}

const check = (note, item) => html`<li><button type="button" class="check small${raw(item.done ? ' is-done' : '')}" data-action="note-check" data-id="${note.id}" data-item="${item.id}" aria-pressed="${item.done}">
    <span class="check-box">${raw(item.done ? icon('check') : '')}</span><span class="note-item-title">${item.title}</span></button></li>`;

/** Folded, every card has the same size; "Show more" unfolds the whole note (the button shows only where something is hidden). */
function noteCard(data, note) {
  const name = noteName(note);
  // Without a title the first line is the heading; do not show it twice, unless the heading cannot hold all of it.
  const [firstLine = '', ...restLines] = note.text.split('\n');
  const text = note.title || firstLine.length > 40 ? note.text : restLines.join('\n');
  const open = unfolded.has(note.id);
  // Folded, only the open points show; the ticked ones are counted ("Show more" has them all).
  const all = [...note.items].sort((a, b) => a.done - b.done);
  const left = all.filter((item) => !item.done);
  const folded = !open && left.length > 0 && left.length < all.length;
  const items = folded ? left : all;
  const folder = folderName(data, note.folderId);
  const changed = formatDate(note.changedAt.slice(0, 10));
  const target = linkedEntry(data, note.link);
  const link = target ? html`<button type="button" class="note-link" data-action="edit" data-kind="${note.link.kind}" data-id="${target.id}" title="${t('Open ', 'Öffnen: ') + target.title}">${raw(icon(note.link.kind))}${target.title}</button>` : '';
  const reminder = note.remindOn ? html`<span class="note-remind${raw(note.remindOn <= data.today ? ' is-due' : '')}" title="${t('Reminder', 'Erinnerung')}">${raw(icon('clock'))}${formatDate(note.remindOn) + (note.remindAt ? ' ' + note.remindAt : '')}</span>` : '';
  return html`<article class="card note-card${raw(open ? ' is-open' : '')}"${raw(note.color ? html` data-color="${note.color}"` : '')}>
    <header class="note-head">
      <h3><button type="button" class="note-open" data-action="note-open" data-id="${note.id}">${name}</button></h3>
      ${raw(note.archived ? '' : html`<button type="button" class="icon-button note-pin" data-action="note-pin" data-id="${note.id}" aria-pressed="${Boolean(note.pinned)}" aria-label="${(note.pinned ? t('Unpin: ', 'Lösen: ') : t('Pin: ', 'Anheften: ')) + name}" title="${note.pinned ? t('Unpin', 'Lösen') : t('Pin', 'Anheften')}">${raw(icon('pushpin'))}</button>`)}
      <button type="button" class="icon-button note-archive" data-action="note-archive" data-id="${note.id}" aria-pressed="${Boolean(note.archived)}" aria-label="${(note.archived ? t('Restore: ', 'Zurückholen: ') : t('Archive: ', 'Archivieren: ')) + name}" title="${note.archived ? t('Restore', 'Zurückholen') : t('Archive', 'Archivieren')}">${raw(icon('archive'))}</button>
    </header>
    <div class="note-body">
      ${raw(text.trim() ? '<div class="note-text">' + noteTextHtml(text.trim()) + '</div>' : '')}
      ${raw(items.length ? '<ul class="note-items">' + items.map((item) => check(note, item)).join('') + (folded ? html`<li class="note-done-count">${raw(icon('check'))}${t(all.length - left.length + ' done', all.length - left.length + ' erledigt')}</li>` : '') + '</ul>' : '')}
    </div>
    ${raw(reminder || link ? '<div class="note-extras">' + reminder + link + '</div>' : '')}
    <footer class="note-meta">
      <span class="note-about"><span class="note-folder">${folder}</span><span>${(folder ? '· ' : '') + changed}</span></span>
      <button type="button" class="button ghost small note-more" data-action="note-expand" data-id="${note.id}" aria-expanded="${open}">${open ? t('Show less', 'Weniger anzeigen') : t('Show more', 'Mehr anzeigen')}</button>
      ${raw(note.template && !note.archived ? html`<button type="button" class="button secondary small" data-action="note-use" data-id="${note.id}">${t('Use', 'Verwenden')}</button>` : '')}
    </footer>
  </article>`;
}

const grid = (data, notes) => '<div class="note-grid">' + notes.map((note) => noteCard(data, note)).join('') + '</div>';
const section = (title, content) => html`<section class="section"><header class="section-head"><h2>${title}</h2></header>${raw(content)}</section>`;

export function notesPage(data) {
  if (noteView.folder && noteView.folder !== 'none' && !folderName(data, noteView.folder)) noteView.folder = '';
  const folders = data.noteFolders;
  // The folders stand as chips below the toolbar.
  const chip = (value, label) => html`<button type="button" class="filter-chip" data-action="note-folder" data-folder="${value}" aria-pressed="${String(value === noteView.folder)}">${label}</button>`;
  const chips = folders.length ? '<div class="folder-chips" role="group" aria-label="' + t('Folder', 'Ordner') + '">' + chip('', t('All', 'Alle')) +
    folders.map(({ id, name }) => chip(id, name)).join('') + chip('none', t('Without folder', 'Ohne Ordner')) + '</div>' : '';
  const choice = (id, label, list, labels, active) => selectField({ label, active, control: html`<select id="${id}">${raw(list.map((value) =>
    html`<option value="${value}"${flag('selected', value === noteView[id.slice(5)])}>${labels[value]}</option>`).join(''))}</select>` });
  const shows = choice('note-show', t('Which notes', 'Welche Notizen'), SHOW, { all: t('All notes', 'Alle Notizen'), lists: t('Only lists', 'Nur Listen'),
    open: t('With open points', 'Mit offenen Punkten'), reminders: t('With reminder', 'Mit Erinnerung'), templates: t('Templates', 'Vorlagen'), archive: t('Archive', 'Archiv') }, noteView.show !== 'all');
  const sorts = choice('note-sort', t('Order', 'Reihenfolge'), SORT, { changed: t('Last changed', 'Zuletzt geändert'), created: t('Newest first', 'Neueste zuerst'),
    title: t('Title A–Z', 'Titel A–Z') }, noteView.sort !== 'changed');
  const folderButton = html`<button type="button" class="button secondary note-folders-button" data-action="note-folders">${raw(icon('folder'))}<span>${t('Manage folders', 'Ordner verwalten')}</span></button>`;
  const toolbar = listToolbar({
    key: 'notes',
    search: data.notes.length ? searchField({ id: 'note-search', label: t('Search notes', 'Notizen durchsuchen'), value: noteView.search }) : '',
    filters: (data.notes.length ? shows + sorts : '') + folderButton,
    count: Number(noteView.show !== 'all'),
    add: html`<button type="button" class="button primary" data-action="note-new">${raw(icon('plus'))}<span>${t('New', 'Neu')}</span></button>`
  });
  const notes = shownNotes(data);
  const head = toolbar + chips;
  if (!notes.length) {
    const message = noteView.show === 'archive' && !noteView.search && !noteView.folder ? t('The archive is empty.', 'Das Archiv ist leer.') :
      data.notes.length ? t('No notes match.', 'Keine passenden Notizen.') : t('No notes yet.', 'Noch keine Notizen.');
    return head + '<div class="card">' + emptyState('note', message) + '</div>';
  }
  if (noteView.show === 'archive') return head + grid(data, notes);
  const pinned = notes.filter((note) => note.pinned);
  const others = notes.filter((note) => !note.pinned);
  if (!pinned.length) return head + grid(data, others);
  return head + section(t('Pinned', 'Angeheftet'), grid(data, pinned)) + (others.length ? section(t('Others', 'Weitere'), grid(data, others)) : '');
}

const KIND_NAMES = { task: ['Tasks', 'Aufgaben'], routine: ['Routines', 'Routinen'], goal: ['Goals', 'Ziele'], event: ['Events', 'Termine'] };
/** The entry a note is linked to, if it still exists. */
const linkedEntry = (data, link) => link && Object.hasOwn(NOTE_LINK_KINDS, link.kind) ? data[NOTE_LINK_KINDS[link.kind]]?.find(({ id }) => id === link.id) : undefined;

/** Small buttons on a task, routine, goal or event that open the notes linked to it. */
export const noteBadges = (data, kind, id) => data.notes.filter((note) => note.link?.kind === kind && note.link.id === id && !note.archived)
  .map((note) => html`<button type="button" class="badge note-badge" data-action="note-open" data-id="${note.id}" title="${t('Open note', 'Notiz öffnen')}">${raw(icon('note'))}${noteName(note)}</button>`).join('');

/** The options of the link field: none, then every entry by kind (the entry the note links to stays even when it is done). */
function linkOptions(data, current) {
  const compare = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare;
  const option = (kind, id, title) => html`<option value="${kind + ':' + id}"${flag('selected', current?.kind === kind && current.id === id)}>${title}</option>`;
  const groups = Object.entries(NOTE_LINK_KINDS).map(([kind, key]) => {
    const entries = (data[key] ?? []).filter((entry) => entry.status !== 'done' || (current?.kind === kind && current.id === entry.id)).sort((a, b) => compare(a.title, b.title));
    return entries.length ? html`<optgroup label="${t(...KIND_NAMES[kind])}">${raw(entries.map((entry) => option(kind, entry.id, entry.title)).join(''))}</optgroup>` : '';
  });
  return html`<option value="">${t('Nothing', 'Nichts')}</option>` + groups.join('');
}

/** The notes whose reminder day has come (today or earlier), oldest first; archived notes and templates do not remind. */
export const dueNotes = (data) => data.notes.filter((note) => note.remindOn && note.remindOn <= data.today && !note.archived && !note.template)
  .sort((a, b) => a.remindOn.localeCompare(b.remindOn) || a.title.localeCompare(b.title));

/** The reminders on Today: each due note with buttons to open it, to remind again tomorrow or to finish the reminder. */
export function noteReminders(data) {
  const due = dueNotes(data);
  if (!due.length) return '';
  // One line each: the name opens the note, then "Tomorrow" and "Done".
  const rows = due.map((note) => html`<li class="note-reminder">
      <button type="button" class="note-reminder-text" data-action="note-open" data-id="${note.id}">${raw(icon('note'))}<strong>${noteName(note)}</strong><span class="hint">${(note.remindOn < data.today ? t('Since ', 'Seit ') + formatDate(note.remindOn) : t('Today', 'Heute')) + (note.remindAt ? ' · ' + note.remindAt : '')}</span></button>
      <button type="button" class="button secondary small" data-action="note-remind-tomorrow" data-id="${note.id}">${t('Tomorrow', 'Morgen')}</button>
      <button type="button" class="icon-button note-reminder-done" data-action="note-remind-done" data-id="${note.id}" aria-label="${t('Done', 'Erledigt') + ': ' + noteName(note)}" title="${t('Done', 'Erledigt')}">${raw(icon('check'))}</button>
    </li>`).join('');
  return html`<section class="card note-reminders" aria-label="${t('Note reminders', 'Notiz-Erinnerungen')}"><ul>${raw(rows)}</ul></section>`;
}

/** Marks the cards that hide something, so only they offer to show more. */
export function fitNotes(root = document) {
  for (const card of root.querySelectorAll('.note-card')) {
    const body = card.querySelector('.note-body');
    card.classList.toggle('is-clipped', !card.classList.contains('is-open') && body.scrollHeight > body.clientHeight + 1);
  }
}
window.addEventListener('resize', () => fitNotes());

/** Unfolds a card, or folds it again. */
export function unfoldNote(id) {
  if (!unfolded.delete(id)) unfolded.add(id);
  // Only notes that still exist are remembered.
  remember('noteOpen', [...unfolded].filter((each) => store.data.notes.some((note) => note.id === each)));
}

/* ----- The editor ----- */

/** The note being edited (undefined: a new one) and what the editor showed when it opened. */
let editing;
let opened;

const itemRow = (item = { id: '', title: '', done: false }) => html`<li class="note-editor-item" data-item="${item.id}">
    <input type="checkbox" aria-label="${t('Done', 'Erledigt')}"${flag('checked', item.done)}>
    <input type="text" maxlength="${NOTE_LIMITS.item}" autocomplete="off" aria-label="${t('Point', 'Punkt')}" value="${item.title}">
    <button type="button" class="icon-button" data-note-remove-item aria-label="${t('Remove point', 'Punkt entfernen')}">${raw(icon('close'))}</button></li>`;

const COLOR_NAMES = { red: ['Red', 'Rot'], orange: ['Orange', 'Orange'], amber: ['Yellow', 'Gelb'], green: ['Green', 'Grün'], teal: ['Teal', 'Türkis'], blue: ['Blue', 'Blau'], violet: ['Violet', 'Violett'] };
/** The colours to choose from: none and the seven of the notes. */
const colorChoices = (current) => ['', ...NOTE_COLORS].map((color) => {
  const name = color ? t(...COLOR_NAMES[color]) : t('No colour', 'Keine Farbe');
  return html`<label class="color-choice" title="${name}"><input type="radio" name="color" value="${color}"${flag('checked', color === current)}><span class="swatch" data-color="${color}"></span><span class="sr-only">${name}</span></label>`;
}).join('');

const readNote = () => ({
  link: (([kind, ...id]) => kind ? { kind, id: id.join(':') } : undefined)(form.elements.link.value.split(':')),
  color: form.elements.color.value,
  remindOn: form.elements.remindOn.value,
  remindAt: form.elements.remindAt.value,
  title: form.elements.title.value,
  text: markupFromEditor(textBox),
  items: [...itemList.children].map((row) => ({ id: row.dataset.item, title: row.querySelector('input[type="text"]').value, done: row.querySelector('input[type="checkbox"]').checked })),
  folderId: form.elements.folderId.value,
  pinned: form.elements.pinned.checked,
  template: form.elements.template.checked
});
const isDirty = () => opened !== undefined && JSON.stringify(readNote()) !== opened;

export function openNote(id) {
  const data = store.data;
  if (!data) return;
  editing = id ? data.notes.find((note) => note.id === id) : undefined;
  const note = editing ?? { title: '', text: '', items: [], folderId: noteView.folder === 'none' ? '' : noteView.folder, template: noteView.show === 'templates' };
  renderTools();
  editor.querySelector('#note-editor-title').textContent = editing ? t('Edit note', 'Notiz bearbeiten') : t('New note', 'Neue Notiz');
  const option = (value, label) => html`<option value="${value}"${flag('selected', value === (note.folderId ?? ''))}>${label}</option>`;
  form.elements.link.innerHTML = linkOptions(data, note.link);
  form.elements.folderId.innerHTML = option('', t('Without folder', 'Ohne Ordner')) + data.noteFolders.map(({ id: folder, name }) => option(folder, name)).join('');
  editor.querySelector('#note-editor-color').innerHTML = colorChoices(note.color ?? '');
  form.elements.remindOn.value = note.remindOn ?? '';
  const remindButton = form.elements.remindOn.parentElement.querySelector('button');
  Object.assign(remindButton.dataset, { label: t('Remind me on', 'Erinnerung am'), empty: t('No reminder', 'Keine Erinnerung') });
  remindButton.innerHTML = icon('calendar') + '<span></span>';
  syncDateInput(form.elements.remindOn);
  form.elements.remindAt.value = note.remindAt ?? '';
  form.elements.title.value = note.title;
  textBox.innerHTML = noteTextHtml(note.text, true) || '<div><br></div>';
  itemList.innerHTML = note.items.map(itemRow).join('');
  syncClearButton();
  editor.querySelector('#note-editor-pinned').innerHTML = toggle({ attributes: 'name="pinned"', checked: Boolean(note.pinned), text: t('Pin to the top', 'Oben anheften') });
  editor.querySelector('#note-editor-template').innerHTML = toggle({ attributes: 'name="template"', checked: Boolean(note.template), text: t('Keep as a template', 'Als Vorlage behalten') });
  deleteButton.hidden = !editing;
  const shareButton = editor.querySelector('#note-share');
  shareButton.innerHTML = icon('share');
  shareButton.title = t('Share', 'Teilen');
  copyButton.hidden = !editing;
  errorText.hidden = true;
  // Folder, link, colour and reminder stay folded unless one of them is set.
  editor.querySelector('#note-more').open = Boolean(note.folderId || note.link || note.color || note.remindOn);
  opened = JSON.stringify(readNote());
  editor.showModal();
  if (!editing) form.elements.title.focus();
  else document.activeElement?.blur?.();
}

function close() {
  opened = undefined;
  editor.close();
}

/** Asked by every way of closing the window (setupDialogs): what was typed is not lost by accident. */
editor.mayClose = () => {
  if (!isDirty()) return true;
  confirmAction({
    apply: () => { close(); return true; },
    title: t('Discard changes?', 'Änderungen verwerfen?'),
    text: t('The note has changes that are not saved yet.', 'Die Notiz hat Änderungen, die noch nicht gespeichert sind.'),
    confirmLabel: t('Discard', 'Verwerfen')
  });
  return false;
};

/* ----- The text box: what is typed shows as it will look ----- */

const COMMANDS = { bold: 'bold', italic: 'italic', underline: 'underline', bullets: 'insertUnorderedList', numbers: 'insertOrderedList', indent: 'indent', outdent: 'outdent' };
/** The element the cursor is in, when it is inside the text box. */
function cursorElement() {
  const node = document.getSelection()?.anchorNode;
  const element = node?.nodeType === 3 ? node.parentElement : node;
  return element && textBox.contains(element) ? element : null;
}
const inListPoint = () => Boolean(cursorElement()?.closest('li'));

/** Bold, italic, underline, lists and moving a list point in or out, applied to what is marked (or where the cursor is). */
function formatText(kind) {
  textBox.focus();
  if ((kind === 'indent' || kind === 'outdent') && !inListPoint()) return;
  else document.execCommand(COMMANDS[kind]);
  syncFormatButtons();
}

/** The buttons for bold, italic, underline and lists look pressed where the cursor already has them. */
function syncFormatButtons() {
  // Only while the cursor is in the text box; anywhere else no button looks pressed.
  const inside = document.activeElement === textBox ? cursorElement() : null;
  const states = { bold: inside && document.queryCommandState('bold'), italic: inside && document.queryCommandState('italic'), underline: inside && document.queryCommandState('underline'),
    bullets: Boolean(inside?.closest('ul')), numbers: Boolean(inside?.closest('ol')) };
  for (const button of editor.querySelectorAll('.note-tools [aria-pressed]')) button.setAttribute('aria-pressed', String(Boolean(states[button.dataset.noteFormat])));
}
document.addEventListener('selectionchange', () => { if (editor.open) syncFormatButtons(); });
textBox.addEventListener('focus', syncFormatButtons);
textBox.addEventListener('blur', syncFormatButtons);
textBox.addEventListener('input', syncFormatButtons);

/** The tools in the order of a word processor: bold, italic, underline, lists, moving a point. `|` is a small gap. */
const TOOLS = [['bold', ['Bold', 'Fett'], 'B'], ['italic', ['Italic', 'Kursiv'], 'I'], ['underline', ['Underline', 'Unterstrichen'], 'U'], '|',
  ['bullets', ['Bullet list', 'Aufzählung'], 'icon'], ['numbers', ['Numbered list', 'Nummerierung'], 'icon'], '|',
  ['outdent', ['Move out', 'Ausrücken'], 'icon'], ['indent', ['Move in', 'Einrücken'], 'icon']];
const renderTools = () => {
  editor.querySelector('.note-tools').innerHTML = TOOLS.map((tool) => {
    if (tool === '|') return '<span class="note-tools-gap" aria-hidden="true"></span>';
    const [kind, names, face] = tool;
    const name = t(...names);
    const pressable = ['outdent', 'indent'].includes(kind) ? '' : ' aria-pressed="false"';
    return html`<button type="button" class="note-tool" data-note-format="${kind}"${raw(pressable)} aria-label="${name}" title="${name}">${raw(face === 'icon' ? icon(kind) : '<span class="note-tool-' + kind + '">' + face + '</span>')}</button>`;
  }).join('');
};
// A tap on a button must not take the cursor out of the text.
editor.querySelector('.note-tools').addEventListener('mousedown', (event) => event.preventDefault());
// Pasted text arrives as plain words; the formatting of other places stays out.
textBox.addEventListener('paste', (event) => {
  event.preventDefault();
  document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
});

// Several lines pasted into a point of the list become one point each, without their list signs.
itemList.addEventListener('paste', (event) => {
  const field = event.target.closest('input[type="text"]');
  const lines = (event.clipboardData?.getData('text/plain') ?? '').split(/\r?\n/).map((line) => withoutSign(line).trim()).filter(Boolean);
  if (!field || lines.length < 2) return;
  event.preventDefault();
  field.setRangeText(lines.shift(), field.selectionStart, field.selectionEnd, 'end');
  let row = field.closest('li');
  for (const line of lines.slice(0, NOTE_LIMITS.items - itemList.children.length)) {
    addItem(row);
    row = row.nextElementSibling;
    row.querySelector('input[type="text"]').value = line.slice(0, NOTE_LIMITS.item);
  }
});

const clearButton = editor.querySelector('[data-note-clear-done]');
/** "Remove ticked" shows only while a point is ticked. */
const syncClearButton = () => { clearButton.hidden = !itemList.querySelector('input[type="checkbox"]:checked'); };
itemList.addEventListener('change', syncClearButton);

function addItem(after) {
  if (itemList.children.length >= NOTE_LIMITS.items) return;
  if (after) after.insertAdjacentHTML('afterend', itemRow());
  else itemList.insertAdjacentHTML('beforeend', itemRow());
  (after ? after.nextElementSibling : itemList.lastElementChild).querySelector('input[type="text"]').focus();
}

form.addEventListener('keydown', (event) => {
  // Tab in a list moves the point in or out; elsewhere it moves on as usual.
  if (event.key === 'Tab' && event.target === textBox && !event.ctrlKey && !event.altKey && !event.metaKey && inListPoint()) {
    event.preventDefault();
    document.execCommand(event.shiftKey ? 'outdent' : 'indent');
    syncFormatButtons();
    return;
  }
  if (event.key !== 'Enter' || event.isComposing) return;
  // Enter goes on to the next place instead of saving: title → text, point → next point.
  if (event.target === form.elements.title) {
    event.preventDefault();
    textBox.focus();
  } else if (event.target.matches('.note-editor-item input[type="text"]')) {
    event.preventDefault();
    addItem(event.target.closest('li'));
  }
});

form.addEventListener('click', (event) => {
  const tool = event.target.closest('[data-note-format]');
  if (tool) {
    formatText(tool.dataset.noteFormat);
    return;
  }
  if (event.target.closest('[data-note-clear-done]')) {
    for (const row of [...itemList.children]) if (row.querySelector('input[type="checkbox"]').checked) row.remove();
    syncClearButton();
  } else if (event.target.closest('[data-note-add-item]')) addItem();
  else if (event.target.closest('[data-note-remove-item]')) {
    event.target.closest('li').remove();
    syncClearButton();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  errorText.hidden = true;
  try {
    if (await change({ action: 'saveNote', ...(editing ? { id: editing.id } : {}), note: readNote() })) {
      close();
      notify(t('Note saved', 'Notiz gespeichert'));
    }
  } catch (error) {
    showError(errorText, error);
  } finally {
    submit.disabled = false;
  }
});

/** Duplicates the note; the copy opens in the editor right away. A template keeps its title, a note becomes "… (copy)". */
async function copyNote(source, asTemplate) {
  const title = asTemplate ? source.title : (noteName(source) + ' ' + t('(copy)', '(Kopie)')).slice(0, NOTE_LIMITS.title);
  if (!await change({ action: 'duplicateNote', id: source.id, ...(source.title || !asTemplate ? { title } : {}) }, true)) return;
  openNote(store.data.notes.at(-1)?.id);
}

// What is in the window is shared, also before it is saved.
editor.querySelector('#note-share').addEventListener('click', () => {
  const { title, items } = readNote();
  shareNote({ title, text: plainText(textBox), items });
});

copyButton.addEventListener('click', () => {
  if (!editing) return;
  const source = editing;
  const copy = () => { close(); copyNote(source, false); };
  if (isDirty()) confirmAction({ apply: () => { copy(); return true; }, title: t('Copy without your changes?', 'Ohne deine Änderungen kopieren?'),
    text: t('The copy is made from the saved note.', 'Die Kopie entsteht aus der gespeicherten Notiz.'), confirmLabel: t('Copy', 'Kopieren') });
  else copy();
});

deleteButton.addEventListener('click', async () => {
  if (!editing) return;
  const index = store.data.notes.findIndex((note) => note.id === editing.id);
  const backup = structuredClone(store.data.notes[index]);
  try {
    if (!await change({ action: 'deleteNote', id: backup.id })) return;
    close();
    notifyUndo(t('“' + shortName(backup) + '” deleted', '„' + shortName(backup) + '“ gelöscht'),
      () => change({ action: 'restoreNote', note: backup, index }, true));
  } catch (error) {
    showError(errorText, error);
  }
});

/* ----- Folders ----- */

/** The folder whose name is being changed. */
let renaming;

function renderFolders() {
  const data = store.data;
  const current = data.noteFolders.find(({ id }) => id === renaming);
  const rows = data.noteFolders.map((folder) => html`<li>
      <span class="category-name">${folder.name}</span>
      <span class="count">${data.notes.filter((note) => note.folderId === folder.id).length}</span>
      <button type="button" class="icon-button" data-folder-edit="${folder.id}" aria-label="${t('Rename: ', 'Umbenennen: ') + folder.name}">${raw(icon('edit'))}</button>
      <button type="button" class="icon-button danger" data-folder-delete="${folder.id}" aria-label="${t('Delete ', 'Löschen: ') + folder.name}">${raw(icon('remove'))}</button>
    </li>`).join('');
  folderBody.innerHTML = html`<form autocomplete="off" class="panel stack" data-folder-form>
      <label class="field">${current ? t('Rename folder', 'Ordner umbenennen') : t('New folder', 'Neuer Ordner')}
        <input name="name" required maxlength="${NOTE_LIMITS.folder}" autocomplete="off" value="${current?.name ?? ''}" placeholder="${t('e.g. Recipes', 'z. B. Rezepte')}"></label>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-footer">${raw(current ? html`<button type="button" class="button ghost" data-folder-cancel>${t('Cancel', 'Abbrechen')}</button>` : '')}
        <button type="submit" class="button primary">${current ? t('Save', 'Speichern') : t('Add folder', 'Ordner anlegen')}</button></div>
    </form>
    ${raw(rows ? '<ul class="category-list">' + rows + '</ul>' : html`<p class="hint">${t('Folders keep your notes in order. A note is in one folder or in none.', 'Ordner halten deine Notizen geordnet. Eine Notiz liegt in einem Ordner oder in keinem.')}</p>`)}`;
}

function openFolders() {
  if (!store.data) return;
  renaming = undefined;
  renderFolders();
  folderDialog.showModal();
}

/** Keeps the folder window in step with the data (another tab, an undo), never while a name is being typed. */
export function renderNoteDialogs() {
  if (folderDialog.open && !folderBody.contains(document.activeElement?.closest('input'))) renderFolders();
}

folderBody.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { folderEdit, folderDelete } = target.dataset;
  if (folderEdit) {
    renaming = folderEdit;
    renderFolders();
    folderBody.querySelector('input').select();
  } else if ('folderCancel' in target.dataset) {
    renaming = undefined;
    renderFolders();
  } else if (folderDelete) {
    const name = folderName(store.data, folderDelete);
    confirmAction({
      apply: async () => {
        if (!await change({ action: 'deleteNoteFolder', id: folderDelete }, true)) return false;
        renaming = undefined;
        renderFolders();
        return true;
      },
      title: t('Delete folder?', 'Ordner löschen?'),
      text: t('“' + name + '” will be deleted. Its notes stay, without a folder.', '„' + name + '“ wird gelöscht. Die Notizen bleiben ohne Ordner erhalten.'),
      confirmLabel: t('Delete', 'Löschen'),
      done: t('Folder deleted', 'Ordner gelöscht')
    });
  }
});

folderBody.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const message = form.querySelector('.form-error');
  message.hidden = true;
  const wasRenaming = renaming;
  try {
    if (!await change({ action: 'saveNoteFolder', ...(wasRenaming ? { id: wasRenaming } : {}), name: form.elements.name.value }, true)) return;
    renaming = undefined;
    renderFolders();
    notify(wasRenaming ? t('Folder renamed', 'Ordner umbenannt') : t('Folder added', 'Ordner angelegt'));
  } catch (error) {
    showError(message, error);
  }
});

/** Click actions of the notes page (wired up in app.mjs together with the planner's). */
export const noteActions = {
  'note-new': () => openNote(),
  'note-open': ({ id }) => openNote(id),
  'note-folders': openFolders,
  'note-use': ({ id }) => { const source = store.data.notes.find((note) => note.id === id); if (source) return copyNote(source, true); },
  'note-pin': ({ id }) => change({ action: 'pinNote', id, pinned: !store.data.notes.find((note) => note.id === id)?.pinned }, true),
  'note-archive': ({ id }) => {
    const note = store.data.notes.find((each) => each.id === id);
    if (!note) return;
    const archived = !note.archived;
    return change({ action: 'archiveNote', id, archived }, true).then((changed) => {
      if (changed) notifyUndo(archived ? t('“' + shortName(note) + '” archived', '„' + shortName(note) + '“ archiviert') : t('“' + shortName(note) + '” restored', '„' + shortName(note) + '“ zurückgeholt'),
        () => change({ action: 'archiveNote', id, archived: !archived }, true));
    });
  },
  'note-remind-done': ({ id }) => change({ action: 'remindNote', id, remindOn: '' }, true),
  'note-remind-tomorrow': ({ id }) => change({ action: 'remindNote', id, remindOn: addDays(store.data.today, 1) }, true),
  'note-check': ({ id, item }) => change({ action: 'checkNoteItem', id, itemId: item,
    done: !store.data.notes.find((note) => note.id === id)?.items.find((each) => each.id === item)?.done }, true)
};

/** Remembers the folder filter. */
export function chooseNoteFolder(folder) {
  noteView.folder = folder;
  remember('noteFolder', folder);
}

/** Remembers which notes are shown (`show`) and in which order (`sort`). */
export function chooseNoteList(key, value) {
  if (!(key === 'show' ? SHOW : SORT).includes(value)) return;
  noteView[key] = value;
  remember(key === 'show' ? 'noteShow' : 'noteSort', value);
}
