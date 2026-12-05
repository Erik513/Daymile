/**
 * The household as the UI shows it: the stored content plus what is derived from it
 * (which articles are low, what is waiting on the list and in the cart).
 */
import { isHouseholdContent } from '../../data/household-schema.mjs';
import { isLow } from './commands.mjs';

export function buildHouseholdSnapshot({ revision, content }) {
  const { lastFinish, ...stored } = content;
  const articles = content.articles.map((article) => ({ ...article, low: isLow(article) }));
  const open = content.shopping.filter((entry) => !entry.checkedAt).length;
  return {
    revision,
    ...stored,
    articles,
    counts: {
      /** Entries still to buy. */
      open,
      /** Entries ticked, waiting for "finish shopping". */
      inCart: content.shopping.length - open,
      /** Articles below their minimum stock or marked "low" or "empty". */
      low: articles.filter(({ low }) => low).length
    },
    /** True right after "finish shopping", while it can still be taken back. */
    canUndoFinish: Boolean(lastFinish)
  };
}

/**
 * Converts the household part of a backup (a snapshot as above) back into stored content.
 * Throws if it is not a household.
 */
export function householdContentFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new Error('This is not a Daymile household.');
  const { revision, counts, canUndoFinish, lastFinish, ...stored } = snapshot;
  const content = { ...stored, articles: (stored.articles ?? []).map(({ low, ...article }) => article) };
  if (!isHouseholdContent(content)) throw new Error('This is not a Daymile household.');
  return content;
}
