'use strict';

/**
 * Nachbau der better-sqlite3-API auf Basis von sql.js (SQLite als WebAssembly).
 * Nur für die Browser-Demo: Damit läuft der unveränderte Server-Code aus src/
 * direkt im Browser. Umgesetzt ist genau das, was src/ benutzt.
 */

let SQL = null; // wird von demo/entry.js gesetzt
let initialBytes = null; // gespeicherte Datenbank aus localStorage

function configure(sqlModule, bytes = null) {
  SQL = sqlModule;
  initialBytes = bytes;
}

/** better-sqlite3 erlaubt {name: wert} für @name – sql.js erwartet {'@name': wert}. */
function normalizeParams(args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const out = {};
    for (const [key, value] of Object.entries(args[0])) out[`@${key}`] = value === undefined ? null : value;
    return out;
  }
  return args.map((v) => (v === undefined ? null : typeof v === 'bigint' ? Number(v) : v));
}

class Statement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
  }

  _withStatement(args, fn) {
    const stmt = this.database.raw.prepare(this.sql);
    try {
      const params = normalizeParams(args);
      if (Array.isArray(params) ? params.length : Object.keys(params).length) stmt.bind(params);
      return fn(stmt);
    } finally {
      stmt.free();
    }
  }

  run(...args) {
    this._withStatement(args, (stmt) => {
      while (stmt.step()) {
        /* Ergebniszeilen ignorieren */
      }
    });
    const raw = this.database.raw;
    const changes = raw.getRowsModified();
    const lastInsertRowid = raw.exec('SELECT last_insert_rowid()')[0].values[0][0];
    this.database._changed();
    return { changes, lastInsertRowid };
  }

  get(...args) {
    return this._withStatement(args, (stmt) => (stmt.step() ? stmt.getAsObject() : undefined));
  }

  all(...args) {
    return this._withStatement(args, (stmt) => {
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    });
  }
}

class Database {
  constructor() {
    if (!SQL) throw new Error('sql.js wurde nicht initialisiert.');
    this.raw = initialBytes ? new SQL.Database(initialBytes) : new SQL.Database();
    this.depth = 0;
    this.onChange = () => {};
  }

  _changed() {
    if (this.depth === 0) this.onChange();
  }

  prepare(sql) {
    return new Statement(this, sql);
  }

  exec(sql) {
    this.raw.exec(sql);
    this._changed();
    return this;
  }

  pragma(text) {
    this.raw.exec(`PRAGMA ${text}`);
  }

  /** Wie better-sqlite3: verschachtelte Transaktionen über SAVEPOINTs. */
  transaction(fn) {
    return (...args) => {
      const name = `sp${this.depth}`;
      this.raw.exec(this.depth === 0 ? 'BEGIN' : `SAVEPOINT ${name}`);
      this.depth++;
      try {
        const result = fn(...args);
        this.depth--;
        this.raw.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${name}`);
        this._changed();
        return result;
      } catch (err) {
        this.depth--;
        this.raw.exec(this.depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
        throw err;
      }
    };
  }

  export() {
    return this.raw.export();
  }

  close() {
    this.raw.close();
  }
}

module.exports = Database;
module.exports.configure = configure;
