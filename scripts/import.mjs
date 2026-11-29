import { readFile } from 'node:fs/promises';
import { localDatabasePath, openLocalDatabase, ownerWorkspace } from '../src/data/local.mjs';
import { workspaceRepository } from '../src/data/workspace.mjs';
import { plannerService } from '../src/model/planner.mjs';

const file = process.argv[2];
if (!file) throw new Error('Usage: npm run import -- <workspace.json>');
const snapshot = JSON.parse(await readFile(file, 'utf8'));
const collections = ['categories', 'tasks', 'routines', 'goals'];
if (!snapshot || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.today) ||
    collections.some((key) => !Array.isArray(snapshot[key]) ||
      snapshot[key].some((entry) => !entry || typeof entry.id !== 'string'))) {
  throw new Error('This file is not a Daymile workspace snapshot.');
}

const { dayStart, dueSoon, taskRetentionDays, categories } = snapshot;
const content = {
  dayStart, dueSoon, taskRetentionDays, categories,
  tasks: snapshot.tasks.map(({ status, ...task }) => task),
  routines: snapshot.routines.map(({ status, schedule, ...routine }) => routine),
  goals: snapshot.goals.map(({ status, ratio, ...goal }) => goal)
};
await plannerService({ find: async () => ({ revision: 0, content }) }).read(ownerWorkspace);

process.umask(0o077);
const database = await openLocalDatabase(localDatabasePath());
try {
  const imported = await workspaceRepository(database).create(ownerWorkspace, content);
  if (!imported) throw new Error('This database already has a workspace. Import into a new database.');
  console.log('Daymile workspace imported.');
} finally {
  database.close();
}
