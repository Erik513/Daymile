/**
 * Household service: the entry point for the shopping list and the stock.
 *
 * It works like the planner service: it loads the household document from a
 * repository (creating a new one with the default categories and locations),
 * applies commands with optimistic concurrency (retrying on revision conflicts)
 * and returns UI snapshots.
 */
import { conflict } from '../errors.mjs';
import { applyHouseholdChange } from './commands.mjs';
import { newHousehold, updateDefaults } from './defaults.mjs';
import { addBasics, moveBasicsToNewGroups } from './basics.mjs';
import { withExamples } from './examples.mjs';
import { saveWithRetry } from '../retry.mjs';
import { buildHouseholdSnapshot } from './snapshot.mjs';

/**
 * @param {import('../../data/repository.mjs').WorkspaceRepository} repository  Stores the household document.
 * @param {() => Date} now
 * @param {{ examples?: boolean, basics?: boolean, name?: string }} options  A new household starts with
 *   example articles (`examples`) or with the basic stock (`basics`), and is called `name`.
 */
export function householdService(repository, now = () => new Date(), { examples = false, basics = false, name } = {}) {
  function create() {
    const stamp = now().toISOString();
    const household = examples ? withExamples(newHousehold(name), stamp) : newHousehold(name);
    if (basics) addBasics(household, stamp);
    return household;
  }

  async function load(userId) {
    const household = await repository.find(userId);
    if (household) {
      // Defaults that came later (e.g. the kitchen) are added once; if another tab saved first, read again.
      if (!updateDefaults(household.content)) return household;
      moveBasicsToNewGroups(household.content);
      if (await repository.update(userId, household.revision, household.content)) return { ...household, revision: household.revision + 1 };
      return repository.find(userId);
    }
    await repository.create(userId, create());
    return repository.find(userId);
  }

  return {
    async read(userId) {
      return buildHouseholdSnapshot(await load(userId));
    },

    async change(userId, command) {
      const saved = await saveWithRetry(repository, userId, () => load(userId), (content) => { applyHouseholdChange(content, command, { now: now() }); });
      if (saved) return buildHouseholdSnapshot(saved);
      throw conflict('The household was changed at the same time. Please try again.',
        'Der Haushalt wurde gleichzeitig geändert. Bitte versuche es erneut.');
    }
  };
}
