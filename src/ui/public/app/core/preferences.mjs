/**
 * Device preferences: stored in this browser only (localStorage), applied instantly.
 * Workspace settings that must match across devices live in the planner instead.
 */
const STORAGE_KEY = 'daymile-preferences';

/** The blocks of Today, in the order they come with. */
export const TODAY_BLOCKS = Object.freeze(['summary', 'events', 'tasks', 'soon', 'trip', 'notes', 'training', 'household', 'goals']);

export const PREFERENCE_OPTIONS = Object.freeze({
  todaySummary: [true, false],
  todayEvents: [true, false],
  todaySoon: [true, false],
  todayTrip: [true, false],
  todayNotes: [true, false],
  todayTraining: [true, false],
  todayHousehold: [false, true],
  language: ['en', 'de'],
  theme: ['system', 'light', 'dark'],
  accent: ['blue', 'indigo', 'violet', 'teal', 'green', 'orange', 'rose', 'slate'],
  density: ['comfortable', 'compact'],
  startPage: ['today', 'tasks', 'routines', 'goals', 'fitness', 'notes'],
  weekStart: [1, 7],
  todayGoals: [0, 1, 2, 3, 4, 6],
  showUpcoming: [true, false],
  showCompletedToday: [true, false],
  sinkCompleted: [true, false],
  fitnessNeedSteps: [true, false],
  fitnessNeedWeight: [true, false],
  fitnessAlcohol: [false, true],
  celebrate: [true, false],
  vibrate: [true, false],
  welcomeSeen: [false, true],
  appBadge: [true, false],
  dailySummary: [true, false],
  backupReminder: [30, 14, 7, 0],
  shoppingTapTicks: [true, false],
  shoppingSuggestions: [true, false],
  shoppingWakeLock: [true, false],
  shoppingCartClosed: [true, false],
  pageTasks: [true, false],
  pageRoutines: [true, false],
  pageGoals: [true, false],
  pageEvents: [true, false],
  pageFitness: [true, false],
  pageHousehold: [true, false],
  pageTrips: [true, false],
  pageNotes: [true, false],
  navThird: ['household', 'notes', 'fitness', 'trips'],
  navFourth: ['notes', 'household', 'fitness', 'trips'],
  sortTasks: ['due', 'manual'],
  sortRoutines: ['due', 'manual'],
  sortGoals: ['due', 'manual']
});

const systemLanguage = () => /^de\b/i.test(navigator.language ?? '') ? 'de' : 'en';

function defaults() {
  return {
    language: systemLanguage(), theme: 'system', accent: 'blue', density: 'comfortable', startPage: 'today',
    weekStart: 1, todayGoals: 2, showUpcoming: true, showCompletedToday: true, sinkCompleted: true, fitnessNeedSteps: true, fitnessNeedWeight: true, fitnessAlcohol: false, celebrate: true, vibrate: true, welcomeSeen: false,
    appBadge: true, dailySummary: true, backupReminder: 30,
    todaySummary: true, todayEvents: true, todaySoon: true, todayTrip: true, todayNotes: true, todayTraining: true, todayHousehold: false, todayOrder: TODAY_BLOCKS,
    pageTasks: true, pageRoutines: true, pageGoals: true, pageEvents: true, pageFitness: false, pageHousehold: true, pageTrips: false, pageNotes: true,
    shoppingTapTicks: true, shoppingSuggestions: true, shoppingWakeLock: true, shoppingCartClosed: true,
    navThird: 'household', navFourth: 'notes',
    sortTasks: 'due', sortRoutines: 'due', sortGoals: 'due'
  };
}

function readStored() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored && typeof stored === 'object') return stored;
    // Preferences from Daymile versions before 2.0 were stored in separate keys.
    const legacy = {};
    const language = localStorage.getItem('daymile-language');
    const theme = localStorage.getItem('daymile-theme');
    if (language) legacy.language = language;
    if (theme) legacy.theme = theme;
    return legacy;
  } catch {
    return {};
  }
}

function sanitize(values) {
  const result = defaults();
  for (const [key, options] of Object.entries(PREFERENCE_OPTIONS)) {
    if (options.includes(values[key])) result[key] = values[key];
  }
  result.todayOrder = blockOrder(values.todayOrder);
  // The Plan area is always there, so it needs at least one list.
  if (!result.pageTasks && !result.pageRoutines && !result.pageGoals && !result.pageEvents) result.pageTasks = true;
  return result;
}

/** The stored order of the blocks of Today, without unknown ones; a block that is missing keeps its usual place. */
function blockOrder(stored) {
  const order = Array.isArray(stored) ? [...new Set(stored.filter((key) => TODAY_BLOCKS.includes(key)))] : [];
  for (const [index, key] of TODAY_BLOCKS.entries()) if (!order.includes(key)) order.splice(index, 0, key);
  return order;
}

const listeners = new Set();
let current = sanitize(readStored());

export const preferences = () => current;

export function setPreference(key, value) {
  if (!PREFERENCE_OPTIONS[key]?.includes(value)) return;
  store(key, value);
}

/** Moves a block of Today one place up (-1) or down (1). */
export function moveTodayBlock(block, direction) {
  const order = [...current.todayOrder];
  const from = order.indexOf(block);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= order.length) return;
  [order[from], order[to]] = [order[to], order[from]];
  store('todayOrder', order);
}

function store(key, value) {
  current = { ...current, [key]: value };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch { /* Continue without persistence. */ }
  for (const listener of listeners) listener(current, key);
}

/** Takes over the settings of a backup; what it does not know or got wrong stays at the default. */
export function restorePreferences(values) {
  current = sanitize(values);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch { /* Continue without persistence. */ }
  for (const listener of listeners) listener(current, null);
}

export function resetPreferences() {
  current = defaults();
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* Continue without persistence. */ }
  for (const listener of listeners) listener(current, null);
}

export const onPreferenceChange = (listener) => listeners.add(listener);

const darkScheme = matchMedia('(prefers-color-scheme: dark)');

/** Applies theme, accent and density to the document root. */
export function applyAppearance() {
  const root = document.documentElement;
  const dark = current.theme === 'dark' || (current.theme === 'system' && darkScheme.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = current.accent;
  root.dataset.density = current.density;
  // How many marks a day can carry (alcohol only when switched on); the mark columns are this many slots wide.
  root.style.setProperty('--marks', current.fitnessAlcohol ? '3' : '2');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--surface-sunken').trim();
}

darkScheme.addEventListener('change', () => { if (current.theme === 'system') applyAppearance(); });
