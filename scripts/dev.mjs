/** Local preview with a sample workspace and no sign-in. Assets reload on every request. */
import { resolve } from 'node:path';
import { openDatabase, sqliteRepository } from '../src/data/sqlite-repository.mjs';
import { loadAssets } from '../src/ui/assets.mjs';
import { createPlannerServer } from '../src/ui/http-server.mjs';

const hostname = '127.0.0.1';
const port = Number(process.env.DAYMILE_PORT ?? 4321);
const database = await openDatabase(process.env.DAYMILE_DB ?? resolve('.daymile', 'preview.sqlite'));

createPlannerServer({ assets: loadAssets, userId: 'preview', repository: sqliteRepository(database) })
  .listen(port, hostname, () => console.log('Daymile preview at http://' + hostname + ':' + port));
