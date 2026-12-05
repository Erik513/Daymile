/**
 * Client-side state of the household (shopping list and stock). It is its own
 * document next to the planner (see docs/haushalt-plan.md), stored in this
 * browser's localStorage. Views subscribe with `onHouseholdChange`.
 */
import { browserRepository } from '../../../data/browser-repository.mjs';
import { isHouseholdContent } from '../../../data/household-schema.mjs';
import { householdService } from '../../../model/household/service.mjs';
import { t } from './i18n.mjs';

export const HOUSEHOLD_KEY = 'daymile-household';
const OWNER = 'owner';
const repository = browserRepository(globalThis.localStorage, { key: HOUSEHOLD_KEY, isContent: isHouseholdContent });
const service = householdService(repository, undefined, { examples: true });

export const household = {
  data: undefined,
  /** User-facing message when the stored household cannot be read. */
  loadError: undefined,
  pending: undefined
};

const listeners = new Set();
export const onHouseholdChange = (listener) => listeners.add(listener);
const emit = () => { for (const listener of listeners) listener(household); };
/** Draws the household pages again without a change (e.g. after a filter was switched). */
export const redrawHousehold = emit;

function message(error) {
  if (error.name === 'PlannerError') return t(error.message, error.germanMessage);
  return {
    invalid_workspace: t('The saved household data is damaged.', 'Die gespeicherten Haushaltsdaten sind beschädigt.'),
    storage_full: t('The browser storage is full.', 'Der Browser-Speicher ist voll.')
  }[error.message] ?? t('Something went wrong. Please try again.', 'Etwas ist schiefgelaufen. Bitte versuche es erneut.');
}

/** Loads the household (creating it with the usual categories and locations on first use). */
export async function refreshHousehold() {
  if (household.pending) return;
  try {
    const next = await service.read(OWNER);
    if (household.pending || next.revision === household.data?.revision) return;
    household.data = next;
    household.loadError = undefined;
  } catch (error) {
    household.data = undefined;
    household.loadError = message(error);
  }
  emit();
}

/**
 * Applies a household command. Returns `false` if another change is in flight
 * (unless `queue` is set, then it waits). Throws with a user-facing message.
 */
export async function changeHousehold(command, queue = false) {
  if (household.pending && !queue) return false;
  while (household.pending) await household.pending.catch(() => {});
  household.pending = service.change(OWNER, command);
  try {
    household.data = await household.pending;
    emit();
    return true;
  } catch (error) {
    throw new Error(message(error));
  } finally {
    household.pending = undefined;
  }
}

/** Replaces the household in this browser with the one of a backup (already checked). */
export async function replaceHousehold(content) {
  while (household.pending) await household.pending.catch(() => {});
  await repository.replace(content);
  household.data = undefined;
  await refreshHousehold();
}

/** Keep several open tabs of this browser in step. */
window.addEventListener('storage', (event) => {
  if (event.key === HOUSEHOLD_KEY) refreshHousehold();
});
