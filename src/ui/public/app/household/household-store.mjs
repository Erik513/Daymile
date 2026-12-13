/**
 * Client-side state of the households (shopping list and stock). Each household is its own
 * document next to the planner (see docs/haushalt.md), stored in this browser's
 * localStorage; one of them is open at a time. Views subscribe with `onHouseholdChange`.
 */
import { browserRepository } from '../../../../data/browser-repository.mjs';
import { isHouseholdContent } from '../../../../data/household-schema.mjs';
import { HOUSEHOLD_KEY, householdIndex } from '../../../../data/household-index.mjs';
import { newId } from '../../../../model/ids.mjs';
import { householdService } from '../../../../model/household/service.mjs';
import { t } from '../core/i18n.mjs';

const OWNER = 'owner';

const storedIndex = householdIndex(globalThis.localStorage);
const repositoryOf = (key) => browserRepository(globalThis.localStorage, { key, isContent: isHouseholdContent });
const writeIndex = () => storedIndex.write({ active: activeKey, keys });

let { keys, active: activeKey } = storedIndex.read();
/** A new household starts with the basic stock; the first one (on first use) is called "Zuhause". */
let service = householdService(repositoryOf(activeKey), undefined, { basics: true });

export const household = {
  data: undefined,
  /** User-facing message when the stored household cannot be read. */
  loadError: undefined,
  pending: undefined,
  /** All households of this browser: `[{ key, name, active }]`. */
  list: []
};

const listeners = new Set();
export const onHouseholdChange = (listener) => listeners.add(listener);
const emit = () => { for (const listener of listeners) listener(household); };
/** Draws the household pages again without a change (e.g. after a filter was switched). */
export const redrawHousehold = emit;

/** The article or shopping list entry with `id` in the open household. */
export const articleById = (id) => household.data?.articles.find((article) => article.id === id);
export const shoppingEntryById = (id) => household.data?.shopping.find((entry) => entry.id === id);

/** The name as shown: the untouched default names in the language of the app. */
export const householdName = (name) => ({ Zuhause: t('Home', 'Zuhause'), Haushalt: t('Household', 'Haushalt') })[name] ?? name;

function message(error) {
  if (error.name === 'PlannerError') return t(error.message, error.germanMessage);
  return {
    invalid_workspace: t('The saved household data is damaged.', 'Die gespeicherten Haushaltsdaten sind beschädigt.'),
    storage_full: t('The browser storage is full.', 'Der Browser-Speicher ist voll.')
  }[error.message] ?? t('Something went wrong. Please try again.', 'Etwas ist schiefgelaufen. Bitte versuche es erneut.');
}

/** The names of all households (read from storage; a damaged one keeps a placeholder). */
async function readList() {
  household.list = await Promise.all(keys.map(async (key) => {
    let name;
    if (key === activeKey && household.data) name = household.data.name;
    else {
      try { name = (await repositoryOf(key).find(OWNER))?.content.name; } catch { name = undefined; }
    }
    return { key, name: name ?? t('Household', 'Haushalt'), active: key === activeKey };
  }));
}

/** Loads the open household (creating it with the usual categories, locations and basic stock on first use). */
export async function refreshHousehold() {
  if (household.pending) return;
  try {
    const next = await service.read(OWNER);
    if (household.pending || (next.revision === household.data?.revision && next.id === household.data?.id)) return;
    household.data = next;
    household.loadError = undefined;
  } catch (error) {
    household.data = undefined;
    household.loadError = message(error);
  }
  await readList();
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
    if (command.action === 'renameHousehold') await readList();
    emit();
    return true;
  } catch (error) {
    throw new Error(message(error));
  } finally {
    household.pending = undefined;
  }
}

async function settle() {
  while (household.pending) await household.pending.catch(() => {});
}

function open(key, options = {}) {
  activeKey = key;
  service = householdService(repositoryOf(key), undefined, { basics: true, ...options });
  household.data = undefined;
  writeIndex();
}

/** Opens another household of this browser. */
export async function switchHousehold(key) {
  if (!keys.includes(key) || key === activeKey) return;
  await settle();
  open(key);
  await refreshHousehold();
}

/** Creates a household (with the basic stock) and opens it. */
export async function createHousehold(name) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) throw new Error(t('Enter a name.', 'Gib einen Namen ein.'));
  if (trimmed.length > 40) throw new Error(t('The name can be at most 40 characters long.', 'Der Name darf höchstens 40 Zeichen lang sein.'));
  await settle();
  const key = HOUSEHOLD_KEY + '-' + newId();
  keys = [...keys, key];
  open(key, { name: trimmed });
  await refreshHousehold();
}

/** Deletes the open household for good (not the last one) and opens the first remaining one. */
export async function deleteHousehold(key = activeKey) {
  if (keys.length < 2 || !keys.includes(key)) return false;
  await settle();
  keys = keys.filter((other) => other !== key);
  storedIndex.remove(key);
  if (key === activeKey) open(keys[0]);
  else writeIndex();
  await refreshHousehold();
  return true;
}

/** Every household for a backup, the open one first as shown, the others as stored (damaged ones are left out). */
export function allHouseholds() {
  const others = keys.filter((key) => key !== activeKey).map(storedIndex.content);
  return [household.data, ...others].filter(Boolean);
}

/**
 * Replaces the households in this browser with those of a backup (already checked), the first
 * one being opened. Households of this browser that the backup does not have are removed.
 */
export async function replaceHouseholds(contents) {
  if (!contents.length) return;
  await settle();
  const next = contents.map((_, index) => index === 0 ? HOUSEHOLD_KEY : HOUSEHOLD_KEY + '-' + newId());
  for (const key of keys) if (!next.includes(key)) storedIndex.remove(key);
  for (const [index, content] of contents.entries()) await repositoryOf(next[index]).replace(content);
  keys = next;
  open(keys[0]);
  await refreshHousehold();
}

/** Keep several open tabs of this browser in step. */
window.addEventListener('storage', (event) => {
  if (storedIndex.isIndexKey(event.key)) {
    const stored = storedIndex.read();
    keys = stored.keys;
    if (stored.active !== activeKey) open(stored.active);
    refreshHousehold();
    return;
  }
  if (event.key === activeKey) refreshHousehold();
  else if (keys.includes(event.key)) readList().then(emit);
});
