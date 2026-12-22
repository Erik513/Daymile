/**
 * Client-side state of the planner. The planner model runs in the browser and stores the
 * workspace in this browser, so every device has its own data (see document-store.mjs).
 */
import { ENTRY_KINDS } from '../../../../model/planner/entries.mjs';
import { plannerService } from '../../../../model/planner/planner.mjs';
import { documentStore } from './document-store.mjs';
import { plannerDocument } from './documents.mjs';
import { holdEntry } from './hold.mjs';
import { t } from './i18n.mjs';

const OWNER = 'owner';
const planner = plannerService(plannerDocument.repository);

/** The list of each kind of entry: `task` → `tasks`. */
export const KIND_LIST = ENTRY_KINDS;
/** The entry of `kind` with `id` as currently shown. */
export const entryOf = (kind, id) => (kind && store.data?.[KIND_LIST[kind]]?.find((entry) => entry.id === id)) || undefined;

export const store = {
  data: undefined,
  /** User-facing message when the stored planner cannot be read. */
  loadError: undefined,
  pending: undefined
};

/** Changes of progress; the entry behind them keeps its place in the lists for a while (see hold.mjs). */
const PROGRESS_ACTIONS = new Set(['complete', 'adjustTask', 'adjustRoutine', 'adjustGoal', 'setGoalProgress', 'toggleTime', 'toggleChecklistItem']);

const documentState = documentStore({
  state: store,
  load: async () => {
    await planner.pruneCompletedTasks(OWNER);
    return planner.read(OWNER);
  },
  save: (command) => planner.change(OWNER, command),
  errors: {
    invalid_workspace: () => t('The saved planner data is damaged. Restore a backup under Settings → Data.',
      'Die gespeicherten Planer-Daten sind beschädigt. Spiele unter Einstellungen → Daten eine Sicherung ein.'),
    storage_full: () => t('The browser storage is full. Delete old entries or completed tasks.',
      'Der Browser-Speicher ist voll. Lösche alte Einträge oder erledigte Aufgaben.')
  },
  // A newer revision, a new day or changed statuses.
  isNewer: (next, data) => next.revision !== data.revision || next.today !== data.today ||
    ['tasks', 'routines', 'goals'].some((list) => next[list].some((entry, index) => entry.status !== data[list][index]?.status)),
  beforeChange: (command) => {
    const before = PROGRESS_ACTIONS.has(command.action) && entryOf(command.kind, command.id);
    if (before) holdEntry(command.kind, command.id, structuredClone(before));
  }
});
export const onChange = documentState.onChange;
export const refresh = documentState.refresh;
export const change = documentState.change;

/** Replaces the planner with that of a backup (already checked) and reads it anew. */
export async function replacePlanner(content) {
  await plannerDocument.repository.replace(content);
  store.data = undefined;
}

/** Keep several open tabs of this browser in step. */
window.addEventListener('storage', (event) => {
  if (event.key === plannerDocument.key) refresh();
});

/** Ask the browser not to evict the planner when storage runs low. */
navigator.storage?.persist?.().catch(() => {});
