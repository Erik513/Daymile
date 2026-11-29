/** Two-language UI text. Strings are written inline as `t(english, german)`. */
import { preferences } from './preferences.mjs';

export const language = () => preferences().language;
export const locale = () => language() === 'de' ? 'de-DE' : 'en-US';
export const t = (english, german) => language() === 'de' ? german : english;

/** Translates static markup: `data-de` (text) and `data-de-aria` (aria-label). English is the markup default. */
const originals = new WeakMap();
export function translateStatic(root = document) {
  for (const element of root.querySelectorAll('[data-de], [data-de-aria]')) {
    if (!originals.has(element)) {
      originals.set(element, { text: element.textContent, label: element.getAttribute('aria-label') });
    }
    const { text, label } = originals.get(element);
    if (element.dataset.de) element.textContent = t(text, element.dataset.de);
    if (element.dataset.deAria) element.setAttribute('aria-label', t(label, element.dataset.deAria));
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
