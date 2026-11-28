import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadAssets } from './assets.mjs';

// These local ES modules have no external dependencies. The Sites artifact uses
// one Worker entry point, with the browser assets embedded as response bodies.
const modules = ['data/workspace.mjs', 'model/planner.mjs', 'ui/server.mjs', 'ui/worker.mjs'];
const sources = await Promise.all(modules.map(async (file) => {
  const code = await readFile(new URL('../src/' + file, import.meta.url), 'utf8');
  return code.replace(/^import .*\n/gm, '').replace(/^export (?!default)/gm, '');
}));
const workerDir = new URL('../dist/server/', import.meta.url);
const manifestDir = new URL('../dist/.openai/', import.meta.url);
await Promise.all([mkdir(workerDir, { recursive: true }), mkdir(manifestDir, { recursive: true })]);
const assets = await loadAssets();
await Promise.all([
  writeFile(new URL('index.js', workerDir), 'const assets = ' + JSON.stringify(assets) + ';\n' + sources.join('\n')),
  copyFile(new URL('../.openai/hosting.json', import.meta.url), new URL('hosting.json', manifestDir))
]);
