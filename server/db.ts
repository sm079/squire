/** SQLite storage via Node's built-in driver. Schema changes go in MIGRATIONS, in order. */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS: string[] = [
  `
  CREATE TABLE tags (
    id    TEXT PRIMARY KEY,
    name  TEXT NOT NULL,
    color TEXT NOT NULL,
    pos   REAL NOT NULL
  );
  CREATE TABLE cards (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    short      TEXT,
    notes      TEXT NOT NULL DEFAULT '',
    date       TEXT,
    col        TEXT NOT NULL CHECK (col IN ('doing','todo','backlog','done')),
    prev_col   TEXT CHECK (prev_col IN ('doing','todo','backlog','done')),
    rank       REAL NOT NULL,
    label      TEXT,
    owner      TEXT NOT NULL DEFAULT 'user' CHECK (owner IN ('user','agent')),
    pinned     INTEGER NOT NULL DEFAULT 0,
    source     TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    done_at    TEXT
  );
  CREATE TABLE card_tags (
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    pos     INTEGER NOT NULL,
    PRIMARY KEY (card_id, tag_id)
  );
  CREATE TABLE steps (
    id      INTEGER PRIMARY KEY,
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    pos     REAL NOT NULL,
    title   TEXT NOT NULL,
    done    INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX steps_card ON steps(card_id, pos);
  -- one row per alternative: all groups of a card must be met, any card within a group meets it
  CREATE TABLE dependencies (
    card_id    TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    grp        INTEGER NOT NULL,
    depends_on TEXT NOT NULL,
    PRIMARY KEY (card_id, grp, depends_on)
  );
  CREATE TABLE waiting_on (
    id          INTEGER PRIMARY KEY,
    card_id     TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    text        TEXT NOT NULL,
    check_back  TEXT,
    created_at  TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE INDEX waiting_card ON waiting_on(card_id);
  -- append-only history
  CREATE TABLE events (
    id      INTEGER PRIMARY KEY,
    card_id TEXT NOT NULL,
    at      TEXT NOT NULL,
    actor   TEXT NOT NULL,
    kind    TEXT NOT NULL,
    data    TEXT,
    source  TEXT
  );
  CREATE INDEX events_card ON events(card_id, at);
  `,
  // deleted cards are hidden, not removed, so a delete can be undone and history survives
  `ALTER TABLE cards ADD COLUMN deleted_at TEXT;`,
];

export type DB = DatabaseSync;

export function openDb(file: string): DB {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;");
  migrate(db);
  return db;
}

function migrate(db: DB) {
  const { user_version: v } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let i = v; i < MIGRATIONS.length; i++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}

/** Run `fn` in a transaction. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
