/**
 * Text on the coloured controls must stay readable (WCAG contrast of at least 4.5:1) in the light and the dark theme.
 * The colours come from the stylesheet itself, so changing a token cannot silently make a button unreadable.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/ui/public/styles.css', import.meta.url), 'utf8');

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

// The text colour that the stylesheet puts on filled green, amber, red and accent controls in each theme.
const themes = [
  { name: 'light', tokens: { ...tokens(':root') }, text: '#ffffff' },
  { name: 'dark', tokens: { ...tokens(':root'), ...tokens(':root[data-theme="dark"]') }, text: '#101214' }
];

for (const { name, tokens: values, text } of themes) {
  test('filled controls are readable in the ' + name + ' theme', () => {
    for (const color of ['green', 'amber', 'red']) {
      const ratio = contrast(text, values[color]);
      assert.ok(ratio >= 4.5, color + ' with ' + text + ' has a contrast of only ' + ratio.toFixed(2));
    }
    const onAccent = contrast(values['on-accent'], values.accent);
    assert.ok(onAccent >= 4.5, 'accent text has a contrast of only ' + onAccent.toFixed(2));
  });
}

test('the dark theme gives every filled green, amber and red control dark text', () => {
  for (const selector of ['.overlay-toggle[aria-pressed="true"]', '.mark-chip[aria-pressed="true"]', '.mark-toggle:has(input:checked)', '.button.danger-fill',
    '.check.is-done .check-box', '.toast[data-tone="error"]', '.today-hero[data-state="done"] .hero-count', '.goal-station[data-state="reached"] .goal-dot']) {
    assert.ok(css.includes('[data-theme="dark"] ' + selector), 'no dark text rule for ' + selector);
  }
  assert.match(css, /\[data-theme="dark"\] \.button\.danger-fill[^{]*\{ color: #101214; \}/);
});
