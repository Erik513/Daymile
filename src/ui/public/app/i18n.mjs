/** Two-language UI text. Strings are written inline as `t(english, german)`. */
import { preferences } from './preferences.mjs';

export const language = () => preferences().language;
export const locale = () => language() === 'de' ? 'de-DE' : 'en-US';
export const t = (english, german) => language() === 'de' ? german : english;

/** Translates static markup: `data-de` (text), `data-de-aria` (aria-label), `data-de-title` and `data-de-placeholder`. English is the markup default. */
const originals = new WeakMap();
const ATTRIBUTES = [['deAria', 'aria-label'], ['deTitle', 'title'], ['dePlaceholder', 'placeholder']];
export function translateStatic(root = document) {
  for (const element of root.querySelectorAll('[data-de], [data-de-aria], [data-de-title], [data-de-placeholder]')) {
    if (!originals.has(element)) {
      originals.set(element, { text: element.textContent, ...Object.fromEntries(ATTRIBUTES.map(([, name]) => [name, element.getAttribute(name)])) });
    }
    const original = originals.get(element);
    if (element.dataset.de) element.textContent = t(original.text, element.dataset.de);
    for (const [key, name] of ATTRIBUTES) if (element.dataset[key]) element.setAttribute(name, t(original[name], element.dataset[key]));
  }
  document.documentElement.lang = language();
}

/** English display text for the built-in German examples, while they are unedited copies. */
const exampleEnglish = {
  'Wochenplanung vorbereiten': 'Plan the week',
  'Termine und Prioritäten durchgehen': 'Review appointments and priorities',
  'Rechnung prüfen': 'Review the bill',
  'Ideen für Dezember sammeln': 'Collect ideas for December',
  'Schreibtisch aufräumen': 'Tidy the desk',
  'Termin beim Fahrradservice vereinbaren': 'Book a bike service',
  '10 Minuten lesen': 'Read for 10 minutes',
  'Spazieren gehen': 'Go for a walk',
  'Pflanzen gießen': 'Water the plants',
  'Wochenrückblick schreiben': 'Write a weekly review',
  '12 Bücher lesen': 'Read 12 books',
  '100 km spazieren': 'Walk 100 km',
  'Bücher': 'books'
};

export function displayEntry(entry) {
  if ((!entry?.sample && !entry?.sampleCopy) || language() === 'de') return entry;
  const english = (value) => exampleEnglish[value] ?? value;
  return { ...entry, title: english(entry.title), notes: english(entry.notes), unit: english(entry.unit) };
}
