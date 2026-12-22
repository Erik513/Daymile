/**
 * The client-side state of one document (planner, household, trips): what is shown, whether a change is
 * under way, and who wants to hear about it. Views subscribe with `onChange` and re-render from `state.data`.
 */
import { t } from './i18n.mjs';

/**
 * @param {object} options
 * @param {object} options.state  The object the views read: `{ data, loadError, pending }`, plus what the area adds.
 * @param {() => Promise<object>} options.load  Reads the document.
 * @param {(command: object) => Promise<object>} options.save  Applies a command and returns the new state.
 * @param {Record<string, () => string>} options.errors  The messages for `invalid_workspace` and `storage_full`.
 * @param {(next: object, shown: object | undefined) => boolean} [options.isNewer]  Whether to replace what is shown.
 * @param {() => Promise<void>} [options.loaded]  Runs after a read (also a failed one), before the views hear of it.
 * @param {(command: object) => void} [options.beforeChange]
 * @param {(command: object) => Promise<void>} [options.changed]  Runs after a change, before the views hear of it.
 */
export function documentStore({ state, load, save, errors, isNewer = (next, shown) => next.revision !== shown?.revision || next.id !== shown?.id,
  loaded = async () => {}, beforeChange = () => {}, changed = async () => {} }) {
  const listeners = new Set();
  const emit = () => { for (const listener of listeners) listener(state); };

  /** Turns model and storage errors into a translated message. */
  const message = (error) => error.name === 'PlannerError' ? t(error.message, error.germanMessage) :
    errors[error.message]?.() ?? t('Something went wrong. Please try again.', 'Etwas ist schiefgelaufen. Bitte versuche es erneut.');

  /** Waits for the change under way, if there is one. */
  async function settle() {
    while (state.pending) await state.pending.catch(() => {});
  }

  /** Reloads the document, e.g. when the day changes or another tab saved something. */
  async function refresh() {
    if (state.pending) return;
    try {
      const next = await load();
      if (state.pending || (state.data && !isNewer(next, state.data))) return;
      state.data = next;
      state.loadError = undefined;
    } catch (error) {
      state.data = undefined;
      state.loadError = message(error);
    }
    await loaded();
    emit();
  }

  /**
   * Applies a change command. Returns `false` if another change is in flight
   * (unless `queue` is set, then it waits). Throws with a user-facing message.
   */
  async function change(command, queue = false) {
    if (state.pending && !queue) return false;
    await settle();
    beforeChange(command);
    state.pending = save(command);
    try {
      state.data = await state.pending;
      await changed(command);
      emit();
      return true;
    } catch (error) {
      throw new Error(message(error));
    } finally {
      state.pending = undefined;
    }
  }

  return { onChange: (listener) => listeners.add(listener), emit, settle, refresh, change };
}
