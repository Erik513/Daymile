import { StorageError, storageError } from './repository.mjs';

const filesEndpoint = 'https://www.googleapis.com/drive/v3/files';
const uploadEndpoint = 'https://www.googleapis.com/upload/drive/v3/files';
const fileName = 'daymile.json';
const mimeType = 'application/json';

/**
 * Stores one workspace as `daymile.json` in the user's hidden Drive app-data folder.
 *
 * `request(url, options)` performs an authorized fetch and throws for non-2xx
 * responses (with `error.status`). The Drive file revision is checked through
 * the stored revision number and, where Drive provides one, a strong ETag.
 *
 * A Drive account belongs to exactly one user, so `userId` is ignored.
 *
 * @param {(url: string, options?: RequestInit) => Promise<Response>} request
 * @param {(content: unknown) => boolean} isValidContent
 * @returns {import('./repository.mjs').WorkspaceRepository}
 */
export function driveRepository(request, isValidContent) {
  // Sample content stays in memory until the first real edit, so merely
  // opening Daymile never writes to the user's Drive.
  let unsaved;

  async function findFileId() {
    const query = new URLSearchParams({
      spaces: 'appDataFolder',
      q: `name = '${fileName}' and trashed = false`,
      fields: 'nextPageToken,files(id)'
    });
    const ids = [];
    for (;;) {
      const { files = [], nextPageToken } = await (await request(filesEndpoint + '?' + query)).json();
      ids.push(...files.map(({ id }) => id));
      if (!nextPageToken) break;
      query.set('pageToken', nextPageToken);
    }
    if (ids.length > 1) throw storageError(StorageError.duplicateWorkspace);
    return ids[0];
  }

  async function readFile(id) {
    const response = await request(filesEndpoint + '/' + encodeURIComponent(id) + '?alt=media');
    const workspace = await response.json().catch(() => null);
    if (!Number.isSafeInteger(workspace?.revision) || workspace.revision < 0 || !isValidContent(workspace.content)) {
      throw storageError(StorageError.invalidWorkspace);
    }
    return { workspace, etag: response.headers.get('etag') };
  }

  async function createFile(workspace) {
    const boundary = 'daymile-' + crypto.randomUUID();
    const metadata = { name: fileName, mimeType, parents: ['appDataFolder'] };
    const body = [
      '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
      '--' + boundary, 'Content-Type: application/json', '', JSON.stringify(workspace),
      '--' + boundary + '--', ''
    ].join('\r\n');
    await request(uploadEndpoint + '?uploadType=multipart&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body
    });
    unsaved = undefined;
  }

  async function replaceFile(id, workspace, etag) {
    const headers = { 'Content-Type': mimeType };
    if (etag && !etag.startsWith('W/')) headers['If-Match'] = etag;
    try {
      await request(uploadEndpoint + '/' + encodeURIComponent(id) + '?uploadType=media&fields=id', {
        method: 'PATCH', headers, body: JSON.stringify(workspace)
      });
      return true;
    } catch (error) {
      if (error.status === 404 || error.status === 412) return false;
      throw error;
    }
  }

  return {
    async find() {
      const id = await findFileId();
      if (id) return (await readFile(id)).workspace;
      return unsaved ? structuredClone(unsaved) : null;
    },
    async create(_userId, content) {
      if (unsaved) return false;
      unsaved = { revision: 0, content };
      return true;
    },
    async update(_userId, revision, content) {
      const next = { revision: revision + 1, content };
      const id = await findFileId();
      if (!id) {
        if (revision !== 0 || !unsaved) return false;
        await createFile(next);
        return true;
      }
      const { workspace, etag } = await readFile(id);
      if (workspace.revision !== revision) return false;
      return replaceFile(id, next, etag);
    },
    async import(_userId, content) {
      if (await findFileId()) throw storageError(StorageError.workspaceExists);
      await createFile({ revision: 1, content });
    }
  };
}
