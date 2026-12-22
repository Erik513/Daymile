/**
 * What changed when, so that two devices can later be brought together.
 *
 * A document is seen as a set of units, each with a path:
 *  - every entry of a list whose entries have an id (a task, a note, a point of a note, a packing item, …),
 *  - every day of a record kept by date (weights, steps, marks),
 *  - the order of each such list,
 *  - and the rest of the document (its settings).
 *
 * Next to the content a document keeps `marks`: `{ [path]: { at, gone? } }`, written whenever a unit is
 * added, changed or removed. A removed unit keeps its mark (`gone`), so it does not come back from another
 * device. Data from before has no marks and counts as the oldest.
 */

const ORDER = '@order';
/** Kept as a whole: what "finish shopping" can take back repeats entries of the lists. */
const WHOLE = new Set(['lastFinish']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isList = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => isObject(item) && typeof item.id === 'string');
const isDays = (value) => isObject(value) && Object.keys(value).length > 0 && Object.keys(value).every((key) => /^\d{4}-\d{2}-\d{2}$/.test(key));

/** The units of `content` as `path → value`; lists and records by date are left empty where they stood. */
export function unitsOf(content) {
  const units = new Map();
  const unit = (path, value) => units.set(JSON.stringify(path), value);
  /** `value` without what are units of their own, which are collected on the way. */
  const rest = (value, path) => {
    if (isList(value)) {
      for (const item of value) unit([...path, '#' + item.id], rest(item, [...path, '#' + item.id]));
      unit([...path, ORDER], value.map((item) => item.id));
      return [];
    }
    if (isDays(value)) {
      for (const [day, entry] of Object.entries(value)) unit([...path, day], rest(entry, [...path, day]));
      return {};
    }
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, WHOLE.has(key) ? part : rest(part, [...path, key])]));
  };
  unit([], rest(content, []));
  return units;
}

/** JSON with the keys of objects in one order, so the same value always reads the same. */
const same = (value) => JSON.stringify(value, (_, part) => isObject(part) ? Object.fromEntries(Object.keys(part).sort().map((key) => [key, part[key]])) : part);

/** The marks after `before` became `after` at `at`. */
export function markChanges(before, after, marks = {}, at = new Date().toISOString()) {
  const old = unitsOf(before);
  const next = unitsOf(after);
  const result = { ...marks };
  for (const [path, value] of next) {
    if (!old.has(path) || same(old.get(path)) !== same(value)) result[path] = { at };
  }
  for (const path of old.keys()) if (!next.has(path)) result[path] = { at, gone: true };
  return result;
}

/**
 * Brings two versions of a document together, unit by unit: the later change wins, removals included; on a
 * tie `mine` stays. The result still has to be checked with the schema of the document before it is saved.
 * @param {{ content: object, marks?: object }} mine
 * @param {{ content: object, marks?: object }} theirs
 */
export function mergeDocuments(mine, theirs) {
  const sides = [mine, theirs].map(({ content, marks = {} }) => ({ units: unitsOf(content), marks }));
  const paths = new Set(sides.flatMap(({ units, marks }) => [...units.keys(), ...Object.keys(marks)]));
  const marks = {};
  const chosen = [];
  for (const path of paths) {
    const [a, b] = sides.map((side) => ({ mark: side.marks[path], has: side.units.has(path), value: side.units.get(path) }));
    const [first, second] = (b.mark?.at ?? '') > (a.mark?.at ?? '') ? [b, a] : [a, b];
    if (first.mark) marks[path] = first.mark;
    if (first.mark?.gone) continue;
    // Missing without a mark: the side never had it.
    const side = first.has ? first : second;
    if (side.has) chosen.push({ path: JSON.parse(path), value: structuredClone(side.value) });
  }
  return { content: assemble(chosen), marks };
}

/** Puts the units together again; what belongs to a removed entry is left out. */
function assemble(units) {
  let content;
  const orders = [];
  // Parents first.
  for (const { path, value } of units.sort((a, b) => a.path.length - b.path.length)) {
    if (!path.length) { content = value; continue; }
    const last = path.at(-1);
    let node = content;
    for (let index = 0; node && index < path.length - 1; index++) {
      const step = path[index];
      if (step.startsWith('#')) node = node.find((item) => item.id === step.slice(1));
      else node = node[step] ??= path[index + 1].startsWith('#') || path[index + 1] === ORDER ? [] : {};
    }
    if (!node) continue;
    if (last === ORDER) orders.push({ list: node, ids: value });
    else if (last.startsWith('#')) node.push(value);
    else node[last] = value;
  }
  for (const { list, ids } of orders) {
    const place = (item) => { const index = ids.indexOf(item.id); return index < 0 ? ids.length : index; };
    list.sort((a, b) => place(a) - place(b));
  }
  return content;
}
