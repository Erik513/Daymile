/** The areas of the app: which pages there are, what they are called, which are switched on and what the view remembers. */
import { t } from '../core/i18n.mjs';
import { preferences } from '../core/preferences.mjs';
import { remember, remembered } from '../core/remember.mjs';
import { HOUSEHOLD_PAGES, householdInfo } from '../household/household.mjs';
import { TRIP_PAGES, tripsInfo } from '../trips/trips.mjs';

const PAGES = ['today', 'tasks', 'routines', 'goals', 'events', 'fitness', 'shopping', 'stock', 'notes', ...TRIP_PAGES];
/** Preference that switches an area on or off (Today is always shown). */
export const PAGE_PREFERENCE = { tasks: 'pageTasks', routines: 'pageRoutines', goals: 'pageGoals', events: 'pageEvents', fitness: 'pageFitness', shopping: 'pageHousehold', stock: 'pageHousehold', notes: 'pageNotes', trips: 'pageTrips', 'trip-lists': 'pageTrips', 'trip-packing': 'pageTrips' };
export const visiblePages = () => PAGES.filter((key) => !PAGE_PREFERENCE[key] || preferences()[PAGE_PREFERENCE[key]]);
/** Phones show this many areas in the bottom bar; the rest goes into "More". */
export const BOTTOM_BAR_SLOTS = 5;
/** The pages that make up the Plan area, in the order of its switch. */
export const PLAN_PAGES = ['tasks', 'routines', 'goals', 'events'];
/** The areas that can be switched off, in their usual order. */
export const OPTIONAL_AREAS = ['household', 'notes', 'fitness', 'trips'];
export const AREA_PREFERENCE = { household: 'pageHousehold', notes: 'pageNotes', fitness: 'pageFitness', trips: 'pageTrips' };
/** The areas switched on, in the order of the navigation: the chosen third and fourth place first. */
export const optionalAreas = () => {
  const { navThird, navFourth } = preferences();
  return [...new Set([navThird, navFourth, ...OPTIONAL_AREAS])].filter((area) => preferences()[AREA_PREFERENCE[area]]);
};
/** The areas of the navigation: Today and Plan (the lists) are always first. `plan` leads to the list used last. */
export const navigationAreas = () => ['today', 'plan', ...optionalAreas()];
/** The page a navigation area opens, and the area a page belongs to. */
export const areaTarget = (area) => area === 'plan' ? (visiblePages().includes(view.lastPlan) ? view.lastPlan : visiblePages().find((key) => PLAN_PAGES.includes(key))) :
  area === 'household' ? (HOUSEHOLD_PAGES.includes(view.lastHousehold) ? view.lastHousehold : HOUSEHOLD_PAGES[0]) :
  area === 'trips' ? (TRIP_PAGES.includes(view.lastTrip) ? view.lastTrip : TRIP_PAGES[0]) : area;
export const areaOf = (page) => PLAN_PAGES.includes(page) ? 'plan' : HOUSEHOLD_PAGES.includes(page) ? 'household' : TRIP_PAGES.includes(page) ? 'trips' : page;

export function pageInfo(key) {
  return {
    today: { icon: 'today', title: t('Today', 'Heute'),
      description: t('Everything due on this planner day.', 'Alles, was an diesem Planertag ansteht.') },
    plan: { icon: 'list', title: t('Plan', 'Planen'),
      description: t('Tasks, routines, goals and events.', 'Aufgaben, Routinen, Ziele und Termine.') },
    tasks: { icon: 'task', title: t('Tasks', 'Aufgaben'),
      description: t('One-time to-dos and their deadlines.', 'Einmalige To-dos und ihre Fälligkeiten.') },
    routines: { icon: 'routine', title: t('Routines', 'Routinen'),
      description: t('Habits and chores that repeat on your schedule.', 'Gewohnheiten und Aufgaben im eigenen Rhythmus.') },
    goals: { icon: 'goal', title: t('Goals', 'Ziele'),
      description: t('Long-term targets and your progress toward them.', 'Langfristige Ziele und dein Fortschritt.') },
    events: { icon: 'event', title: t('Events', 'Termine'),
      description: t('Appointments, birthdays and everything with a fixed date.', 'Verabredungen, Geburtstage und alles mit festem Datum.') },
    fitness: { icon: 'dumbbell', title: t('Fitness', 'Fitness'),
      description: t('Training plans, body weight and goals from your workouts.', 'Trainingspläne, Körpergewicht und Ziele aus deinem Training.') },
    household: householdInfo(),
    notes: { icon: 'note', title: t('Notes', 'Notizen'),
      description: t('Texts and checklists, sorted into folders.', 'Texte und Häkchenlisten, nach Ordnern sortiert.') },
    shopping: { icon: 'cart', title: t('Shopping list', 'Einkaufsliste'),
      description: t('What to buy next, sorted by the sections of the shop.', 'Was du als Nächstes kaufen willst, nach Ladenbereichen sortiert.') },
    stock: { icon: 'box', title: t('Stock', 'Vorrat'),
      description: t('What is at home, by storage location.', 'Was zu Hause ist, nach Lagerort.') },
    trips: tripsInfo(),
    'trip-lists': { icon: 'task', title: t('Trip lists', 'Reiselisten'),
      description: t('What to do and to buy before the trip.', 'Was vor der Reise zu tun und zu kaufen ist.') },
    'trip-packing': { icon: 'suitcase', title: t('Packing list', 'Packliste'),
      description: t('What goes into the suitcase, by category.', 'Was in den Koffer kommt, nach Kategorien.') }
  }[key];
}

/** UI-only view state (not persisted). */
export const view = {
  todayMode: remembered('todayMode', 'day'),
  fitnessTab: remembered('fitnessTab', 'today'),
  /** The list of the Plan area opened last (the Plan entry of the navigation leads there). */
  lastPlan: remembered('lastPlan', 'tasks'),
  /** The household page opened last (shopping list or stock). */
  lastHousehold: remembered('lastHousehold', 'shopping'),
  /** The trip page opened last (trip, lists or packing). */
  lastTrip: remembered('lastTrip', 'trips'),
  taskFilter: remembered('taskFilter', 'open'),
  categoryFilter: remembered('categoryFilter', ''),
  importantOnly: remembered('importantOnly', false),
  search: '',
  /** Weeks back shown in the weekly review (0 = this week). */
  reviewOffset: 0,
  pastBack: 1,
  expanded: remembered('expanded', undefined),
  /** Folded sections on Today the user opened; they stay open when the page re-renders and after a reload. */
  openSections: new Set(remembered('openSections', []))
};

/** Keeps the view state for the next visit (called after every render). */
export function saveView() {
  // Catching up is done and left: the next visit starts on today again.
  remember('todayMode', view.todayMode === 'past' ? 'day' : view.todayMode);
  remember('fitnessTab', view.fitnessTab);
  remember('lastPlan', view.lastPlan);
  remember('lastHousehold', view.lastHousehold);
  remember('lastTrip', view.lastTrip);
  remember('taskFilter', view.taskFilter);
  remember('categoryFilter', view.categoryFilter);
  remember('importantOnly', view.importantOnly);
  remember('expanded', view.expanded ?? null);
  remember('openSections', [...view.openSections]);
}
