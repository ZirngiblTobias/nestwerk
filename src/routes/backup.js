'use strict';

/**
 * GET  /api/backup   – alle Daten als JSON (nur Admins)
 * POST /api/restore  – Backup einspielen, ersetzt ALLES (nur Admins)
 *
 * Das Backup enthält die Passwort-Hashes (nicht die Passwörter), damit nach
 * einer Wiederherstellung alle wie gewohnt einloggen können. Sitzungen und
 * offene Einladungen werden bewusst nicht gesichert.
 */

const express = require('express');
const { SCHEMA_VERSION } = require('../db');
const { badRequest } = require('../validation');

// Reihenfolge = Fremdschlüssel-Reihenfolge
const TABLES = [
  ['household', ['id', 'name', 'mode', 'split_expenses', 'meal_slots', 'kid_approval', 'created_at']],
  ['members', ['id', 'name', 'emoji', 'color', 'password_hash', 'role', 'kind', 'active', 'created_at']],
  ['posts', ['id', 'member_id', 'kind', 'icon', 'body', 'pinned', 'created_at']],
  ['post_reactions', ['post_id', 'member_id', 'emoji']],
  ['chores', ['id', 'title', 'icon', 'points', 'interval_days', 'next_due', 'rotate', 'assignee_id', 'active', 'created_at']],
  ['chore_members', ['chore_id', 'member_id', 'position']],
  ['chore_log', ['id', 'chore_id', 'chore_title', 'chore_icon', 'member_id', 'action', 'points', 'done_on', 'prev_due', 'prev_assignee_id', 'prev_active', 'created_at']],
  ['shopping_items', ['id', 'name', 'note', 'added_by', 'done', 'done_by', 'done_at', 'created_at']],
  ['shopping_history', ['key', 'name', 'times', 'last_added']],
  ['expenses', ['id', 'kind', 'title', 'amount_cents', 'category', 'paid_by', 'spent_on', 'created_by', 'created_at']],
  ['expense_shares', ['expense_id', 'member_id', 'share_cents']],
  ['dishes', ['id', 'key', 'name', 'icon', 'ingredients', 'favorite', 'times_planned', 'created_at']],
  ['meals', ['id', 'day', 'slot', 'title', 'dish_id', 'cook_id', 'note', 'created_by', 'created_at']],
  ['meal_attendance', ['meal_id', 'member_id', 'status']],
  ['rewards', ['id', 'title', 'icon', 'cost', 'active', 'created_at']],
  ['reward_redemptions', ['id', 'reward_id', 'member_id', 'title', 'icon', 'cost', 'status', 'requested_by', 'decided_by', 'created_at', 'decided_at']]
];

// Standardwerte für Spalten, die ältere Backups (v0.1) noch nicht kennen
const DEFAULTS = { mode: 'wg', split_expenses: 1, meal_slots: 'dinner', kid_approval: 1, active: 1, kind: 'adult', icon: '', note: '', ingredients: '', favorite: 0, times_planned: 0 };

module.exports = function backupRoutes({ db, auth }) {
  const router = express.Router();
  const largeJson = express.json({ limit: '25mb' });

  router.get('/backup', auth.requireMember, auth.requireAdmin, (_req, res) => {
    const payload = { app: 'nestwerk', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString() };
    for (const [table, cols] of TABLES) payload[table] = db.prepare(`SELECT ${cols.join(', ')} FROM ${table}`).all();
    res.setHeader('Content-Disposition', `attachment; filename="nestwerk-backup-${payload.exportedAt.slice(0, 10)}.json"`);
    res.json(payload);
  });

  router.post('/restore', auth.requireMember, auth.requireAdmin, largeJson, (req, res) => {
    const data = req.body || {};
    if (data.app !== 'nestwerk' || !Array.isArray(data.members) || !data.members.length) {
      throw badRequest('Das ist kein gültiges Nestwerk-Backup.');
    }
    const restore = db.transaction(() => {
      db.prepare('DELETE FROM sessions').run();
      db.prepare('DELETE FROM invites').run();
      for (const [table] of [...TABLES].reverse()) db.prepare(`DELETE FROM ${table}`).run();
      for (const [table, cols] of TABLES) {
        const rows = Array.isArray(data[table]) ? data[table] : [];
        const insert = db.prepare(`INSERT INTO ${table}(${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`);
        for (const row of rows) {
          const values = {};
          for (const c of cols) values[c] = row[c] ?? DEFAULTS[c] ?? null;
          // created_at/last_added ohne Wert -> jetzt
          for (const c of ['created_at', 'last_added']) if (c in values && values[c] === null) values[c] = new Date().toISOString();
          insert.run(values);
        }
      }
    });
    try {
      restore();
    } catch (err) {
      throw badRequest(`Backup konnte nicht eingespielt werden: ${err.message}`);
    }
    res.json({ ok: true }); // alle Sitzungen sind beendet – neu anmelden
  });

  return router;
};
