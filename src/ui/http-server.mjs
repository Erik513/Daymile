/** Adapts `servePlanner` to Node's `http` module, with optional Basic authentication. */
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { servePlanner } from './server.mjs';

/**
 * @param {object} options
 * @param {() => Promise<object> | object} options.assets  Returns the asset map (reloaded per request in dev).
 * @param {URL} [options.origin]  Public origin. Requests for other hosts are rejected.
 * @param {string} options.userId
 * @param {import('../data/repository.mjs').WorkspaceRepository} options.repository
 * @param {(header?: string) => boolean} [options.authorized]
 */
export function createPlannerServer({ assets, origin, userId, repository, authorized }) {
  return createServer(async (request, response) => {
    try {
      const site = origin ?? new URL('http://' + request.headers.host);
      if (request.headers.host !== site.host || !request.url?.startsWith('/') || request.url.startsWith('//')) {
        response.writeHead(400).end();
        return;
      }
      if (authorized && !authorized(request.headers.authorization)) {
        response.writeHead(401, {
          'WWW-Authenticate': 'Basic realm="Daymile", charset="UTF-8"',
          'Cache-Control': 'no-store',
          'Content-Type': 'text/plain; charset=utf-8'
        });
        response.end('Sign in to Daymile / Bei Daymile anmelden');
        return;
      }
      const init = { method: request.method, headers: request.headers };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = Readable.toWeb(request);
        init.duplex = 'half';
      }
      const result = await servePlanner(new Request(site.origin + request.url, init), await assets(), userId, repository);
      response.writeHead(result.status, Object.fromEntries(result.headers));
      if (result.body) Readable.fromWeb(result.body).pipe(response);
      else response.end();
    } catch (error) {
      console.error('Daymile HTTP', error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
}
