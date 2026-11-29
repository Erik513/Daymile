import { resolve } from 'node:path';
import { openLocalDatabase } from '../src/data/local.mjs';
import { workspaceRepository } from '../src/data/workspace.mjs';
import { createPlannerServer } from '../src/ui/node.mjs';
import { loadAssets } from './assets.mjs';

const { env } = process;
const hostname = '127.0.0.1';
const port = Number(env.TAGESPLAN_PORT ?? 4321);
const databasePath = env.TAGESPLAN_DB ?? resolve('.tagesplan', 'preview.sqlite');
const database = await openLocalDatabase(databasePath);
const repository = workspaceRepository(database);

createPlannerServer({ assets: loadAssets, userId: 'preview', repository })
  .listen(port, hostname, () => console.log('Daymile preview at http://' + hostname + ':' + port));
