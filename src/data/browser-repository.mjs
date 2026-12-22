/**
 * Stores one document in the browser storage (localStorage, handed in by the caller): the planner workspace by
 * default, or another area such as the household. Every browser and device
 * keeps its own data; nothing is sent to a server.
 *
 * The document is saved as `{ revision, content, marks }` under one key. The
 * revision check also protects against two open tabs overwriting each other;
 * `marks` says what changed when (see changes.mjs).
 */
import { markChanges } from './changes.mjs';
import { WORKSPACE_EXISTS } from './repository.mjs';
import { isWorkspaceContent } from './workspace-schema.mjs';

export const STORAGE_KEY = 'daymile-workspace';

/**
 * @param {Storage} storage  The browser's `localStorage` (the UI hands it in), or any object with getItem/setItem (tests).
 * @param {{ key?: string, isContent?: (content: object) => boolean, now?: () => Date }} [options]
 *   The storage key and the check of the stored content (the planner workspace by default), and the clock.
 * @returns {import('./repository.mjs').WorkspaceRepository}
 */
export function browserRepository(storage, { key = STORAGE_KEY, isContent = isWorkspaceContent, now = () => new Date() } = {}) {
  function read() {
    const text = storage.getItem(key);
    if (text === null) return null;
    let workspace;
    try { workspace = JSON.parse(text); } catch { workspace = null; }
    if (!Number.isSafeInteger(workspace?.revision) || workspace.revision < 0 || !isContent(workspace.content)) {
      throw new Error('invalid_workspace');
    }
    return workspace;
  }

  /** The marks after what is stored (`previous`) is replaced by `content`. */
  const marksFor = (previous, content) => previous ? markChanges(previous.content, content, previous.marks, now().toISOString()) : undefined;

  function write(revision, content, marks) {
    try {
      storage.setItem(key, JSON.stringify({ revision, content, marks }));
    } catch {
      throw new Error('storage_full');
    }
  }

  return {
    async find() {
      return read();
    },
    async create(_userId, content) {
      if (read()) return false;
      write(0, content);
      return true;
    },
    async update(_userId, revision, content) {
      const current = read();
      if (!current || current.revision !== revision) return false;
      write(revision + 1, content, marksFor(current, content));
      return true;
    },
    async import(_userId, content) {
      if (read()) throw new Error(WORKSPACE_EXISTS);
      write(1, content);
    },
    /** Replaces the whole workspace, e.g. when restoring a backup. */
    async replace(content) {
      let current = null;
      try { current = read(); } catch { /* Damaged data is overwritten by the backup. */ }
      write((current?.revision ?? 0) + 1, content, marksFor(current, content));
    }
  };
}
