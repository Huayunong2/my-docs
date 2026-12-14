-- Instance-local credentials and operational history are never part of a portable archive.
CREATE TABLE IF NOT EXISTS agent_instance (id TEXT PRIMARY KEY);
INSERT INTO agent_instance SELECT lower(hex(randomblob(16))) WHERE NOT EXISTS(SELECT 1 FROM agent_instance);
CREATE TABLE IF NOT EXISTS agent_clients (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, permissions TEXT NOT NULL,
    digest TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE IF NOT EXISTS agent_events (
    id INTEGER PRIMARY KEY, client TEXT NOT NULL, action TEXT NOT NULL,
    outcome TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS agent_receipts (
    client_id TEXT NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
    response TEXT NOT NULL, revision TEXT, writer TEXT, PRIMARY KEY(client_id, request_id)
);
CREATE TABLE IF NOT EXISTS article_versions (
    id TEXT PRIMARY KEY, article_id TEXT NOT NULL, saved_at TEXT NOT NULL,
    reason TEXT NOT NULL, original TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS article_versions_time ON article_versions(saved_at DESC);
CREATE TABLE IF NOT EXISTS agent_transfers (
    id TEXT PRIMARY KEY, client_id TEXT NOT NULL, direction TEXT NOT NULL,
    state TEXT NOT NULL, updated_at INTEGER NOT NULL, summary TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS agent_transfers_time ON agent_transfers(updated_at DESC);

CREATE INDEX IF NOT EXISTS agent_receipt_revision ON agent_receipts(revision) WHERE revision IS NOT NULL;
