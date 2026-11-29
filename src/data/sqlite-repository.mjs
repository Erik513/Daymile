import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StorageError, storageError } from './repository.mjs';

/** The single workspace of a self-hosted, single-owner installation. */
export const OWNER_WORKSPACE = 'owner';

const migrationsDirectory = new URL('./migrations/', import.meta.url);

const statements = {
  read: 'SELECT revision, content FROM workspaces WHERE user_id = ?',
  insert: 'INSERT OR IGNORE INTO workspaces (user_id, content) VALUES (?, ?)',
  update: 'UPDATE workspaces SET content = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?'
};

export function databasePath(env = process.env) {
  return env.DAYMILE_DB || resolve('.daymile', 'workspace.sqlite');
}

/**
 * Applies every migration in `./migrations` that the database has not seen yet.
 * The applied version is tracked in SQLite's `user_version` pragma.
 */
export async function migrate(database) {
  const files = (await readdir(migrationsDirectory)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
  const current = Number(database.prepare('PRAGMA user_version').get().user_version);
  for (const file of files) {
    const version = Number(file.slice(0, 4));
    if (version <= current) continue;
    const sql = await readFile(new URL(file, migrationsDirectory), 'utf8');
    database.exec('BEGIN');
    try {
      database.exec(sql);
      database.exec('PRAGMA user_version = ' + version);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
}

/** Opens (and creates if needed) a SQLite database at `path`, then migrates it. */
export async function openDatabase(path) {
  if (path !== ':memory:') await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path);
  database.exec('PRAGMA busy_timeout = 5000');
  await migrate(database);
  return database;
}

/** @returns {import('./repository.mjs').WorkspaceRepository} */
export function sqliteRepository(database) {
  const read = database.prepare(statements.read);
  const insert = database.prepare(statements.insert);
  const update = database.prepare(statements.update);
  const create = (userId, content) => Number(insert.run(userId, JSON.stringify(content)).changes) === 1;

  return {
    async find(userId) {
      const row = read.get(userId);
      return row ? { revision: Number(row.revision), content: JSON.parse(row.content) } : null;
    },
    async create(userId, content) {
      return create(userId, content);
    },
    async update(userId, revision, content) {
      return Number(update.run(JSON.stringify(content), userId, revision).changes) === 1;
    },
    async import(userId, content) {
      if (!create(userId, content)) throw storageError(StorageError.workspaceExists);
    }
  };
}
