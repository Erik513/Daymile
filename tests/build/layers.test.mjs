/**
 * The layers of the source: src/data (storage) knows nothing above it, src/model (rules and calculations) knows
 * only itself and the data, and neither touches the browser. Only src/ui may look at the document. The check
 * reads the files as text and needs no packages. It also looks for circular imports in all of src.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');
/** Which layers a layer may import from. The user interface may use everything. */
const ALLOWED = { data: ['data'], model: ['model', 'data'] };
/** Known violations that still exist, with the reason; the test below fails when one is gone, so the entry must then be removed. None at the moment. */
const KNOWN = new Set([]);
const BROWSER = ['document', 'window', 'localStorage', 'indexedDB', 'navigator'];

/** The names are paths below src with "/" (e.g. "model/fitness/fitness.mjs"), so they read the same everywhere. */
const nameOf = (file) => relative(SRC, file).split(sep).join('/');
const layerOf = (name) => name.split('/')[0];

function sourceFiles(directory = SRC) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : entry.name.endsWith('.mjs') ? [path] : [];
  });
}

/** All files of src as `name → source text`. */
export const readSources = () => new Map(sourceFiles().map((file) => [nameOf(file), readFileSync(file, 'utf8')]));

/**
 * The code without comments; with `keepStrings` false also without the content of strings, template texts and
 * regular expressions (blanked to spaces, so what is left is what the program really executes). `${...}` inside a
 * template is code again.
 */
export function stripped(source, keepStrings) {
  let result = '';
  const braces = [];
  let index = 0;
  let last = '';
  const keep = (text) => { result += keepStrings ? text : text.replace(/[^\n]/g, ' '); };
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') index++;
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      const stop = end === -1 ? source.length : end + 2;
      result += source.slice(index, stop).replace(/[^\n]/g, ' ');
      index = stop;
    } else if (char === '"' || char === "'" || char === '`') {
      let end = index + 1;
      while (end < source.length && source[end] !== char) {
        if (source[end] === '\\') end++;
        else if (char === '`' && source[end] === '$' && source[end + 1] === '{') break;
        end++;
      }
      if (char === '`' && source[end] === '$') {
        keep(source.slice(index, end + 2));
        braces.push('template');
        index = end + 2;
      } else {
        keep(source.slice(index, end + 1));
        index = end + 1;
      }
      last = 'x';
    } else if (char === '}' && braces.at(-1) === 'template') {
      braces.pop();
      // Back in the template text, up to the next `${` or the closing backtick.
      let end = index + 1;
      while (end < source.length && source[end] !== '`') {
        if (source[end] === '\\') end++;
        else if (source[end] === '$' && source[end + 1] === '{') break;
        end++;
      }
      if (source[end] === '$') { keep(source.slice(index, end + 2)); braces.push('template'); index = end + 2; } else { keep(source.slice(index, end + 1)); index = end + 1; }
      last = 'x';
    } else if (char === '/' && /[(,=:[!&|?{};+\-*%<>~^]|^$/.test(last)) {
      // A regular expression: up to the closing slash outside of a character class.
      let end = index + 1;
      let inClass = false;
      while (end < source.length && (source[end] !== '/' || inClass) && source[end] !== '\n') {
        if (source[end] === '\\') end++;
        else if (source[end] === '[') inClass = true;
        else if (source[end] === ']') inClass = false;
        end++;
      }
      keep(source.slice(index, end + 1));
      index = end + 1;
      last = 'x';
    } else {
      if (char === '{') braces.push('block');
      else if (char === '}') braces.pop();
      result += char;
      index++;
      if (!/\s/.test(char)) last = char;
    }
  }
  return result;
}

