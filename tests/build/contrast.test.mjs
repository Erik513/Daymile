/**
 * Text on the coloured controls must stay readable (WCAG contrast of at least 4.5:1) in the light and the dark theme.
 * The colours come from the stylesheet itself, so changing a token cannot silently make a button unreadable.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const styles = new URL('../../src/ui/public/styles/', import.meta.url);
const css = readdirSync(styles).map((name) => readFileSync(new URL(name, styles), 'utf8')).join('\n');

function tokens(selector) {
  const start = css.indexOf(selector + ' {');
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map(([, name, value]) => [name, value]));
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

// The text on filled green, amber and red controls is the token --on-solid, on accent controls --on-accent.
const themes = [
  { name: 'light', tokens: { ...tokens(':root') } },
  { name: 'dark', tokens: { ...tokens(':root'), ...tokens(':root[data-theme="dark"]') } }
];

for (const { name, tokens: values } of themes) {
  test('filled controls are readable in the ' + name + ' theme', () => {
    for (const color of ['green', 'amber', 'red']) {
      const ratio = contrast(values['on-solid'], values[color]);
      assert.ok(ratio >= 4.5, color + ' with ' + values['on-solid'] + ' has a contrast of only ' + ratio.toFixed(2));
    }
    const onAccent = contrast(values['on-accent'], values.accent);
    assert.ok(onAccent >= 4.5, 'accent text has a contrast of only ' + onAccent.toFixed(2));
  });
}

test('text on a filled control takes its colour from the theme', () => {
  const filled = [...css.matchAll(/[^{}]*\{[^{}]*background(?:-color)?: var\(--(?:green|amber|red|mark-color[^;]*)\)[^{}]*\}/g)];
  assert.ok(filled.length > 5);
  for (const [rule] of filled) assert.doesNotMatch(rule, /[^-]color: #/, 'fixed text colour on a filled control: ' + rule.trim());
});
