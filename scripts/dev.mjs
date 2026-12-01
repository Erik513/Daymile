/**
 * Development version of Daymile, separate from the published app.
 *
 *   npm run dev       → http://localhost:4321 on this computer
 *   npm run dev:lan   → also reachable from a phone in the same network
 *
 * Rebuilds dist/ whenever a file in src/ changes and reloads the open pages.
 * The page is marked "DEV" and does not register the service worker, so it is
 * never cached. Its data is separate from the published app (other address).
 * This server is only a development tool; Daymile itself needs no server.
 */
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const lan = process.argv.includes('--lan');
const port = Number(process.env.DAYMILE_PORT ?? 4321);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

// Injected into the served page only (never into the published build).
const devScript = `<script>
window.DAYMILE_DEV = true;
document.title = 'DEV · ' + document.title;
addEventListener('DOMContentLoaded', () => {
  const badge = document.createElement('div');
  badge.textContent = 'DEV';
  badge.title = 'Development version – data is separate from the published app';
  badge.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:99;padding:2px 10px;border-radius:0 0 8px 8px;background:#dc2626;color:#fff;font:700 11px/1.4 system-ui;letter-spacing:.08em;pointer-events:none';
  document.body.append(badge);
});
new EventSource('/__dev/events').addEventListener('reload', () => location.reload());
</script>`;

const clients = new Set();
let building = null;
let queued = false;

function build() {
  if (building) {
    queued = true;
    return;
  }
  const started = Date.now();
  building = new Promise((resolve) => {
    const child = spawn(process.execPath, [join(root, 'scripts', 'build.mjs')], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
    let errors = '';
    child.stderr.on('data', (chunk) => { errors += chunk; });
    child.on('close', (code) => {
      if (code === 0) {
        console.log(`[${new Date().toLocaleTimeString()}] rebuilt in ${Date.now() - started} ms – reloading ${clients.size} page(s)`);
        for (const client of clients) client.write('event: reload\ndata: now\n\n');
      } else {
        console.error(`[${new Date().toLocaleTimeString()}] build failed:\n${errors}`);
      }
      resolve();
    });
  }).then(() => {
    building = null;
    if (queued) {
      queued = false;
      build();
    }
  });
}

let timer;
watch(join(root, 'src'), { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(build, 150);
});

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  if (path === '/__dev/events') {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    response.write('retry: 1000\n\n');
    clients.add(response);
    request.on('close', () => clients.delete(response));
    return;
  }
  await building;
  const file = normalize(join(dist, path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(dist)) {
    response.writeHead(403).end();
    return;
  }
  try {
    let body = await readFile(file);
    if (file === join(dist, 'index.html')) body = body.toString('utf8').replace('<head>', '<head>\n' + devScript);
    response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
});

build();
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Daymile DEV at http://localhost:${port}`);
  if (lan) {
    const addresses = Object.values(networkInterfaces()).flat()
      .filter((entry) => entry?.family === 'IPv4' && !entry.internal).map((entry) => entry.address);
    for (const address of addresses) console.log(`  on your phone (same Wi-Fi): http://${address}:${port}`);
  }
  console.log('Watching src/ – pages reload automatically. Stop with Ctrl+C.');
});
