import { createHash, timingSafeEqual } from 'node:crypto';
import { localDatabasePath, openLocalDatabase, ownerWorkspace } from '../src/data/local.mjs';
import { workspaceRepository } from '../src/data/workspace.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { createPlannerServer } from '../src/ui/node.mjs';
import { loadAssets } from './assets.mjs';

const port = Number(process.env.DAYMILE_PORT ?? 4321);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set DAYMILE_PORT to a valid TCP port.');

const hostname = '127.0.0.1';
const localOrigin = new URL('http://' + hostname + ':' + port).origin;
const origin = new URL(process.env.DAYMILE_URL || localOrigin);
if (origin.href !== origin.origin + '/' || (origin.protocol !== 'https:' && origin.origin !== localOrigin)) {
  throw new Error('Set DAYMILE_URL to your HTTPS origin without a path.');
}
const username = process.env.DAYMILE_USER || 'daymile';
if (!/^[a-zA-Z0-9._-]{1,64}$/.test(username)) throw new Error('Set a valid DAYMILE_USER.');
const password = process.env.DAYMILE_PASSWORD ?? '';
if (!/^[\x21-\x7e]{24,256}$/.test(password)) {
  throw new Error('Set DAYMILE_PASSWORD to 24–256 printable ASCII characters without spaces.');
}

const digest = (value) => createHash('sha256').update(value).digest();
const expected = digest(username + ':' + password);
function authorized(header = '') {
  const credentials = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header);
  return credentials !== null && timingSafeEqual(expected, digest(Buffer.from(credentials[1], 'base64')));
}

const assets = await loadAssets();
process.umask(0o077);
const database = await openLocalDatabase(localDatabasePath());
const repository = workspaceRepository(database);
const planner = plannerService(repository);
const prune = () => planner.pruneCompletedTasks(ownerWorkspace)
  .catch((error) => console.error('Daymile task cleanup', error));
await prune();
setInterval(prune, 60_000).unref();
createPlannerServer({ assets: () => assets, origin, userId: ownerWorkspace, repository, authorized })
  .listen(port, hostname, () => console.log('Daymile listening on ' + localOrigin + ' for ' + origin.origin));
