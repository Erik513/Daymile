/**
 * Built-in example entries for a new workspace. They are stored in German;
 * the UI shows English titles for untouched examples (see `ui/public/i18n.mjs`).
 */
import { newId } from '../shared/ids.mjs';
import { addDays } from '../shared/calendar.mjs';

export function exampleContent(today) {
  const sample = (fields) => ({ id: newId(), sample: true, notes: '', ...fields });
  const task = (title, date, completedOn = null, notes = '') => sample({ title, date, notes, completedOn });
  const routine = (title, start, every, unit, lastDone = null) => sample({ title, start, every, unit, lastDone });
  return {
    categories: [],
    tasks: [
      task('Wochenplanung vorbereiten', today, null, 'Termine und Prioritäten durchgehen'),
      task('Rechnung prüfen', today),
      task('Ideen für Dezember sammeln', today),
      task('Schreibtisch aufräumen', today, today),
      task('Termin beim Fahrradservice vereinbaren', addDays(today, 2))
    ],
    routines: [
      routine('10 Minuten lesen', today, 1, 'days', today),
      routine('Spazieren gehen', today, 1, 'days'),
      routine('Pflanzen gießen', today, 2, 'weeks'),
      routine('Wochenrückblick schreiben', addDays(today, 3), 1, 'weeks')
    ],
    goals: [
      sample({ title: '12 Bücher lesen', date: '', target: 12, progress: 5, unit: 'Bücher' }),
      sample({ title: '100 km spazieren', date: '', target: 100, progress: 32, unit: 'km' })
    ]
  };
}

/** An edited example keeps its English display text but is no longer removed with the examples. */
export function adoptExample(entry) {
  if (!entry.sample) return;
  entry.sampleCopy = true;
  delete entry.sample;
}
