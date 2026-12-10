/**
 * Minimal browser driver for UI tests, without extra packages: starts a
 * headless Chromium-based browser (Chrome or Edge) and talks to it through
 * the Chrome DevTools Protocol over Node's built-in WebSocket.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const CANDIDATES = [
  process.env.DAYMILE_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ...['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map((name) => {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    return found.status === 0 ? found.stdout.trim() : null;
  })
];

/** Path of an installed Chromium-based browser, or null. */
export const browserPath = () => CANDIDATES.find((path) => path && existsSync(path)) ?? null;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

/** Serves `directory` on a free local port. */
export async function serve(directory) {
  const server = createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(directory, path));
    if (!file.startsWith(normalize(directory)) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((resolve) => {
    // Do not wait for keep-alive connections a browser process may still hold.
    server.close(resolve);
    server.closeAllConnections();
  }) };
}

/** Starts the browser and returns a page controller. Call `close()` when done. */
export async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'daymile-ui-'));
  const browser = spawn(browserPath(), ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    // Without these the browser downloads hundreds of megabytes of its own components into every test profile.
    '--disable-component-update', '--disable-background-networking',
    // Nothing is measured while it is still moving; `motion()` switches the movement on for the test of it.
    '--force-prefers-reduced-motion',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
  let port;
  for (let attempt = 0; attempt < 300 && !port; attempt++) {
    const file = join(profile, 'DevToolsActivePort');
    if (existsSync(file)) port = readFileSync(file, 'utf8').split('\n')[0];
    else await wait(100);
  }
  let socket;
  try {
    if (!port) throw new Error('The browser did not start.');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    socket = new WebSocket(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl);
    await Promise.race([new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; }),
      wait(15000).then(() => { throw new Error('The browser did not accept a connection.'); })]);
  } catch (error) {
    socket?.close();
    browser.kill();
    throw error;
  }
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') {
      const { exception, text } = message.params.exceptionDetails;
      page.errors.push(exception?.description?.split('\n')[0] ?? text);
    }
    if (pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  };
  // Every browser command gets an answer within 20 s, or the test fails with its name instead of hanging.
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id;
    const timer = setTimeout(() => {
      pending.delete(next);
      reject(new Error('The browser did not answer ' + method + (params.expression ? ': ' + params.expression.slice(0, 120) : '')));
    }, 20000);
    pending.set(next, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  const page = {
    /** Errors the page threw by itself (not inside page.eval) since the last time they were taken. */
    errors: [],
    /** Evaluates `expression` (may be async) in the page and returns its value. */
    async eval(expression) {
      const { result } = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    async goto(url) {
      await send('Page.navigate', { url });
      await page.waitFor('document.readyState === "complete" && document.querySelector("#view-content")?.children.length > 0');
    },
    async reload() {
      await send('Page.reload', { ignoreCache: false });
      await wait(300);
      await page.waitFor('document.readyState === "complete" && document.querySelector("#view-content")?.children.length > 0');
    },
    /** Waits until `condition` (an expression) is truthy. */
    async waitFor(condition, timeout = 5000) {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        try { if (await page.eval(`return Boolean(${condition});`)) return; } catch { /* Page still loading. */ }
        await wait(50);
      }
      throw new Error('Timed out waiting for: ' + condition);
    },
    /** Moves the real mouse pointer to the middle of the element, so :hover rules apply. */
    async hover(selector) {
      const box = await page.eval(`const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
      await wait(80);
    },
    /** Emulates a window size (e.g. a phone). */
    metrics: (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 }),
    motion: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'no-preference' : 'reduce' }] }),
    offline: (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    async close() {
      // Ask the browser to quit first: killing it alone leaves its helper processes running, which keep the profile.
      await send('Browser.close').catch(() => {});
      await Promise.race([new Promise((resolve) => browser.once('exit', resolve)), wait(5000)]);
      socket.close();
      browser.kill();
      if (browser.exitCode === null && browser.signalCode === null) await Promise.race([new Promise((resolve) => browser.once('exit', resolve).once('error', resolve)), wait(5000)]);
      if (browser.exitCode === null) browser.kill('SIGKILL');
      for (let attempt = 0; attempt < 10; attempt++) {
        try { rmSync(profile, { recursive: true, force: true }); break; } catch { await wait(200); }
      }
    }
  };
  return page;
}
