/** Before a fitness file is chosen: what it has to look like, with an example; afterwards: what could not be read. */
import { html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { confirmAction } from '../ui/dialogs.mjs';
import { downloadTextFile } from '../ui/download.mjs';

const EXAMPLE = '\uFEFFDatum;Gewicht;Trainiert;Alkohol;Krank;Schritte\r\n2026-12-01;82,4;x;;;8500\r\n2026-12-02;82,1;;x;;6100\r\n2026-12-03;;xx;;;\r\n';

const reasons = () => ({
  date: t('no date that can be read', 'kein lesbares Datum'),
  future: t('the date is in the future', 'Datum liegt in der Zukunft'),
  weight: t('no weight between 10 and 700', 'kein Gewicht zwischen 10 und 700'),
  steps: t('the steps are not a whole number', 'Schritte sind keine ganze Zahl')
});

/** The lines that are not taken (the first five, with the reason) and the columns that are not read; '' when all is fine. */
export function importNotes({ problems = [], ignored = [], unknownHeader }) {
  const lines = problems.slice(0, 5).map((each) => html`<li><strong>${t('Line', 'Zeile') + ' ' + each.line}:</strong> ${reasons()[each.reason]} <code>${each.text}</code></li>`).join('');
  const notes = [
    unknownHeader ? t('The column names are not known; only the date and the weight of each line are read.', 'Die Spaltennamen sind unbekannt; je Zeile werden nur Datum und Gewicht gelesen.') : '',
    ignored.length ? t('Columns that are not read: ', 'Nicht gelesene Spalten: ') + ignored.join(', ') : '',
    problems.length > 5 ? t('and ' + (problems.length - 5) + ' more lines', 'und ' + (problems.length - 5) + ' weitere Zeilen') : ''
  ].filter(Boolean).map((note) => html`<p class="hint">${note}</p>`).join('');
  return lines || notes ? html`<div class="import-notes">${raw(lines ? '<ul>' + lines + '</ul>' : '')}${raw(notes)}</div>` : '';
}

const rules = () => html`<div class="import-notes">
  <p class="hint">${t('One line per day, the column names in the first line. Separate with ; a comma or a tab. Empty fields are fine.', 'Eine Zeile pro Tag, in der ersten Zeile die Spaltennamen. Getrennt durch ; Komma oder Tab. Leere Felder sind in Ordnung.')}</p>
  <dl>
    <dt>Datum</dt><dd>${t('required: 2026-12-01 or 01.12.2026', 'Pflicht: 2026-12-01 oder 01.12.2026')}</dd>
    <dt>Gewicht</dt><dd>${t('in kg: 82,4 or 82.4', 'in kg: 82,4 oder 82.4')}</dd>
    <dt>Schritte</dt><dd>8500 ${t('or', 'oder')} 8.500</dd>
    <dt>Trainiert</dt><dd>${t('x, xx for two, or a number', 'x, xx für zweimal, oder eine Zahl')}</dd>
    <dt>Alkohol, Krank</dt><dd>${t('x, 1 or yes', 'x, 1 oder ja')}</dd>
  </dl>
  <p class="hint">${t('English names work too (Date, Weight, Steps …). Without column names each line needs a date and a weight.', 'Englische Namen gehen auch (Date, Weight, Steps …). Ohne Spaltennamen braucht jede Zeile Datum und Gewicht.')}</p>
  <button type="button" class="button secondary small" data-example-csv>${raw(icon('download'))}${t('Example file', 'Beispieldatei')}</button></div>`;

/** Opens the rules; `read` (the result of a file with nothing to take) is shown with them. */
export function askForWeightFile(read) {
  const wrong = read ? importNotes(read) : '';
  confirmAction({
    title: read ? t('Nothing found to import', 'Nichts zum Importieren gefunden') : t('Import fitness data', 'Fitness-Daten importieren'),
    text: read ? t('This is how the file has to look.', 'So muss die Datei aussehen.') : t('A CSV or text file, e.g. from a spreadsheet.', 'Eine CSV- oder Textdatei, z. B. aus einer Tabelle.'),
    option: wrong + rules(),
    confirmLabel: t('Choose file', 'Datei wählen'),
    adds: true,
    apply: async () => { document.querySelector('#weight-import-file').click(); return true; }
  });
}

document.addEventListener('click', (event) => {
  if (event.target.closest?.('[data-example-csv]')) downloadTextFile('daymile-beispiel.csv', EXAMPLE, 'text/csv;charset=utf-8');
});
