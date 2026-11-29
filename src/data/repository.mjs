/**
 * Storage contract shared by every Daymile backend.
 *
 * A workspace is one JSON document per user, guarded by an integer revision.
 * Writers pass the revision they read; a backend rejects the write when the
 * stored revision moved on, so the model layer can reload and retry.
 *
 * @typedef {object} StoredWorkspace
 * @property {number} revision  Monotonic revision, starts at 0.
 * @property {object} content   Raw workspace content, see `workspace-schema.mjs`.
 *
 * @typedef {object} WorkspaceRepository
 * @property {(userId: string) => Promise<StoredWorkspace | null>} find
 *   Returns the stored workspace or `null` if the user has none yet.
 * @property {(userId: string, content: object) => Promise<boolean>} create
 *   Creates the first workspace at revision 0. Returns `false` if one exists.
 * @property {(userId: string, revision: number, content: object) => Promise<boolean>} update
 *   Saves `content` as `revision + 1`. Returns `false` on a revision conflict.
 * @property {(userId: string, content: object) => Promise<void>} import
 *   Stores a restored backup. Throws `workspace_exists` if the user already has data.
 */

/** Error codes thrown by repositories. The UI translates them for the user. */
export const StorageError = Object.freeze({
  workspaceExists: 'workspace_exists',
  invalidWorkspace: 'invalid_workspace',
  duplicateWorkspace: 'duplicate_workspace'
});

export function storageError(code) {
  return new Error(code);
}
