/** Optimistic concurrency for the stored documents (planner and household). */

const MAX_ATTEMPTS = 5;

/**
 * Loads a document, lets `apply` change its content and saves it against the revision it was read at.
 * If another tab saved in between, it starts over (a few times). `apply` returns `false` when there is
 * nothing to save. Returns the saved document, `null` when nothing was to be saved, or `undefined` when
 * every attempt collided.
 */
export async function saveWithRetry(repository, userId, load, apply) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const document = await load();
    if (!document || apply(document.content) === false) return null;
    if (await repository.update(userId, document.revision, document.content)) {
      document.revision++;
      return document;
    }
  }
  return undefined;
}
