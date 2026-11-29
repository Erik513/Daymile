/** Self-hosted, single-owner Daymile service. Configuration comes from `.env` (see README). */
import { createHash, timingSafeEqual } from 'node:crypto';
import { databasePath, openDatabase, OWNER_WORKSPACE, sqliteRepository } from '../src/data/sqlite-repository.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { loadAssets } from '../src/ui/assets.mjs';
import { createPlannerServer } from '../src/ui/http-server.mjs';

const PRUNE_INTERVAL_MS = 60_000;
const hostname = '127.0.0.1';

function readConfig(env) {
  const port = Number(env.DAYMILE_PORT ?? 4321);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set DAYMILE_PORT to a valid TCP port.');
  const localOrigin = new URL('http://' + hostname + ':' + port).origin;
  const origin = new URL(env.DAYMILE_URL || localOrigin);
  if (origin.href !== origin.origin + '/' || (origin.protocol !== 'https:' && origin.origin !== localOrigin)) {
    throw new Error('Set DAYMILE_URL to your HTTPS origin without a path.');
  }
  const username = env.DAYMILE_USER || 'daymile';
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(username)) throw new Error('Set a valid DAYMILE_USER.');
  const password = env.DAYMILE_PASSWORD ?? '';
  if (!/^[\x21-\x7e]{24,256}$/.test(password)) {
    throw new Error('Set DAYMILE_PASSWORD to 24–256 printable ASCII characters without spaces.');
  }
  return { port, localOrigin, origin, username, password };
}

function basicAuth(username, password) {
  const digest = (value) => createHash('sha256').update(value).digest();
  const expected = digest(username + ':' + password);
  return (header = '') => {
    const credentials = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header);
    return credentials !== null && timingSafeEqual(expected, digest(Buffer.from(credentials[1], 'base64')));
  };
}

const config = readConfig(process.env);
const assets = await loadAssets();
process.umask(0o077);
const repository = sqliteRepository(await openDatabase(databasePath()));
const planner = plannerService(repository);

const prune = () => planner.pruneCompletedTasks(OWNER_WORKSPACE).catch((error) => console.error('Daymile task cleanup', error));
await prune();
setInterval(prune, PRUNE_INTERVAL_MS).unref();

createPlannerServer({
  assets: () => assets, origin: config.origin, userId: OWNER_WORKSPACE, repository,
  authorized: basicAuth(config.username, config.password)
}).listen(config.port, hostname, () =>
  console.log('Daymile listening on ' + config.localOrigin + ' for ' + config.origin.origin));
