import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { servePlanner } from './server.mjs';

export function createPlannerServer({ assets, origin, userId, repository, authorized }) {
  return createServer(async (request, response) => {
    try {
      const site = origin ?? new URL('http://' + request.headers.host);
      if (request.headers.host !== site.host || !request.url?.startsWith('/') || request.url.startsWith('//')) {
        response.writeHead(400).end();
        return;
      }
      if (authorized && !authorized(request.headers.authorization)) {
        response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Daymile", charset="UTF-8"',
          'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Sign in to Daymile / Bei Daymile anmelden');
        return;
      }
      const options = { method: request.method, headers: request.headers };
      if (!['GET', 'HEAD'].includes(request.method)) {
        options.body = Readable.toWeb(request);
        options.duplex = 'half';
      }
      const url = new URL(site.origin + request.url);
      const result = await servePlanner(new Request(url, options), await assets(), userId, repository);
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
