/** The sections General, Today, Fitness, Household and Trips. */
import { flag, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { PREFERENCE_OPTIONS, preferences } from '../core/preferences.mjs';
import { store } from '../core/store.mjs';
import { toggle } from '../ui/blocks.mjs';
import { household } from '../household/household-store.mjs';
import { basicsState } from '../household/household-stock.mjs';
import { pageInfo, visiblePages } from '../shell/areas.mjs';
import { appBadgeSupported } from '../planner/reminders.mjs';
import { navigationGroup, preferenceSegments, preferenceSelect, preferenceSwitch, settingRow, settingsGroup } from './parts.mjs';

export function generalPanel() {
  const pages = Object.fromEntries(visiblePages().map((key) => [key, pageInfo(key).title]));
  const accents = PREFERENCE_OPTIONS.accent.map((accent) => html`<button type="button" class="swatch" role="radio" data-preference="accent" data-value="${accent}" data-accent="${accent}" aria-checked="${preferences().accent === accent}" aria-label="${accent}" title="${accent}"></button>`).join('');
  return settingsGroup('basics', t('Language and start', 'Sprache und Start'),
    settingRow(t('Language', 'Sprache'), '', preferenceSelect('language', { en: 'English', de: 'Deutsch' }), 'pref-language') +
    settingRow(t('Start page', 'Startseite'), t('The page Daymile opens with.', 'Die Seite, mit der Daymile startet.'),
      preferenceSelect('startPage', pages), 'pref-startPage') +
    settingRow(t('First day of the week', 'Erster Wochentag'), '',
      preferenceSegments('weekStart', { 1: t('Monday', 'Montag'), 7: t('Sunday', 'Sonntag') })), { first: true }) +
    navigationGroup() +
    settingsGroup('app', t('App', 'App'),
      settingRow(t('Refresh', 'Aktualisieren'), t('Loads the newest version and data; pulling the page down does the same.', 'Lädt die neueste Version und Daten; die Seite nach unten ziehen tut dasselbe.'),
        html`<button type="button" class="button secondary" data-header-button="reload-button">${t('Refresh', 'Aktualisieren')}</button>`) +
      (document.querySelector('#install-button').hidden ? '' : settingRow(t('Install', 'Installieren'), t('Daymile as an app on this device.', 'Daymile als App auf diesem Gerät.'),
        html`<button type="button" class="button secondary" data-header-button="install-button">${t('Install', 'Installieren')}</button>`))) +
    settingsGroup('appearance', t('Appearance', 'Darstellung'),
      settingRow(t('Theme', 'Farbschema'), '', preferenceSegments('theme', { system: t('System', 'System'), light: t('Light', 'Hell'), dark: t('Dark', 'Dunkel') })) +
      settingRow(t('Accent color', 'Akzentfarbe'), '', html`<div class="swatches" role="radiogroup">${raw(accents)}</div>`) +
      settingRow(t('Density', 'Dichte'), t('Compact shows more entries at once.', 'Kompakt zeigt mehr Einträge auf einmal.'),
        preferenceSegments('density', { comfortable: t('Comfortable', 'Bequem'), compact: t('Compact', 'Kompakt') })));
}

/** The switch that shows or hides an area (its pages and its link in the navigation). */
const areaSwitch = (key, preference) => settingRow(t('Show this area', 'Bereich anzeigen'), pageInfo(key).description, preferenceSwitch(preference));

/** The blocks of Today: switch each on or off and move it up or down. */
function blockRows() {
  const names = {
    summary: t('Summary of the day', 'Tagesüberblick'), events: t('Events', 'Termine'), tasks: t('Do today', 'Heute erledigen'),
    soon: t('Due soon and later', 'Bald fällig und später'), trip: t('Upcoming trip', 'Nächste Reise'), notes: t('Note reminders', 'Notiz-Erinnerungen'),
    training: t('Training', 'Training'), household: t('Shopping list', 'Einkaufsliste'), goals: t('Goals', 'Ziele')
  };
  // A block of an area that is switched off has nothing to show.
  const area = { trip: 'pageTrips', notes: 'pageNotes', training: 'pageFitness', household: 'pageHousehold', goals: 'pageGoals' };
  const prefs = preferences();
  const keys = prefs.todayOrder.filter((key) => !area[key] || prefs[area[key]]);
  const move = (key, direction, label, symbol, disabled) => html`<button type="button" class="icon-button" data-today-move="${direction}" data-block="${key}" aria-label="${label + ': ' + names[key]}" title="${label}"${flag('disabled', disabled)}>${raw(icon(symbol))}</button>`;
  const on = (key) => key === 'tasks' || (key === 'goals' ? prefs.todayGoals > 0 : prefs['today' + key[0].toUpperCase() + key.slice(1)]);
  return '<ul class="block-list">' + keys.map((key, index) => html`<li><span class="category-name">${names[key]}</span>
      ${raw(move(key, -1, t('Move up', 'Nach oben'), 'up', index === 0) + move(key, 1, t('Move down', 'Nach unten'), 'down', index === keys.length - 1))}
      ${raw(toggle({ attributes: html`data-today-block="${key}"` + (key === 'tasks' ? ' disabled' : ''), checked: on(key), hidden: names[key] }))}</li>`).join('') + '</ul>';
}

export function todayPanel() {
  return settingsGroup('page', t('Today page', 'Seite „Heute“'),
      (preferences().todayGoals ? settingRow(t('Number of goals', 'Anzahl Ziele'), '',
        preferenceSelect('todayGoals', { 1: '1', 2: '2', 3: '3', 4: '4', 6: '6' }), 'pref-todayGoals') : '') +
      settingRow(t('Show “Up next”', '„Als Nächstes“ anzeigen'), t('Preview the next upcoming routine.', 'Zeigt die nächste anstehende Routine.'),
        preferenceSwitch('showUpcoming')) +
      settingRow(t('Show completed entries', 'Erledigte Einträge anzeigen'), t('Finished entries stay visible in “Do today”.', 'Erledigtes bleibt in „Heute erledigen“ sichtbar.'),
        preferenceSwitch('showCompletedToday')) +
      settingRow(t('Move finished entries down', 'Erledigtes nach unten'), t('Ticked entries slide below the open ones; off: they stay where they are.', 'Abgehaktes rutscht unter das Offene; aus: es bleibt an seinem Platz.'),
        preferenceSwitch('sinkCompleted', !preferences().showCompletedToday)) +
      settingRow(t('Celebrate a finished day', 'Erledigten Tag feiern'), t('Confetti when everything for today is done.', 'Konfetti, wenn alles für heute erledigt ist.'),
        preferenceSwitch('celebrate')), { first: true }) +
    settingsGroup('blocks', t('What Today shows', 'Was „Heute“ zeigt'), blockRows()) +
    settingsGroup('reminders', t('Reminders', 'Erinnerungen'),
      settingRow(t('Daily summary', 'Tagesübersicht'), t('A short overview the first time you open Daymile each day.', 'Eine kurze Übersicht, wenn du Daymile am Tag zum ersten Mal öffnest.'),
        preferenceSwitch('dailySummary')) +
      settingRow(t('Counter on the app icon', 'Zähler auf dem App-Symbol'), appBadgeSupported() ?
        t('Shows how many entries are left for today on the installed app.', 'Zeigt auf der installierten App, wie viel heute noch offen ist.') :
        t('Not supported by this browser.', 'Wird von diesem Browser nicht unterstützt.'), preferenceSwitch('appBadge')) +
      html`<p class="hint reminder-note">${t('Notifications at a set time need a server and will follow later.', 'Benachrichtigungen zu einer festen Uhrzeit brauchen einen Server und kommen später.')}</p>`);
}

export function fitnessPanel() {
  const dayEnd = store.data ? html`<form autocomplete="off" id="fitness-settings" class="stack">
    ${raw(settingRow(t('Fitness day ends', 'Fitness-Tag endet'), t('When weight, steps and marks count for the next day. Step counters start again at midnight.', 'Ab wann Körpergewicht, Schritte und Markierungen zum nächsten Tag zählen. Schrittzähler beginnen um Mitternacht neu.'),
      html`<select id="setting-fitnessDayEnd" name="fitnessDayEnd"><option value="midnight"${flag('selected', store.data.fitnessDayEnd !== 'planner')}>${t('At midnight', 'Um Mitternacht')}</option><option value="planner"${flag('selected', store.data.fitnessDayEnd === 'planner')}>${t('With the planner day', 'Mit dem Planertag')} (${store.data.dayStart})</option></select>`, 'setting-fitnessDayEnd'))}
    <p class="form-status" role="status" hidden></p></form>` : '';
  return areaSwitch('fitness', 'pageFitness') +
    settingsGroup('daily', t('Every day', 'Jeden Tag'),
      html`<p class="hint">${t('What you want to enter every day. A missing one shows as a number on Fitness in the navigation.', 'Was du jeden Tag eintragen willst. Fehlt etwas, zeigt Fitness in der Navigation eine Zahl.')}</p>` +
      settingRow(t('Steps required', 'Schritte sind Pflicht'), '', preferenceSwitch('fitnessNeedSteps')) +
      settingRow(t('Weight required', 'Körpergewicht ist Pflicht'), '', preferenceSwitch('fitnessNeedWeight')) +
      dayEnd, { first: true }) +
    settingsGroup('marks', t('Marks', 'Markierungen'),
      settingRow(t('Track alcohol', 'Alkohol erfassen'), t('Mark days with alcohol and see them in the statistics. Off: the mark and its figures are hidden; marks already set are kept.', 'Tage mit Alkohol markieren und in der Statistik sehen. Aus: Die Markierung und ihre Zahlen sind ausgeblendet; bereits gesetzte bleiben gespeichert.'),
        preferenceSwitch('fitnessAlcohol')));
}

/** People, categories, storage locations, households (each in its own window) and the basic stock. */
function manageRows() {
  const data = household.data;
  if (!data) return '';
  const row = (section, title, text) => settingRow(title, text, html`<button type="button" class="button secondary" data-open-household="${section}" aria-label="${t('Edit ', 'Bearbeiten: ') + title}">${t('Edit', 'Bearbeiten')}</button>`);
  const { unused, missing } = basicsState(data);
  const basics = html`<div class="settings-buttons">${raw(missing ? html`<button type="button" class="button secondary" data-basics="stock-add-basics">${t('Add', 'Ergänzen')}</button>` : '')}${raw(unused ?
    html`<button type="button" class="button secondary" data-basics="stock-remove-unused">${t('Remove unused', 'Ungenutzte entfernen')} (${unused})</button>` : '')}</div>`;
  return row('categories', t('Categories', 'Kategorien'), t('In the order of your shop.', 'In der Reihenfolge deines Ladens.')) +
    row('locations', t('Storage locations', 'Lagerorte'), t('Where things are kept at home.', 'Wo zu Hause etwas liegt.')) +
    row('people', t('People', 'Personen'), t('Who things are for.', 'Für wen Dinge sind.')) +
    row('households', t('Households', 'Haushalte'), t('Switch, rename or add one, e.g. a holiday flat.', 'Wechseln, umbenennen oder anlegen, z. B. eine Ferienwohnung.')) +
    settingRow(t('Basic stock', 'Grundausstattung'), t('The usual articles of a household.', 'Die üblichen Artikel eines Haushalts.'), basics);
}

export function householdPanel() {
  return areaSwitch('household', 'pageHousehold') +
    settingsGroup('manage', t('Manage', 'Verwalten'), manageRows(), { first: true }) +
    settingsGroup('shopping', t('Shopping list', 'Einkaufsliste'),
      settingRow(t('Tap ticks off', 'Antippen hakt ab'), t('A tap on an entry puts it in the cart; off: it opens the entry.', 'Ein Tipp auf einen Eintrag legt ihn in den Wagen; aus: er öffnet den Eintrag.'),
        preferenceSwitch('shoppingTapTicks')) +
      settingRow(t('Suggestions', 'Vorschläge'), t('Known and often bought articles while you type.', 'Bekannte und oft gekaufte Artikel beim Tippen.'),
        preferenceSwitch('shoppingSuggestions')) +
      settingRow(t('Keep the screen on', 'Bildschirm wach halten'), t('While the list is open and something is still to buy.', 'Solange die Liste offen ist und noch etwas zu kaufen ist.'),
        preferenceSwitch('shoppingWakeLock')) +
      settingRow(t('Fold the cart', '„Im Wagen“ eingeklappt'), t('Ticked entries stay out of the way.', 'Abgehaktes ist aus dem Weg.'),
        preferenceSwitch('shoppingCartClosed')));
}

export const notesPanel = () => areaSwitch('notes', 'pageNotes') +
  settingRow(t('Folders', 'Ordner'), t('Add, rename or delete the folders of your notes.', 'Ordner deiner Notizen anlegen, umbenennen oder löschen.'),
    html`<button type="button" class="button secondary" data-open-note-folders>${raw(icon('list'))}${t('Open', 'Öffnen')}</button>`);

export const tripsPanel = () => areaSwitch('trips', 'pageTrips') +
  settingRow(t('Your trips', 'Deine Reisen'), t('Open another trip, plan a new one or delete one.', 'Eine andere Reise öffnen, eine neue anlegen oder eine löschen.'),
    html`<button type="button" class="button secondary" data-open-trips>${raw(icon('trip'))}${t('Open', 'Öffnen')}</button>`);
