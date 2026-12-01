/**
 * Builds Daymile into dist/ for GitHub Pages (or any static web host):
 *
 *   index.html            the whole app: every module (UI, model, data) bundled into one
 *                         classic script, with the stylesheet and logo inlined, so it also
 *                         opens directly from disk
 *   sw.js                 service worker for offline use, versioned with a hash of the app
 *   manifest.webmanifest  web app manifest ("Add to Home screen")
 *   icons/                app icons
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const publicDirectory = new URL('src/ui/public/', root);
const entry = new URL('app.mjs', publicDirectory);
// DAYMILE_OUT builds elsewhere (used by the UI tests so parallel test files do not share dist/).
const output = process.env.DAYMILE_OUT ? pathToFileURL(process.env.DAYMILE_OUT.replace(/[\\/]?$/, '/')) : new URL('dist/', root);

const relative = (url) => url.href.slice(root.href.length);

/** Rewrites `import`/`export` syntax so the module can run inside a function wrapper. */
function transform(source, url, dependencies) {
  const exported = [];
  const resolve = (specifier) => {
    if (!specifier.startsWith('.')) throw new Error(relative(url) + ': only relative imports can be bundled (' + specifier + ')');
    const target = new URL(specifier, url);
    dependencies.add(target.href);
    return JSON.stringify(relative(target));
  };
  const bindings = (list) => list.split(',').map((part) => part.trim()).filter(Boolean)
    .map((part) => part.replace(/^(\w+)\s+as\s+(\w+)$/, '$1: $2')).join(', ');

  let code = source
    .replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';/gm, (_, names, from) => `const { ${bindings(names)} } = __require(${resolve(from)});`)
    .replace(/^import\s*\*\s*as\s+(\w+)\s+from\s*'([^']+)';/gm, (_, name, from) => `const ${name} = __require(${resolve(from)});`)
    .replace(/^export\s*\{([^}]*)\}\s*from\s*'([^']+)';/gm, (_, names, from) => {
      exported.push(...names.split(',').map((name) => name.trim().split(/\s+as\s+/).at(-1)).filter(Boolean));
      return `const { ${bindings(names)} } = __require(${resolve(from)});`;
    })
    .replace(/^export\s*\{([^}]*)\};/gm, (_, names) => {
      exported.push(...names.split(',').map((name) => name.trim()).filter(Boolean));
      return '';
    })
    .replace(/^export\s+(async\s+function|function|const|let|class)\s+(\w+)/gm, (_, keyword, name) => {
      exported.push(name);
      return keyword + ' ' + name;
    });
  if (/^\s*(import|export)\b/m.test(code)) throw new Error(relative(url) + ': unsupported import/export syntax');
  // The logo is inlined as a data URI; templates reference it as ./mark.svg.
  code = code.replaceAll('src="./mark.svg"', 'src="${MARK}"');
  return code + `\nreturn { ${exported.join(', ')} };`;
}

async function bundle() {
  const modules = new Map();
  const visit = async (href) => {
    if (modules.has(href)) return;
    modules.set(href, null);
    const url = new URL(href);
    const dependencies = new Set();
    const code = transform(await readFile(url, 'utf8'), url, dependencies);
    modules.set(href, { id: relative(url), code });
    for (const dependency of dependencies) await visit(dependency);
  };
  await visit(entry.href);
  const definitions = [...modules.values()].map(({ id, code }) =>
    `__define(${JSON.stringify(id)}, function (__require) {\n${code}\n});`).join('\n\n');
  return `(() => {
'use strict';
const __definitions = {};
const __cache = {};
const __define = (id, factory) => { __definitions[id] = factory; };
function __require(id) {
  if (__cache[id] === null) throw new Error('Circular import: ' + id);
  if (__cache[id]) return __cache[id];
  __cache[id] = null;
  return (__cache[id] = __definitions[id](__require));
}
${definitions}

__require(${JSON.stringify(relative(entry))});
})();`;
}

const read = (name) => readFile(new URL(name, publicDirectory), 'utf8');
const mark = 'data:image/svg+xml;base64,' + Buffer.from(await read('mark.svg')).toString('base64');
const safe = (text) => text.replaceAll('</script', '<\\/script').replaceAll('</style', '<\\/style');

