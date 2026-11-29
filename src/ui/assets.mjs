/**
 * Static files of the browser app. The same set is served by the Node server
 * and written to `dist/pages` for GitHub Pages:
 *
 *   /            → src/ui/public/**
 *   /data/*.mjs  → src/data/*.mjs   (browser-safe modules only)
 *   /model/*.mjs → src/model/*.mjs
 */
import { readdir, readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const root = new URL('../', import.meta.url);
const browserData = ['repository.mjs', 'workspace-schema.mjs', 'drive-repository.mjs'];

export const MEDIA_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

export const mediaType = (path) => MEDIA_TYPES[extname(path)] ?? 'application/octet-stream';

async function collect(directory, prefix, filter = () => true) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    if (entry.isDirectory()) return collect(new URL(entry.name + '/', directory), prefix + entry.name + '/');
    if (!filter(entry.name) || !Object.hasOwn(MEDIA_TYPES, extname(entry.name))) return [];
    return [[prefix + entry.name, await readFile(new URL(entry.name, directory))]];
  }));
  return files.flat();
}

/** Returns a map of URL path → file contents (Buffer). `/index.html` is also served as `/`. */
export async function loadAssets() {
  const files = [
    ...await collect(new URL('ui/public/', root), '/'),
    ...await collect(new URL('data/', root), '/data/', (name) => browserData.includes(name)),
    ...await collect(new URL('model/', root), '/model/')
  ];
  const assets = Object.fromEntries(files);
  assets['/'] = assets['/index.html'];
  return assets;
}
