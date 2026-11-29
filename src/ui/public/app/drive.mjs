import { driveRepository } from '../data/drive-repository.mjs';
import { plannerService } from '../model/planner.mjs';
import { isWorkspaceContent } from '../data/workspace-schema.mjs';
import { contentFromSnapshot } from '../model/snapshot.mjs';

const scope = 'https://www.googleapis.com/auth/drive.appdata';
const owner = 'owner';

export function googleDrive(clientId) {
  const storageKey = 'daymile-google-session:' + clientId;
  let session;
  try { session = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* Browser storage is optional. */ }

  function setSession(value) {
    session = value;
    try {
      if (session) sessionStorage.setItem(storageKey, JSON.stringify(session));
      else sessionStorage.removeItem(storageKey);
    } catch { /* The connection still works in this page. */ }
  }

  function connected() {
    return typeof session?.token === 'string' && Number.isFinite(session.expires) && session.expires > Date.now() + 5000;
  }

  function connect() {
    const oauth = globalThis.google?.accounts?.oauth2;
    if (!oauth) throw new Error('google_unavailable');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('authorization_cancelled')), 120000);
      const finish = (fn, value) => { clearTimeout(timer); fn(value); };
      const client = oauth.initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        callback(response) {
          const duration = Number(response.expires_in);
          if (response.error || !response.access_token || !Number.isFinite(duration) || duration <= 0 ||
              !oauth.hasGrantedAllScopes(response, scope)) {
            finish(reject, new Error('authorization_cancelled'));
            return;
          }
          finish(resolve, { token: response.access_token, expires: Date.now() + duration * 1000 });
        },
        error_callback: () => finish(reject, new Error('authorization_cancelled'))
      });
      client.requestAccessToken({ prompt: 'select_account' });
    }).then(setSession);
  }

  async function request(url, options = {}) {
    if (!connected()) throw new Error('authorization_required');
    const active = session;
    const response = await fetch(url, { ...options, cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: { ...options.headers, Authorization: 'Bearer ' + active.token } });
    if (response.status === 401) {
      if (session === active) setSession(undefined);
      throw new Error('authorization_required');
    }
    if (!response.ok) throw Object.assign(new Error('drive_unavailable'), { status: response.status });
    return response;
  }

  let repository = driveRepository(request, isWorkspaceContent);
  let planner = plannerService(repository);
  function resetWorkspace() {
    repository = driveRepository(request, isWorkspaceContent);
    planner = plannerService(repository);
  }

  return {
    configured: Boolean(clientId),
    connected,
    async connect() {
      await connect();
      resetWorkspace();
    },
    disconnect() {
      setSession(undefined);
      resetWorkspace();
    },
    async read() {
      await planner.pruneCompletedTasks(owner);
      return planner.read(owner);
    },
    change: (command) => planner.change(owner, command),
    async import(snapshot) {
      let content;
      try { content = contentFromSnapshot(snapshot); } catch { throw new Error('invalid_workspace'); }
      await repository.import(owner, content);
    }
  };
}
