const drive = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const name = 'daymile.json';
const mimeType = 'application/json';

export function driveRepository(request, validContent) {
  let example;

  async function findFile() {
    const query = new URLSearchParams({ spaces: 'appDataFolder', q: "name = 'daymile.json' and trashed = false",
      fields: 'nextPageToken,files(id)' });
    let file;
    do {
      const { files = [], nextPageToken } = await (await request(drive + '?' + query)).json();
      for (const entry of files) {
        if (file) throw new Error('duplicate_workspace');
        file = entry.id;
      }
      if (!nextPageToken) break;
      query.set('pageToken', nextPageToken);
    } while (true);
    return file;
  }

  async function readFile(id) {
    const response = await request(drive + '/' + encodeURIComponent(id) + '?alt=media');
    const workspace = await response.json().catch(() => null);
    if (!Number.isSafeInteger(workspace?.revision) || workspace.revision < 0 || !validContent(workspace.content)) {
      throw new Error('invalid_workspace');
    }
    return { workspace, etag: response.headers.get('etag') };
  }

  async function createFile(workspace) {
    const boundary = 'daymile-' + crypto.randomUUID();
    const metadata = { name, mimeType, parents: ['appDataFolder'] };
    const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' +
      JSON.stringify(workspace) + '\r\n--' + boundary + '--\r\n';
    await request(upload + '?uploadType=multipart&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body
    });
    example = undefined;
  }

  return {
    async find() {
      const id = await findFile();
      if (!id) return example ? structuredClone(example) : null;
      return (await readFile(id)).workspace;
    },
    async create(_userId, content) {
      // Keep sample entries in memory until the first actual edit or import.
      example ??= { revision: 0, content };
    },
    async update(_userId, revision, content) {
      const id = await findFile();
      const next = { revision: revision + 1, content };
      if (!id) {
        if (revision !== 0 || !example) return false;
        await createFile(next);
        return true;
      }
      const current = await readFile(id);
      if (current.workspace.revision !== revision) return false;
      const headers = { 'Content-Type': mimeType };
      if (current.etag && !current.etag.startsWith('W/')) headers['If-Match'] = current.etag;
      try {
        await request(upload + '/' + encodeURIComponent(id) + '?uploadType=media&fields=id', {
          method: 'PATCH', headers, body: JSON.stringify(next)
        });
        return true;
      } catch (error) {
        if (error.status !== 404 && error.status !== 412) throw error;
        return false;
      }
    },
    async import(content) {
      if (await findFile()) throw new Error('workspace_exists');
      await createFile({ revision: 1, content });
    }
  };
}
