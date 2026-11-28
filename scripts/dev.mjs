import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { workspaceRepository } from '../src/data/workspace.mjs';
import { servePlanner } from '../src/ui/server.mjs';
import { loadAssets } from './assets.mjs';

const { env } = process;
const hostname = '127.0.0.1';
const port = Number(env.TAGESPLAN_PORT ?? 4321);
const databasePath = env.TAGESPLAN_DB ?? resolve('.tagesplan', 'preview.sqlite');
if (!env.TAGESPLAN_DB) await mkdir('.tagesplan', { recursive: true });
const database = new DatabaseSync(databasePath);
const schema = await readFile(new URL('../drizzle/0000_workspace.sql', import.meta.url), 'utf8');
if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workspaces'").get()) {
  database.exec(schema);
}
const repository = workspaceRepository(database, false);

createServer(async (request, response) => {
  try {
    const options = { method: request.method, headers: request.headers };
    if (!['GET', 'HEAD'].includes(request.method)) {
      options.body = Readable.toWeb(request);
      options.duplex = 'half';
    }
    const origin = 'http://' + request.headers.host;
    const result = await servePlanner(new Request(new URL(request.url, origin), options), await loadAssets(), 'preview', repository);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    if (result.body) Readable.fromWeb(result.body).pipe(response);
    else response.end();
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, hostname, () => console.log('Daymile is running at http://' + hostname + ':' + port));
