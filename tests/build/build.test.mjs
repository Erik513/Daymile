/** The build output that gets published. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';

test('the build produces a self-contained page and an offline-ready web app', () => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'pipe' });
  const html = readFileSync('dist/index.html', 'utf8');
  assert.ok(html.includes('<link rel="manifest" href="./manifest.webmanifest">'));
  const worker = readFileSync('dist/sw.js', 'utf8');
  assert.doesNotMatch(worker, /__VERSION__/);
  new Script(worker);
  const manifest = JSON.parse(readFileSync('dist/manifest.webmanifest', 'utf8'));
  for (const { src } of manifest.icons) assert.ok(existsSync('dist/' + src), src);
  assert.doesNotMatch(html, /<script[^>]+src=|<link rel="stylesheet"|type="module"/);
  const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map((match) => match[1]);
  assert.equal(scripts.length, 2);
  for (const script of scripts) new Script(script);
});
