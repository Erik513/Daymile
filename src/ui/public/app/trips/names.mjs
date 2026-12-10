/** What the trip files share: the names of trips, entries and categories, finding an entry, and changes that can be taken back. */
import { ENGLISH_NAMES } from '../../../../model/trips/defaults.mjs';
import { t } from '../core/i18n.mjs';
import { changeTrips } from './trips-store.mjs';
import { notifyUndo } from '../ui/dialogs.mjs';

export const JOURNEY_TITLES = () => ({ outbound: t('Outbound', 'Hinfahrt'), return: t('Return', 'Rückfahrt') });
export const LIST_TITLES = () => ({ todos: t('To-dos', 'To-dos'), shopping: t('Shopping', 'Einkauf'), packing: t('Packing list', 'Packliste') });

/** The name of a trip as shown: its destination, else "New trip". */
export const tripName = (trip) => trip.destination || t('New trip', 'Neue Reise');
/** Untouched suggestions and default categories are shown in the app's language. */
export const itemTitle = (item) => item.key ? t(ENGLISH_NAMES['item:' + item.key] ?? item.title, item.title) : item.title;
export const categoryName = (category) => category.key ? t(ENGLISH_NAMES['category:' + category.key] ?? category.name, category.name) : category.name;

/** The stored form of a trip from the snapshot, for undo. */
export const storedTrip = ({ progress, start, end, ...trip }) => structuredClone(trip);

/** Runs `command` and offers to take it back by putting the whole trip back as it was. */
export async function withUndo(trip, command, message) {
  const before = storedTrip(trip);
  if (!await changeTrips(command, true)) return;
  notifyUndo(message, () => changeTrips({ action: 'restoreTrip', trip: before }, true));
}

export function findItem(trip, list, id) {
  const lists = list === 'packing' ? trip.packing.map((category) => ({ category, items: category.items })) : [{ items: trip[list] }];
  for (const { category, items } of lists) {
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) return { item: items[index], category, items, index };
  }
  return null;
}
