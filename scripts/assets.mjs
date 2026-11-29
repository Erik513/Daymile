import { readFile } from 'node:fs/promises';

const files = {
  '/': 'index.html', '/app.mjs': 'app.mjs', '/styles.css': 'styles.css', '/mark.svg': 'mark.svg',
  '/setup.html': 'setup.html', '/setup.mjs': 'setup.mjs'
};

export async function loadAssets() {
  const entries = await Promise.all(Object.entries(files).map(async ([path, file]) => [
    path, await readFile(new URL('../src/ui/public/' + file, import.meta.url), 'utf8')
  ]));
  return Object.fromEntries(entries);
}
