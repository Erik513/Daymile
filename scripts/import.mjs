import { readFile } from 'node:fs/promises';
import { localDatabasePath, openLocalDatabase, ownerWorkspace } from '../src/data/local.mjs';
import { workspaceRepository } from '../src/data/workspace.mjs';
import { contentFromSnapshot } from '../src/model/snapshot.mjs';

const file = process.argv[2];
if (!file) throw new Error('Usage: npm run import -- <workspace.json>');
const content = await contentFromSnapshot(JSON.parse(await readFile(file, 'utf8')));

process.umask(0o077);
const database = await openLocalDatabase(localDatabasePath());
try {
  const imported = await workspaceRepository(database).create(ownerWorkspace, content);
  if (!imported) throw new Error('This database already has a workspace. Import into a new database.');
  console.log('Daymile workspace imported.');
} finally {
  database.close();
}
