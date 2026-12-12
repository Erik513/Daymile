/** The marking in the text of a note: headings, bold, nested lists and the editor's helpers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

// The text helpers live in the UI layer, whose modules look at the browser when they load.
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} });
const { indentList, noteTextHtml, plainLine, toggleBold, toggleHeading } = await import('../../src/ui/public/app/notes/note-text.mjs');

/** The part of a textarea these helpers use. */
function area(value, start = 0, end = start) {
  return { value, selectionStart: start, selectionEnd: end,
    setRangeText(text, from, to, mode = 'preserve') {
      this.value = this.value.slice(0, from) + text + this.value.slice(to);
      if (mode === 'end') this.selectionStart = this.selectionEnd = from + text.length;
      else if (mode === 'select') { this.selectionStart = from; this.selectionEnd = from + text.length; }
    },
    setSelectionRange(from, to) { this.selectionStart = from; this.selectionEnd = to; } };
}

test('headings, bold and paragraphs are shown, and nothing typed can add markup', () => {
  assert.equal(noteTextHtml('# Titel\nein **starker** Text'), '<h4>Titel</h4><p>ein <strong>starker</strong> Text</p>');
  assert.equal(noteTextHtml('<b>x</b> **<i>**'), '<p>&lt;b&gt;x&lt;/b&gt; <strong>&lt;i&gt;</strong></p>');
  assert.equal(plainLine('## **Wichtig**'), 'Wichtig');
  assert.equal(plainLine('• Punkt'), 'Punkt');
});

test('indented points are lists inside lists, of either kind', () => {
  assert.equal(noteTextHtml('• A\n  • A1\n  • A2\n• B'), '<ul><li>A<ul><li>A1</li><li>A2</li></ul></li><li>B</li></ul>');
  assert.equal(noteTextHtml('1. Eins\n  - lose\n2. Zwei'), '<ol><li>Eins<ul><li>lose</li></ul></li><li>Zwei</li></ol>');
  // A point cannot jump two levels at once.
  assert.equal(noteTextHtml('• A\n      • tief'), '<ul><li>A<ul><li>tief</li></ul></li></ul>');
  assert.equal(noteTextHtml('• A\n\n  • x'.replace('\n\n', '\n')), '<ul><li>A<ul><li>x</li></ul></li></ul>');
});

test('Tab moves list points in and out, but only when every marked line is a point', () => {
  const list = area('• A\n• B', 4);
  assert.equal(indentList(list, false), true);
  assert.equal(list.value, '• A\n  • B');
  assert.equal(indentList(list, true), true);
  assert.equal(list.value, '• A\n• B');
  const plain = area('Text', 2);
  assert.equal(indentList(plain, false), false);
});

test('bold and heading toggle on and off', () => {
  const word = area('ein Wort hier', 4, 8);
  toggleBold(word);
  assert.equal(word.value, 'ein **Wort** hier');
  toggleBold(word);
  assert.equal(word.value, 'ein Wort hier');
  const empty = area('', 0);
  toggleBold(empty);
  assert.deepEqual([empty.value, empty.selectionStart], ['****', 2]);
  const line = area('Titel', 0, 5);
  toggleHeading(line);
  assert.equal(line.value, '# Titel');
  toggleHeading(line);
  assert.equal(line.value, 'Titel');
});
