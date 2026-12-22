'use strict';

/**
 * SQLite-Datenbank (eine Datei, Standard: data/nestwerk.db).
 * Eine Nestwerk-Installation = ein Haushalt. Änderungen am Schema immer als
 * neue Migration unten anhängen, nie das Grundschema verändern.
 */

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const BASE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS household (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '🙂',
    color TEXT NOT NULL DEFAULT '#f2694b',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    created_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
    expires_at TEXT NOT NULL,
    used_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- Pinnwand: eigene Beiträge (kind = 'post') und automatische Meldungen (kind = 'activity')
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'post' CHECK (kind IN ('post', 'activity')),
    icon TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS post_reactions (
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (post_id, member_id, emoji)
  );

  -- Putzplan
  CREATE TABLE IF NOT EXISTS chores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '🧹',
    points INTEGER NOT NULL DEFAULT 2 CHECK (points BETWEEN 1 AND 5),
    interval_days INTEGER NOT NULL DEFAULT 7 CHECK (interval_days BETWEEN 0 AND 365),
    next_due TEXT NOT NULL,
    rotate INTEGER NOT NULL DEFAULT 1,
    assignee_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS chore_members (
    chore_id INTEGER NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (chore_id, member_id)
  );

  CREATE TABLE IF NOT EXISTS chore_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chore_id INTEGER REFERENCES chores(id) ON DELETE SET NULL,
    chore_title TEXT NOT NULL,
    chore_icon TEXT NOT NULL DEFAULT '',
    member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (action IN ('done', 'skipped')),
    points INTEGER NOT NULL DEFAULT 0,
    done_on TEXT NOT NULL,
    prev_due TEXT,
    prev_assignee_id INTEGER,
    prev_active INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- Einkaufsliste
  CREATE TABLE IF NOT EXISTS shopping_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    added_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
    done INTEGER NOT NULL DEFAULT 0,
    done_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
    done_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- Wie oft etwas schon auf der Liste stand (für Vorschläge)
  CREATE TABLE IF NOT EXISTS shopping_history (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    times INTEGER NOT NULL DEFAULT 1,
    last_added TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- Geteilte Ausgaben. kind = 'settlement' ist eine Ausgleichszahlung.
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense', 'settlement')),
    title TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    category TEXT NOT NULL DEFAULT 'Sonstiges',
    paid_by INTEGER NOT NULL REFERENCES members(id),
    spent_on TEXT NOT NULL,
    created_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS expense_shares (
    expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id),
    share_cents INTEGER NOT NULL CHECK (share_cents >= 0),
    PRIMARY KEY (expense_id, member_id)
  );

  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

const MIGRATIONS = [
  {
    version: 1,
    name: 'indexes',
    up(db) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(pinned, id);
        CREATE INDEX IF NOT EXISTS idx_chores_due ON chores(active, next_due);
        CREATE INDEX IF NOT EXISTS idx_chore_log_member ON chore_log(member_id, done_on);
        CREATE INDEX IF NOT EXISTS idx_shopping_done ON shopping_items(done, id);
        CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(spent_on, id);
        CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_id);
      `);
    }
  },
  {
    version: 2,
    name: 'household-modes-and-children',
    up(db) {
      // Haushaltsform (familie | paar | wg | single), Aufteilen von Ausgaben, Mahlzeiten im Essensplan
      const hh = columnsOf(db, 'household');
      if (!hh.includes('mode')) db.exec("ALTER TABLE household ADD COLUMN mode TEXT NOT NULL DEFAULT 'wg'");
      if (!hh.includes('split_expenses')) db.exec('ALTER TABLE household ADD COLUMN split_expenses INTEGER NOT NULL DEFAULT 1');
      if (!hh.includes('meal_slots')) db.exec("ALTER TABLE household ADD COLUMN meal_slots TEXT NOT NULL DEFAULT 'dinner'");
      // Kinderprofile: kind = 'child' – ohne Login, aber mit Aufgaben und Punkten
      if (!columnsOf(db, 'members').includes('kind')) db.exec("ALTER TABLE members ADD COLUMN kind TEXT NOT NULL DEFAULT 'adult'");
    }
  },
  {
    version: 3,
    name: 'meal-plan',
    up(db) {
      db.exec(`
        -- Gerichte-Sammlung: wächst automatisch mit jedem geplanten Essen
        CREATE TABLE IF NOT EXISTS dishes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          key TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT '🍽️',
          ingredients TEXT NOT NULL DEFAULT '',
          favorite INTEGER NOT NULL DEFAULT 0,
          times_planned INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        -- Ein Eintrag pro Tag und Mahlzeit
        CREATE TABLE IF NOT EXISTS meals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          day TEXT NOT NULL,
          slot TEXT NOT NULL CHECK (slot IN ('breakfast', 'lunch', 'dinner')),
          title TEXT NOT NULL,
          dish_id INTEGER REFERENCES dishes(id) ON DELETE SET NULL,
          cook_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
          note TEXT NOT NULL DEFAULT '',
          created_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (day, slot)
        );

        -- Wer isst mit (in) oder ist nicht da (out)
        CREATE TABLE IF NOT EXISTS meal_attendance (
          meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
          member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          status TEXT NOT NULL CHECK (status IN ('in', 'out')),
          PRIMARY KEY (meal_id, member_id)
        );

        CREATE INDEX IF NOT EXISTS idx_meals_day ON meals(day);
      `);
    }
  },
  {
    version: 4,
    name: 'kids-pin-approval-rewards',
    up(db) {
      // Sollen Eltern von Kindern erledigte Aufgaben bestätigen?
      if (!columnsOf(db, 'household').includes('kid_approval')) {
        db.exec('ALTER TABLE household ADD COLUMN kid_approval INTEGER NOT NULL DEFAULT 1');
      }
      // chore_log braucht den Status 'pending' (wartet auf Bestätigung). Eine CHECK-Bedingung lässt
      // sich in SQLite nicht ändern – deshalb wird die Tabelle neu angelegt und umkopiert.
      db.exec(`
        CREATE TABLE chore_log_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          chore_id INTEGER REFERENCES chores(id) ON DELETE SET NULL,
          chore_title TEXT NOT NULL,
          chore_icon TEXT NOT NULL DEFAULT '',
          member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
          action TEXT NOT NULL CHECK (action IN ('done', 'skipped', 'pending')),
          points INTEGER NOT NULL DEFAULT 0,
          done_on TEXT NOT NULL,
          prev_due TEXT,
          prev_assignee_id INTEGER,
          prev_active INTEGER,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO chore_log_new
          SELECT id, chore_id, chore_title, chore_icon, member_id, action, points, done_on, prev_due, prev_assignee_id, prev_active, created_at
          FROM chore_log;
        DROP TABLE chore_log;
        ALTER TABLE chore_log_new RENAME TO chore_log;
        CREATE INDEX IF NOT EXISTS idx_chore_log_member ON chore_log(member_id, done_on);

        -- Belohnungen, die Kinder gegen Sterne eintauschen
        CREATE TABLE IF NOT EXISTS rewards (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT '🎁',
          cost INTEGER NOT NULL CHECK (cost BETWEEN 1 AND 9999),
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS reward_redemptions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          reward_id INTEGER REFERENCES rewards(id) ON DELETE SET NULL,
          member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT '🎁',
          cost INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
          requested_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
          decided_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          decided_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_redemptions_member ON reward_redemptions(member_id, status);
      `);
    }
  }
];

function runMigrations(db) {
  const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?');
  const mark = db.prepare('INSERT INTO schema_migrations(version, name) VALUES (?, ?)');
  for (const m of MIGRATIONS) {
    if (isApplied.get(m.version)) continue;
    db.transaction(() => {
      m.up(db);
      mark.run(m.version, m.name);
    })();
  }
}

const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

function openDatabase(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(BASE_SCHEMA);
  runMigrations(db);
  return db;
}

module.exports = { openDatabase, SCHEMA_VERSION };
