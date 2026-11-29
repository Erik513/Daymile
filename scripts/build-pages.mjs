import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const destination = new URL('dist/pages/', root);
const clientId = process.env.DAYMILE_GOOGLE_CLIENT_ID?.trim() ?? '';
if (clientId && !/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
  throw new Error('Set DAYMILE_GOOGLE_CLIENT_ID to a valid Google OAuth web client ID.');
}
const csp = [
  "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://accounts.google.com/gsi/style", "frame-src https://accounts.google.com/gsi/",
  "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://*.googleusercontent.com",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'"
].join('; ');
const configuration = '  <meta name="daymile-google-client-id" content="' + clientId + '">\n' +
  '  <meta http-equiv="Content-Security-Policy" content="' + csp + '">\n' +
  (clientId ? '  <script src="https://accounts.google.com/gsi/client" defer></script>\n' : '');
const publicDirectory = new URL('src/ui/public/', root);
const html = await readFile(new URL('index.html', publicDirectory), 'utf8');
await Promise.all(['data/', 'model/'].map((directory) => mkdir(new URL(directory, destination), { recursive: true })));
const modules = ['data/drive.mjs', 'model/planner.mjs', 'model/snapshot.mjs'];
await Promise.all([
  ...['app.mjs', 'drive.mjs', 'mark.svg', 'styles.css', 'setup.html', 'setup.mjs', 'privacy.html', 'terms.html'].map((file) =>
    copyFile(new URL(file, publicDirectory), new URL(file, destination))),
  ...modules.map((path) => copyFile(new URL('src/' + path, root), new URL(path, destination))),
  writeFile(new URL('index.html', destination), html.replace(/<head>\r?\n/, '<head>\n' + configuration)),
  writeFile(new URL('.nojekyll', destination), '')
]);
