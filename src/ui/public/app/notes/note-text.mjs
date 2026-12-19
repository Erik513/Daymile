/**
 * The text of a note is plain text with a little marking: lines that start with "•", "-", "*" or "1." are lists (indented
 * lines are lists inside lists), "# " starts a heading and **bold** is bold. Everything else is shown as it was typed.
 */
import { escapeHtml } from '../core/format.mjs';

const ITEM = /^(\s*)(?:([-*•])|(\d{1,3})[.)])[ \t]+(.*)$/;
const EMPTY_ITEM = /^\s*(?:[-*•]|\d{1,3}[.)])[ \t]*$/;
const HEADING = /^#{1,3}[ \t]+(.*)$/;
const INDENT = '  ';
const MAX_DEPTH = 4;

/** The text without the list sign of its first line. */
export const withoutSign = (line) => line.match(ITEM)?.[4] ?? line;
/** A line as plain words: without the list sign, the heading sign and the bold marks (for the name of a note). */
export const plainLine = (line) => withoutSign(line).replace(HEADING, '$1').replace(/\*\*|~~|__/g, '').trim();

/** **bold**, ~~italic~~ and __underlined__ words (these marks are never shown: the editor shows the formatting itself). */
const inline = (text) => escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/~~(.+?)~~/g, '<em>$1</em>').replace(/__(.+?)__/g, '<u>$1</u>');
/** Web addresses in the finished text can be tapped (only http and https; the editor keeps plain words). */
const withLinks = (markup) => markup.replace(/\bhttps?:\/\/[^\s<]*[^\s<.,;:!?)\]'"]/g,
  (url) => '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>');
const depthOf = (indent) => Math.min(MAX_DEPTH, Math.floor(indent.replaceAll('\t', INDENT).length / INDENT.length));

/**
 * The text of a note as headings, paragraphs and (nested) lists. For the editor (`editor`) every line is a block of its own,
 * the way a text box that can be edited holds it, and empty lines stay.
 */
export function noteTextHtml(text, editor = false) {
  const show = editor ? inline : (line) => withLinks(inline(line));
  const out = [];
  const stack = [];
  let paragraph = [];
  const closeTo = (count) => { while (stack.length > count) out.push('</li></' + stack.pop() + '>'); };
  const endParagraph = () => {
    const joined = paragraph.join('\n').trim();
    if (joined) out.push('<p>' + show(joined) + '</p>');
    paragraph = [];
  };
  for (const line of text.split('\n').filter((each) => !EMPTY_ITEM.test(each))) {
    const item = ITEM.exec(line);
    const heading = !item && HEADING.exec(line);
    if (!item) {
      closeTo(0);
      if (heading) {
        endParagraph();
        out.push('<h4>' + show(heading[1]) + '</h4>');
      } else if (editor) out.push('<div>' + (inline(line) || '<br>') + '</div>');
      else paragraph.push(line);
      continue;
    }
    endParagraph();
    const kind = item[2] ? 'ul' : 'ol';
    const depth = Math.min(depthOf(item[1]), stack.length);
    closeTo(depth + 1);
    if (stack.length === depth + 1) {
      if (stack[depth] === kind) out.push('</li>');
      else { closeTo(depth); }
    }
    if (stack.length === depth) {
      out.push('<' + kind + (kind === 'ol' && item[3] !== '1' ? ' start="' + Number(item[3]) + '"' : '') + '>');
      stack.push(kind);
    }
    out.push('<li>' + show(item[4]));
  }
  closeTo(0);
  endParagraph();
  return out.join('');
}

/* ----- From the text box of the editor back to the text of a note ----- */

const BLOCKS = new Set(['DIV', 'P', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);
const isList = (node) => node.nodeType === 1 && (node.tagName === 'UL' || node.tagName === 'OL');
const isHeading = (node) => /^H[1-6]$/.test(node.tagName);
const isBold = (element) => /^(STRONG|B)$/.test(element.tagName) || /bold|^[6-9]00$/.test(element.style?.fontWeight ?? '');
const isItalic = (element) => /^(EM|I)$/.test(element.tagName) || element.style?.fontStyle === 'italic';
const isUnderlined = (element) => element.tagName === 'U' || /underline/.test(element.style?.textDecorationLine || element.style?.textDecoration || '');
/** The words of an element with the marks of its own formatting around them. */
const marked = (element, inner) => {
  if (!inner.trim()) return inner;
  let out = inner;
  if (isUnderlined(element)) out = '__' + out + '__';
  if (isItalic(element)) out = '~~' + out + '~~';
  if (isBold(element)) out = '**' + out + '**';
  return out;
};
const oneLine = (text) => text.replaceAll('\n', ' ').trim();

/** The words of a node with **bold** marks, without the lists inside it. */
function inlineOf(node) {
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out += child.nodeValue;
    else if (child.nodeType === 1 && !isList(child)) {
      if (child.tagName === 'BR') out += '\n';
      else {
        out += marked(child, inlineOf(child));
      }
    }
  }
  return out;
}

/** A line of a block: its words, without the empty line a browser keeps at the end of it. */
const linesOf = (element) => {
  const text = inlineOf(element);
  return (text === '\n' ? '' : text.replace(/\n$/, '')).split('\n');
};

/** The text of a note (the marking as the card reads it) from what the editor shows: headings, bold words and lists inside lists. */
export function markupFromEditor(root) {
  const lines = [];
  const listLines = (list, depth) => {
    let number = Number(list.getAttribute('start')) || 1;
    for (const child of list.children) {
      if (isList(child)) { listLines(child, depth + 1); continue; }
      if (child.tagName !== 'LI') continue;
      const own = oneLine(inlineOf(child));
      const nested = [...child.children].filter(isList);
      if (own || !nested.length) lines.push(INDENT.repeat(Math.min(depth, MAX_DEPTH)) + (list.tagName === 'UL' ? '• ' : number++ + '. ') + own);
      for (const inner of nested) listLines(inner, depth + 1);
    }
  };
  const walk = (parent) => {
    let buffer = '';
    const flush = () => {
      if (buffer) lines.push(...buffer.replace(/\n$/, '').split('\n'));
      buffer = '';
    };
    for (const child of parent.childNodes) {
      if (child.nodeType === 3) buffer += child.nodeValue;
      else if (child.nodeType !== 1) continue;
      else if (child.tagName === 'BR') buffer += '\n';
      else if (!BLOCKS.has(child.tagName)) {
        buffer += marked(child, inlineOf(child));
      } else {
        flush();
        if (isList(child)) listLines(child, 0);
        else if (isHeading(child)) lines.push('# ' + oneLine(inlineOf(child)));
        else if ([...child.children].some((inner) => BLOCKS.has(inner.tagName))) walk(child);
        else lines.push(...linesOf(child));
      }
    }
    flush();
  };
  walk(root);
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.join('\n').replaceAll('\u00a0', ' ').replace(/\*\*\*\*|~~~~|____/g, '');
}
