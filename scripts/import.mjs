/** Imports a downloaded `/api/planner` snapshot into an unused self-hosted database. */
import { readFile } from 'node:fs/promises';
import { databasePath, openDatabase, OWNER_WORKSPACE, sqliteRepository } from '../src/data/sqlite-repository.mjs';
import { contentFromSnapshot } from '../src/model/snapshot.mjs';

const file = process.argv[2];
if (!file) throw new Error('Usage: npm run import -- <workspace.json>');
const content = contentFromSnapshot(JSON.parse(await readFile(file, 'utf8')));

process.umask(0o077);
const database = await openDatabase(databasePath());
try {
  await sqliteRepository(database).import(OWNER_WORKSPACE, content);
  console.log('Daymile workspace imported.');
} catch (error) {
  if (error.message !== 'workspace_exists') throw error;
  throw new Error('This database already has a workspace. Import into a new database.');
} finally {
  database.close();
}
