/** Lists inside the text of a note: lines that start with "•", "-", "*" or "1." are shown and continued as lists. */
import { escapeHtml } from '../core/format.mjs';

const ITEM = /^(\s*)(?:([-*•])|(\d{1,3})[.)])[ \t]+(.*)$/;
const EMPTY_ITEM = /^\s*(?:[-*•]|\d{1,3}[.)])[ \t]*$/;

/** The text without the list sign of its first line, for headings. */
export const withoutSign = (line) => line.match(ITEM)?.[4] ?? line;

/** The text of a note as paragraphs and lists. */
export function noteTextHtml(text) {
  const blocks = [];
  for (const line of text.split('\n').filter((each) => !EMPTY_ITEM.test(each))) {
    const item = ITEM.exec(line);
    const kind = !item ? 'p' : item[2] ? 'ul' : 'ol';
    if (blocks.at(-1)?.kind !== kind) blocks.push({ kind, start: item?.[3], lines: [] });
    blocks.at(-1).lines.push(escapeHtml(item ? item[4] : line));
  }
  return blocks.map(({ kind, start, lines }) => {
    if (kind === 'p') {
      const paragraph = lines.join('\n').trim();
      return paragraph ? '<p>' + paragraph + '</p>' : '';
    }
    const from = kind === 'ol' && start !== '1' ? ' start="' + Number(start) + '"' : '';
    return '<' + kind + from + '>' + lines.map((line) => '<li>' + line + '</li>').join('') + '</' + kind + '>';
  }).join('');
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
