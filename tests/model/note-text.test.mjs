/** The marking in the text of a note: headings, bold, nested lists and the editor's helpers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

// The text helpers live in the UI layer, whose modules look at the browser when they load.
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} });
const { noteTextHtml, plainLine } = await import('../../src/ui/public/app/notes/note-text.mjs');

test('headings, bold and paragraphs are shown, and nothing typed can add markup', () => {
  assert.equal(noteTextHtml('# Titel\nein **starker** Text'), '<h4>Titel</h4><p>ein <strong>starker</strong> Text</p>');
  assert.equal(noteTextHtml('<b>x</b> **<i>**'), '<p>&lt;b&gt;x&lt;/b&gt; <strong>&lt;i&gt;</strong></p>');
  assert.equal(noteTextHtml('~~schief~~ und __unterstrichen__ und **~~beides~~**'), '<p><em>schief</em> und <u>unterstrichen</u> und <strong><em>beides</em></strong></p>');
  assert.equal(plainLine('## **Wichtig** ~~und~~ __so__'), 'Wichtig und so');
  assert.equal(plainLine('• Punkt'), 'Punkt');
});

test('indented points are lists inside lists, of either kind', () => {
  assert.equal(noteTextHtml('• A\n  • A1\n  • A2\n• B'), '<ul><li>A<ul><li>A1</li><li>A2</li></ul></li><li>B</li></ul>');
  assert.equal(noteTextHtml('1. Eins\n  - lose\n2. Zwei'), '<ol><li>Eins<ul><li>lose</li></ul></li><li>Zwei</li></ol>');
  // A point cannot jump two levels at once.
  assert.equal(noteTextHtml('• A\n      • tief'), '<ul><li>A<ul><li>tief</li></ul></li></ul>');
  assert.equal(noteTextHtml('• A\n\n  • x'.replace('\n\n', '\n')), '<ul><li>A<ul><li>x</li></ul></li></ul>');
});

test('the editor holds every line as a block of its own, headings and lists as such', () => {
  assert.equal(noteTextHtml('# Titel\nZeile\n\n• A\n  • B', true), '<h4>Titel</h4><div>Zeile</div><div><br></div><ul><li>A<ul><li>B</li></ul></li></ul>');
});

test('web addresses are links in the finished note, plain words in the editor', () => {
  const text = 'Recipe: https://example.org/a?b=1&c=2.';
  assert.match(noteTextHtml(text), /<a href="https:\/\/example\.org\/a\?b=1&amp;c=2" [^>]*>[^<]+<\/a>\./);
  assert.doesNotMatch(noteTextHtml(text, true), /<a /);
});
