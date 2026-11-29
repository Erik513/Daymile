/** Builds the static GitHub Pages version (Google Drive storage) into `dist/pages`. */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAssets } from '../src/ui/assets.mjs';

const destination = new URL('../dist/pages/', import.meta.url);
const clientId = process.env.DAYMILE_GOOGLE_CLIENT_ID?.trim() ?? '';
if (clientId && !/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
  throw new Error('Set DAYMILE_GOOGLE_CLIENT_ID to a valid Google OAuth web client ID.');
}

const csp = [
  "default-src 'self'", "img-src 'self' data:",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://accounts.google.com/gsi/style",
  "frame-src https://accounts.google.com/gsi/",
  "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://*.googleusercontent.com",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'"
].join('; ');
const headTags = [
  '<meta name="daymile-google-client-id" content="' + clientId + '">',
  '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
  ...(clientId ? ['<script src="https://accounts.google.com/gsi/client" defer></script>'] : [])
].map((tag) => '  ' + tag + '\n').join('');

const assets = await loadAssets();
delete assets['/'];
assets['/index.html'] = assets['/index.html'].toString('utf8').replace(/<head>\r?\n/, '<head>\n' + headTags);
assets['/.nojekyll'] = '';

await rm(destination, { recursive: true, force: true });
for (const [path, contents] of Object.entries(assets)) {
  const target = fileURLToPath(new URL('.' + path, destination));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}
console.log('Built ' + Object.keys(assets).length + ' files into dist/pages');
