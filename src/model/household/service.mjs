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
import { newHousehold } from './defaults.mjs';
import { addBasics } from './basics.mjs';
import { withExamples } from './examples.mjs';
import { buildHouseholdSnapshot } from './snapshot.mjs';

const MAX_ATTEMPTS = 5;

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
    if (household) return household;
    await repository.create(userId, create());
    return repository.find(userId);
  }

  return {
    async read(userId) {
      return buildHouseholdSnapshot(await load(userId));
    },

    async change(userId, command) {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const household = await load(userId);
        applyHouseholdChange(household.content, command, { now: now() });
        if (await repository.update(userId, household.revision, household.content)) {
          household.revision++;
          return buildHouseholdSnapshot(household);
        }
      }
      throw conflict('The household was changed at the same time. Please try again.',
        'Der Haushalt wurde gleichzeitig geändert. Bitte versuche es erneut.');
    }
  };
}
