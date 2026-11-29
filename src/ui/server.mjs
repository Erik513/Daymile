/**
 * Web-standard request handler: serves the static app and the planner API.
 * `GET /api/planner` returns a snapshot, `POST /api/planner` applies a command.
 */
import { PlannerError, plannerService } from '../model/planner.mjs';
import { mediaType } from './assets.mjs';

const MAX_COMMAND_LENGTH = 12_000;
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

const json = (data, status = 200) => Response.json(data, { status, headers: securityHeaders });

async function readCommand(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new PlannerError('Send the change as JSON.', 'Sende die Änderung als JSON.', 415);
  }
  const body = await request.text();
  if (body.length > MAX_COMMAND_LENGTH) throw new PlannerError('The change is too large.', 'Die Änderung ist zu groß.', 413);
  try {
    return JSON.parse(body);
  } catch {
    throw new PlannerError('The change contains invalid JSON.', 'Die Änderung enthält ungültiges JSON.');
  }
}

/**
 * @param {Request} request
 * @param {Record<string, Uint8Array | string>} assets  URL path → file contents
 * @param {string | null} userId  The authenticated workspace, or null
 * @param {import('../data/repository.mjs').WorkspaceRepository} repository
 */
export async function servePlanner(request, assets, userId, repository) {
  const url = new URL(request.url);
  const { method } = request;
  if (Object.hasOwn(assets, url.pathname) && (method === 'GET' || method === 'HEAD')) {
    const type = url.pathname === '/' ? 'text/html; charset=utf-8' : mediaType(url.pathname);
    return new Response(method === 'HEAD' ? null : assets[url.pathname], {
      headers: { ...securityHeaders, 'Content-Type': type }
    });
  }

  const german = /^de(?:[-,;]|$)/i.test(request.headers.get('accept-language') ?? '');
  const translate = (english, germanText) => german ? germanText : english;
  if (url.pathname !== '/api/planner') return json({ message: translate('Page not found.', 'Seite nicht gefunden.') }, 404);
  if (!userId) {
    return json({ message: translate('Sign in to open your workspace.', 'Melde dich an, um deinen Arbeitsbereich zu öffnen.') }, 401);
  }

  const planner = plannerService(repository);
  try {
    if (method === 'GET') return json(await planner.read(userId));
    if (method === 'POST') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) {
        throw new PlannerError('Open Daymile directly to save changes.', 'Öffne Daymile direkt, um Änderungen zu speichern.', 403);
      }
      return json(await planner.change(userId, await readCommand(request)));
    }
    return json({ message: translate('Method not allowed.', 'Methode nicht erlaubt.') }, 405);
  } catch (error) {
    if (error instanceof PlannerError) return json({ message: translate(error.message, error.germanMessage) }, error.status);
    console.error('Daymile API', error);
    return json({ message: translate('Your workspace is unavailable.', 'Der Arbeitsbereich ist gerade nicht erreichbar.') }, 500);
  }
}
