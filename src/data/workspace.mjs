const readWorkspace = 'SELECT revision, content FROM workspaces WHERE user_id = ?';
const insertWorkspace = 'INSERT OR IGNORE INTO workspaces (user_id, content) VALUES (?, ?)';
const updateWorkspace = 'UPDATE workspaces SET content = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?';

export function workspaceRepository(database) {
  return {
    async find(userId) {
      const row = database.prepare(readWorkspace).get(userId);
      return row ? { revision: row.revision, content: JSON.parse(row.content) } : null;
    },
    async create(userId, content) {
      const { changes } = database.prepare(insertWorkspace).run(userId, JSON.stringify(content));
      return Number(changes) === 1;
    },
    async update(userId, revision, content) {
      const { changes } = database.prepare(updateWorkspace).run(JSON.stringify(content), userId, revision);
      return Number(changes) === 1;
    }
  };
}
