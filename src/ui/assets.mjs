/** Static files of the browser app (`src/ui/public/**`), keyed by URL path. */
import { readdir, readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const publicDirectory = new URL('public/', import.meta.url);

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

async function collect(directory, prefix) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    if (entry.isDirectory()) return collect(new URL(entry.name + '/', directory), prefix + entry.name + '/');
    if (!Object.hasOwn(MEDIA_TYPES, extname(entry.name))) return [];
    return [[prefix + entry.name, await readFile(new URL(entry.name, directory))]];
  }));
  return files.flat();
}

/** Returns a map of URL path → file contents (Buffer). `/index.html` is also served as `/`. */
export async function loadAssets() {
  const assets = Object.fromEntries(await collect(publicDirectory, '/'));
  assets['/'] = assets['/index.html'];
  return assets;
}