const script = (await bundle()).replace('(() => {\n\'use strict\';', `(() => {\n'use strict';\nconst MARK = ${JSON.stringify(mark)};`);
let html = await read('index.html');
const replaceTag = (pattern, replacement) => {
  if (!pattern.test(html)) throw new Error('index.html: missing ' + pattern);
  html = html.replace(pattern, () => replacement);
};
replaceTag(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${mark}" type="image/svg+xml">`);
replaceTag(/<link rel="stylesheet" href="\.\/styles\.css">/, `<style>\n${safe(await read('styles.css'))}\n</style>`);
replaceTag(/<script src="\.\/boot\.js"><\/script>/, `<script>\n${safe(await read('boot.js'))}\n</script>`);
replaceTag(/\s*<script src="\.\/app\.mjs" type="module"><\/script>/, '');
html = html.replaceAll('src="./mark.svg"', `src="${mark}"`);
html = html.replace('</body>', () => `<script>\n${safe(script)}\n</script>\n</body>`);

/** Builds the trip planner (src/trips/app.html) into one offline file, like its former build.py. */
async function buildTrips() {
  const trips = new URL('src/trips/', root);
  let page = await readFile(new URL('app.html', trips), 'utf8');
  const font = async (family, file, weight) => "@font-face{font-family:'" + family + "';font-style:normal;font-weight:" + weight +
    ';font-display:swap;src:url(data:font/woff2;base64,' + (await readFile(new URL('vendor/fonts/' + file, trips))).toString('base64') + ") format('woff2')}";
  const faces = await Promise.all([
    ...[600, 800].map((weight) => font('Bricolage Grotesque', 'bricolage-grotesque-latin-' + weight + '-normal.woff2', weight)),
    ...[400, 500, 600, 700].map((weight) => font('Figtree', 'figtree-latin-' + weight + '-normal.woff2', weight)),
    font('JetBrains Mono', 'jetbrains-mono-latin-500-normal.woff2', 500)
  ]);
  const vendor = async (file) => (await readFile(new URL('vendor/' + file, trips), 'utf8')).replaceAll('</script', '<\\/script');
  page = page.replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n?/, '')
    .replace('<style>', () => '<style>\n' + faces.join('\n') + '\n')
    .replace(/<script src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/lz-string\/[^"]+"><\/script>/, '<script>\n' + await vendor('lz-string.min.js') + '\n</script>')
    .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/qrcode-generator@[^"]+"><\/script>/, '<script>\n' + await vendor('qrcode.min.js') + '\n</script>')
    .replace(/<meta name="claude:viewport-fit-sides"[^>]*>\n?/, '');
  const title = page.match(/<title>.*?<\/title>/)[0];
  page = page.replace(title + '\n', '').replace(title, '');
  if (/fonts\.googleapis|cdnjs\.cloudflare|cdn\.jsdelivr/.test(page)) throw new Error('trips: external resources left in the page');
  return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' + title + '\n' +
    '<script>try{var t=localStorage.getItem("trip-planner-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>\n' +
    '<style>:root{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>\n' +
    '</head>\n<body>\n' + page + '\n</body>\n</html>\n';
}
const trips = await buildTrips();

const version = createHash('sha256').update(html).update(trips).digest('hex').slice(0, 12);
await rm(output, { recursive: true, force: true });
await mkdir(new URL('icons/', output), { recursive: true });
await mkdir(new URL('trips/', output), { recursive: true });
await writeFile(new URL('trips/index.html', output), trips);
await writeFile(new URL('index.html', output), html);
await writeFile(new URL('sw.js', output), (await read('sw.js')).replaceAll('__VERSION__', version));
await copyFile(new URL('manifest.webmanifest', publicDirectory), new URL('manifest.webmanifest', output));
for (const icon of (await readdir(new URL('icons/', publicDirectory))).filter((name) => name.endsWith('.png'))) {
  await copyFile(new URL('icons/' + icon, publicDirectory), new URL('icons/' + icon, output));
}
await writeFile(new URL('.nojekyll', output), '');
console.log('Built ' + fileURLToPath(output) + ' (index.html ' + Math.round(html.length / 1024) + ' KB, version ' + version + ').');
