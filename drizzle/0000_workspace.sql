CREATE TABLE workspaces (
  user_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL
);
