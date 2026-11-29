import { PlannerError, plannerService } from '../model/planner.mjs';

const mediaTypes = {
  '/': 'text/html; charset=utf-8',
  '/setup.html': 'text/html; charset=utf-8',
  '/setup.mjs': 'text/javascript; charset=utf-8',
  '/app.mjs': 'text/javascript; charset=utf-8',
  '/styles.css': 'text/css; charset=utf-8',
  '/mark.svg': 'image/svg+xml'
};
const responseHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
};

function json(data, status = 200) {
  return Response.json(data, { status, headers: responseHeaders });
}

async function readCommand(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new PlannerError('Send the change as JSON.', 'Sende die Änderung als JSON.', 415);
  }
  const body = await request.text();
  if (body.length > 12000) throw new PlannerError('The change is too large.', 'Die Änderung ist zu groß.', 413);
  try {
    return JSON.parse(body);
  } catch {
    throw new PlannerError('The change contains invalid JSON.', 'Die Änderung enthält ungültiges JSON.');
  }
}

export async function servePlanner(request, assets, userId, repository) {
  const path = new URL(request.url).pathname;
  const { method } = request;
  if (Object.hasOwn(mediaTypes, path) && ['GET', 'HEAD'].includes(method)) {
    return new Response(method === 'HEAD' ? null : assets[path], {
      headers: { ...responseHeaders, 'Content-Type': mediaTypes[path] }
    });
  }
  const german = /^de(?:[-,;]|$)/i.test(request.headers.get('accept-language') ?? '');
  const translate = (english, germanText) => german ? germanText : english;
  if (path !== '/api/planner') return json({ message: translate('Page not found.', 'Seite nicht gefunden.') }, 404);
  if (!userId) return json({
    message: translate('Sign in to open your workspace.', 'Melde dich an, um deinen Arbeitsbereich zu öffnen.')
  }, 401);

  const planner = plannerService(repository);
  try {
    if (method === 'GET') return json(await planner.read(userId));
    if (method === 'POST') {
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) {
        throw new PlannerError('Open Daymile directly to save changes.', 'Öffne Daymile direkt, um Änderungen zu speichern.', 403);
      }
      return json(await planner.change(userId, await readCommand(request)));
    }
    return json({ message: translate('Method not allowed.', 'Methode nicht erlaubt.') }, 405);
  } catch (error) {
    if (error instanceof PlannerError) {
      return json({ message: translate(error.message, error.germanMessage) }, error.status);
    }
    console.error('Daymile API', error);
    return json({ message: translate('Your workspace is unavailable.', 'Der Arbeitsbereich ist gerade nicht erreichbar.') }, 500);
  }
}
