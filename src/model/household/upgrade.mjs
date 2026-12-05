/**
 * Brings a household from an older version of Daymile up to date, one step at a time and each only once
 * (the step reached is stored as `defaultsVersion`).
 */
import { keepBasicsByLevel, moveBasicsToNewGroups } from './basics.mjs';
import { isLow } from './commands.mjs';
import { addGroupsOf2, HOUSEHOLD_VERSION } from './defaults.mjs';

/** Low now means half of the target or less: automatic entries of articles that are no longer low go. */
function dropEntriesNoLongerLow(household) {
  household.shopping = household.shopping.filter((entry) => {
    if (entry.source !== 'lowStock' || entry.checkedAt) return true;
    const article = household.articles.find(({ id }) => id === entry.articleId);
    return !article || article.stockMode !== 'amount' || isLow(article);
  });
}

/** Returns whether anything changed (and so has to be saved). */
export function upgradeHousehold(household) {
  const from = household.defaultsVersion ?? 1;
  if (from >= HOUSEHOLD_VERSION) return false;
  if (from < 2) {
    addGroupsOf2(household);
    moveBasicsToNewGroups(household);
  }
  if (from < 3) keepBasicsByLevel(household);
  if (from < 4) dropEntriesNoLongerLow(household);
  household.defaultsVersion = HOUSEHOLD_VERSION;
  return true;
}
