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
export const plainLine = (line) => withoutSign(line).replace(HEADING, '$1').replaceAll('**', '').trim();

const inline = (text) => escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const depthOf = (indent) => Math.min(MAX_DEPTH, Math.floor(indent.replaceAll('\t', INDENT).length / INDENT.length));

/** The text of a note as headings, paragraphs and (nested) lists. */
export function noteTextHtml(text) {
  const out = [];
  const stack = [];
  let paragraph = [];
  const closeTo = (count) => { while (stack.length > count) out.push('</li></' + stack.pop() + '>'); };
  const endParagraph = () => {
    const joined = paragraph.join('\n').trim();
    if (joined) out.push('<p>' + inline(joined) + '</p>');
    paragraph = [];
  };
  for (const line of text.split('\n').filter((each) => !EMPTY_ITEM.test(each))) {
    const item = ITEM.exec(line);
    const heading = !item && HEADING.exec(line);
    if (!item) {
      closeTo(0);
      if (heading) {
        endParagraph();
        out.push('<h4>' + inline(heading[1]) + '</h4>');
      } else paragraph.push(line);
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
    out.push('<li>' + inline(item[4]));
  }
  closeTo(0);
  endParagraph();
  return out.join('');
}

const lineStart = (value, at) => value.lastIndexOf('\n', at - 1) + 1;

/** Enter inside a list: the next sign; on an empty point the list ends. Returns false outside a list. */
export function continueList(area) {
  const { value, selectionStart: at, selectionEnd } = area;
  const from = lineStart(value, at);
  const line = value.slice(from, at);
  if (EMPTY_ITEM.test(line)) {
    area.setRangeText('', from, selectionEnd, 'end');
    return true;
  }
  const item = ITEM.exec(line);
  if (!item) return false;
  area.setRangeText('\n' + item[1] + (item[2] ?? Number(item[3]) + 1 + '.') + ' ', at, selectionEnd, 'end');
  return true;
}

/** Turns the marked lines into a list (bulleted or numbered), or back into plain lines when they already are one. */
export function toggleList(area, numbered) {
  const { value, selectionStart, selectionEnd } = area;
  const from = lineStart(value, selectionStart);
  const end = value.indexOf('\n', selectionEnd);
  const to = end < 0 ? value.length : end;
  const lines = value.slice(from, to).split('\n');
  const isSame = (line) => { const item = ITEM.exec(line); return Boolean(item) && Boolean(item[3]) === numbered; };
  const remove = lines.every(isSame);
  const result = lines.map((line, index) => {
    const plain = EMPTY_ITEM.test(line) ? '' : withoutSign(line);
    return remove ? plain : (numbered ? index + 1 + '. ' : '• ') + plain;
  }).join('\n');
  area.setRangeText(result, from, to, 'end');
}

const selectedLines = (area) => {
  const { value, selectionStart, selectionEnd } = area;
  const from = lineStart(value, selectionStart);
  const end = value.indexOf('\n', selectionEnd > selectionStart ? selectionEnd - 1 : selectionEnd);
  const to = end < 0 ? value.length : end;
  return { from, to, lines: value.slice(from, to).split('\n') };
};

/** Tab in a list: the marked points move one level in (or out). Returns false when a line is not a list point, so Tab keeps its usual job. */
export function indentList(area, outwards) {
  const { from, to, lines } = selectedLines(area);
  if (!lines.every((line) => ITEM.test(line))) return false;
  if (outwards ? lines.every((line) => !/^(?: {1,2}|\t)/.test(line)) : lines.some((line) => depthOf(ITEM.exec(line)[1]) >= MAX_DEPTH)) return true;
  area.setRangeText(lines.map((line) => outwards ? line.replace(/^(?: {1,2}|\t)/, '') : INDENT + line).join('\n'), from, to, 'end');
  return true;
}

/** Bold: puts ** around the marked words, takes it off again when they already have it, or opens an empty pair. */
export function toggleBold(area) {
  const { value, selectionStart: start, selectionEnd: end } = area;
  if (start === end) {
    area.setRangeText('****', start, end, 'end');
    area.setSelectionRange(start + 2, start + 2);
  } else if (value.slice(start - 2, start) === '**' && value.slice(end, end + 2) === '**') {
    area.setRangeText(value.slice(start, end), start - 2, end + 2, 'select');
  } else if (/^\*\*[^]*\*\*$/.test(value.slice(start, end)) && end - start >= 4) {
    area.setRangeText(value.slice(start + 2, end - 2), start, end, 'select');
  } else area.setRangeText('**' + value.slice(start, end) + '**', start, end, 'select');
}

/** Heading: "# " in front of the marked lines, or taken off again when all of them have it. */
export function toggleHeading(area) {
  const { from, to, lines } = selectedLines(area);
  const remove = lines.every((line) => HEADING.test(line));
  area.setRangeText(lines.map((line) => remove ? line.replace(/^#{1,3}[ \t]+/, '') : '# ' + withoutSign(line).trimStart().replace(/^#{1,3}[ \t]+/, '')).join('\n'), from, to, 'end');
}