/** The relative modules a file imports (static, re-exporting and `import()` with a plain string), as names below src. */
export function importsOf(name, source) {
  const code = stripped(source, true);
  const found = [...code.matchAll(/\b(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])(.+?)\1|\bimport\s*(['"])(.+?)\3|\bimport\s*\(\s*(['"])(.+?)\5\s*\)/g)]
    .map((match) => match[2] ?? match[4] ?? match[6]);
  return found.filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => relative(SRC, resolve(SRC, dirname(name), specifier)).split(sep).join('/'));
}

/** True when the file makes its own variable, parameter or function of that name (then `window` is just a local word). */
const declaredHere = (code, word) => new RegExp('\\b(?:const|let|var|function|class)\\s+' + word + '\\b|[(,]\\s*' + word + '\\s*(?:=[^=>]|,|\\))').test(code);

/**
 * Uses of the browser in code: `document`, `window.x`, `globalThis.localStorage`, but not `entry.window`, a word in a
 * text or a comment, or a local variable that happens to be called `window`.
 */
export function browserAccess(source) {
  // `{ window: 1 }` is a property name, not the browser.
  const code = stripped(source, false).replace(new RegExp('([{,]\\s*)(?:' + BROWSER.join('|') + ')(\\s*:)', 'g'), '$1 $2');
  const bare = new RegExp('(?<![.\\w$])(' + BROWSER.join('|') + ')(?![\\w$])', 'g');
  const viaGlobal = new RegExp('\\b(?:globalThis|self)\\s*\\.\\s*(' + BROWSER.join('|') + ')(?![\\w$])', 'g');
  return [...[...code.matchAll(bare)].filter((match) => !declaredHere(code, match[1])), ...code.matchAll(viaGlobal)].map((match) => match[1]);
}

/** Circular imports among `graph` (name → imported names), each as "a → b → a". */
export function cyclesIn(graph) {
  const cycles = [];
  const state = new Map();
  const path = [];
  const visit = (name) => {
    state.set(name, 'open');
    path.push(name);
    for (const next of graph.get(name) ?? []) {
      if (!graph.has(next)) continue;
      if (state.get(next) === 'open') cycles.push([...path.slice(path.indexOf(next)), next].join(' → '));
      else if (!state.has(next)) visit(next);
    }
    path.pop();
    state.set(name, 'done');
  };
  for (const name of graph.keys()) if (!state.has(name)) visit(name);
  return cycles;
}

/** All violations of the layer rules in `sources` (name → text), as readable lines. */
export function violationsIn(sources) {
  const problems = [];
  const graph = new Map();
  for (const [name, source] of sources) {
    const layer = layerOf(name);
    const imports = importsOf(name, source);
    graph.set(name, imports);
    for (const target of imports) {
      if (ALLOWED[layer] && !ALLOWED[layer].includes(layerOf(target))) problems.push(`${name} imports ${target}: ${layer} may only import from ${ALLOWED[layer].join(' and ')}`);
      if (!sources.has(target)) problems.push(`${name} imports ${target}, which does not exist`);
    }
    if (ALLOWED[layer]) for (const word of new Set(browserAccess(source))) problems.push(`${name} uses ${word}: ${layer} must not touch the browser`);
  }
  for (const cycle of cyclesIn(graph)) problems.push('circular import: ' + cycle);
  return problems;
}

test('the layers have files to look at (so an empty result below means something)', () => {
  const names = [...readSources().keys()];
  for (const layer of ['data', 'model', 'ui']) assert.ok(names.filter((name) => layerOf(name) === layer).length >= 5, layer);
});

test('files in src/data import only from src/data', () => {
  const sources = new Map([...readSources()].filter(([name]) => layerOf(name) === 'data'));
  const wrong = [...sources].flatMap(([name, source]) => importsOf(name, source).filter((target) => layerOf(target) !== 'data').map((target) => name + ' → ' + target));
  assert.deepEqual(wrong, []);
});

test('files in src/model import only from src/model and src/data', () => {
  const sources = new Map([...readSources()].filter(([name]) => layerOf(name) === 'model'));
  const wrong = [...sources].flatMap(([name, source]) => importsOf(name, source).filter((target) => !['model', 'data'].includes(layerOf(target))).map((target) => name + ' → ' + target));
  assert.deepEqual(wrong, []);
});

test('src/data and src/model do not touch the browser (document, window, localStorage, indexedDB, navigator)', () => {
  const found = violationsIn(readSources()).filter((line) => / uses /.test(line) && !KNOWN.has(line));
  assert.deepEqual(found, []);
});

test('app/core knows no area of the app: it imports only from itself, the model and the data', () => {
  const core = 'ui/public/app/core/';
  const wrong = [...readSources()].filter(([name]) => name.startsWith(core)).flatMap(([name, source]) =>
    importsOf(name, source).filter((target) => !target.startsWith(core) && layerOf(target) === 'ui').map((target) => name + ' → ' + target));
  assert.deepEqual(wrong, []);
});

test('no module imports itself, directly or through others, in all of src', () => {
  const graph = new Map([...readSources()].map(([name, source]) => [name, importsOf(name, source)]));
  assert.deepEqual(cyclesIn(graph), []);
});

test('every relative import in src points to a file that exists, and the whole check finds only the known violations', () => {
  const found = violationsIn(readSources());
  assert.deepEqual(found.filter((line) => !KNOWN.has(line)), []);
  assert.deepEqual([...KNOWN].filter((line) => !found.includes(line)), [], 'a known violation is fixed: remove it from KNOWN');
});

/* ----- The check itself: made-up violations in a copy in memory must be found ----- */

const withFile = (name, source) => new Map([...readSources(), [name, source]]);
/** What the check finds beyond what it finds in the real source. */
const added = (sources) => violationsIn(sources).filter((line) => !KNOWN.has(line));

test('the check finds a data file that imports from the model', () => {
  const found = added(withFile('data/oops.mjs', "import { plannerService } from '../model/planner/planner.mjs';\n"));
  assert.deepEqual(found, ['data/oops.mjs imports model/planner/planner.mjs: data may only import from data']);
});

test('the check finds a model file that imports from the user interface, also as a re-export and as import()', () => {
  const found = added(withFile('model/oops.mjs', "export { t } from '../ui/public/app/core/i18n.mjs';\nconst later = () => import('../ui/public/app/core/hold.mjs');\n"));
  assert.deepEqual(found, [
    'model/oops.mjs imports ui/public/app/core/i18n.mjs: model may only import from model and data',
    'model/oops.mjs imports ui/public/app/core/hold.mjs: model may only import from model and data'
  ]);
});

test('the check finds browser access in the model, including globalThis.localStorage, but not comments, texts and properties', () => {
  const bad = "const a = document.title;\nconst b = window?.location;\nconst c = globalThis.localStorage;\nconst d = `${navigator.language}`;\nconst e = indexedDB.open('x');\n";
  assert.deepEqual([...new Set(browserAccess(bad))].sort(), ['document', 'indexedDB', 'localStorage', 'navigator', 'window']);
  const fine = [
    '// uses the document and window',
    '/* localStorage is not allowed here */',
    "const text = 'open the document in the window';",
    'const template = `navigator ${1 + 1} indexedDB`;',
    'const pattern = /document|window/g;',
    'const entry = { window: 1 }; const w = entry.window + entry.document;'
  ].join('\n');
  assert.deepEqual(browserAccess(fine), []);
  const found = added(withFile('model/oops.mjs', bad));
  assert.equal(found.length, 5);
  assert.ok(found.every((line) => line.startsWith('model/oops.mjs uses ')));
});

test('the check does not mind the browser in src/ui', () => {
  assert.deepEqual(added(withFile('ui/public/app/oops.mjs', 'const a = document.title + localStorage.length;\n')), []);
});

test('the check finds circular imports, two files and three files', () => {
  const two = violationsIn(new Map([['model/a.mjs', "import './b.mjs';"], ['model/b.mjs', "import './a.mjs';"]]));
  assert.deepEqual(two, ['circular import: model/a.mjs → model/b.mjs → model/a.mjs']);
  const three = violationsIn(new Map([['model/a.mjs', "import './b.mjs';"], ['model/b.mjs', "import './c.mjs';"], ['model/c.mjs', "export * from './a.mjs';"]]));
  assert.deepEqual(three, ['circular import: model/a.mjs → model/b.mjs → model/c.mjs → model/a.mjs']);
});

test('the check finds an import of a file that does not exist', () => {
  const found = added(withFile('model/oops.mjs', "import { x } from './missing.mjs';\n"));
  assert.deepEqual(found, ['model/oops.mjs imports model/missing.mjs, which does not exist']);
});
