import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const ownerWorkspace = 'owner';
export const localDatabasePath = () => process.env.DAYMILE_DB || resolve('.daymile', 'workspace.sqlite');

export async function openLocalDatabase(path) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const schema = await readFile(new URL('../../drizzle/0000_workspace.sql', import.meta.url), 'utf8');
  const database = new DatabaseSync(path);
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec(schema);
  return database;
}
