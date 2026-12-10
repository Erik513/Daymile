/** The built-in example entries: whether some are still there, and removing them (from the settings or the welcome card). */
import { confirmAction } from '../ui/dialogs.mjs';
import { changeHousehold, household } from '../household/household-store.mjs';
import { t } from '../core/i18n.mjs';
import { change, store } from '../core/store.mjs';

export const plannerExamples = () => Boolean(store.data) && ['tasks', 'routines', 'goals', 'events'].some((list) => (store.data[list] ?? []).some((entry) => entry.sample));
const householdExamples = () => Boolean(household.data?.articles.some((article) => article.sample));
export const hasExamples = () => plannerExamples() || householdExamples();

export function removeExamples() {
  confirmAction({
    apply: async () => {
      if (plannerExamples() && !await change({ action: 'clearExamples' })) return false;
      if (householdExamples()) await changeHousehold({ action: 'clearExamples' }, true);
      return true;
    },
    title: t('Remove examples?', 'Beispiele entfernen?'),
    text: t('Daymile removes the built-in examples. Your own entries and edited examples are kept.',
      'Daymile löscht die mitgelieferten Beispiele. Eigene und bearbeitete Einträge bleiben erhalten.'),
    done: t('Examples removed', 'Beispiele entfernt')
  });
}
