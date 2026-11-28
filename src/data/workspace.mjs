const readWorkspace = 'SELECT revision, content FROM workspaces WHERE user_id = ?';
const insertWorkspace = 'INSERT OR IGNORE INTO workspaces (user_id, content) VALUES (?, ?)';
const updateWorkspace = 'UPDATE workspaces SET content = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?';

// Both storage engines expose prepared statements. Only this adapter knows their APIs.
export function workspaceRepository(database, isD1 = true) {
  return {
    async find(userId) {
      const statement = database.prepare(readWorkspace);
      const row = isD1 ? await statement.bind(userId).first() : statement.get(userId);
      return row ? { revision: row.revision, content: JSON.parse(row.content) } : null;
    },
    async create(userId, content) {
      const statement = database.prepare(insertWorkspace);
      const values = [userId, JSON.stringify(content)];
      if (isD1) await statement.bind(...values).run();
      else statement.run(...values);
    },
    async update(userId, revision, content) {
      const statement = database.prepare(updateWorkspace);
      const values = [JSON.stringify(content), userId, revision];
      const result = isD1 ? await statement.bind(...values).run() : statement.run(...values);
      return Number(isD1 ? result.meta.changes : result.changes) === 1;
    }
  };
}
