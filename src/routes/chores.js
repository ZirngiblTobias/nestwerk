'use strict';

/**
 * Putzplan
 *   GET    /api/chores               – Aufgaben, Punktestand (Monat/gesamt), Verlauf
 *   POST   /api/chores               – Aufgabe anlegen
 *   PATCH  /api/chores/:id           – Aufgabe ändern
 *   DELETE /api/chores/:id           – Aufgabe löschen (Verlauf und Punkte bleiben)
 *   POST   /api/chores/:id/done      – erledigt { member_id? } (Standard: ich)
 *   POST   /api/chores/:id/skip      – überspringen: nächste Person ist dran
 *   DELETE /api/chores/log/:logId    – letzten Eintrag rückgängig machen
 *
 * Regeln:
 *   - Nach "erledigt" ist die Aufgabe wieder in `interval_days` Tagen fällig,
 *     gerechnet ab dem Erledigungstag. interval_days = 0 heißt "einmalig".
 *   - Mit Rotation ist danach die Person dran, die in der Reihenfolge nach der
 *     erledigenden Person kommt. Ohne Rotation bleibt die Zuständigkeit gleich.
 *   - Punkte (1–5) spiegeln den Aufwand wider und landen beim Erlediger.
 */

const express = require('express');
const { createChoreService } = require('../chore-service');
const { readHousehold } = require('../household');
const { badRequest, notFound, forbidden, parseId, cleanText, validDate, cleanEmoji } = require('../validation');

/** "+3 Punkte" bzw. "⭐ 3" bei Familien */
function pointsText(db, n) {
  return readHousehold(db).mode === 'familie' ? `⭐ ${n}` : `+${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;
}

module.exports = function choreRoutes({ db, today, activity }) {
  const router = express.Router();
  const service = createChoreService(db, today);

  const activeChores = db.prepare('SELECT * FROM chores WHERE active = 1 ORDER BY next_due, id');
  const choreMembers = db.prepare('SELECT chore_id, member_id FROM chore_members ORDER BY chore_id, position');
  const getChore = db.prepare('SELECT * FROM chores WHERE id = ?');
  const membersOf = db.prepare('SELECT member_id FROM chore_members WHERE chore_id = ? ORDER BY position');
  const activeMemberIds = db.prepare('SELECT id FROM members WHERE active = 1');
  const getMember = db.prepare('SELECT id, name, kind FROM members WHERE id = ? AND active = 1');
  const insertChore = db.prepare(`
    INSERT INTO chores(title, icon, points, interval_days, next_due, rotate, assignee_id) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const updateChore = db.prepare(`
    UPDATE chores SET title = ?, icon = ?, points = ?, interval_days = ?, next_due = ?, rotate = ?, assignee_id = ? WHERE id = ?
  `);
  const clearMembers = db.prepare('DELETE FROM chore_members WHERE chore_id = ?');
  const insertMember = db.prepare('INSERT INTO chore_members(chore_id, member_id, position) VALUES (?, ?, ?)');
  const deleteChore = db.prepare('DELETE FROM chores WHERE id = ?');
  const getLog = db.prepare('SELECT * FROM chore_log WHERE id = ?');
  const recentLog = db.prepare("SELECT * FROM chore_log WHERE action != 'pending' ORDER BY id DESC LIMIT 40");
  const pendingLog = db.prepare("SELECT * FROM chore_log WHERE action = 'pending' ORDER BY id");
  const approveLog = db.prepare("UPDATE chore_log SET action = 'done' WHERE id = ? AND action = 'pending'");
  const pendingWishes = db.prepare("SELECT COUNT(*) AS n FROM reward_redemptions WHERE status = 'pending'");
  const pointsSince = db.prepare(`
    SELECT member_id, SUM(points) AS points, COUNT(*) AS count
    FROM chore_log WHERE action = 'done' AND done_on >= ? GROUP BY member_id
  `);

  /** Felder einer Aufgabe prüfen. */
  function readChore(body, existing = null) {
    const title = cleanText(body.title ?? existing?.title, 80);
    const points = Number(body.points ?? existing?.points ?? 2);
    const interval = Number(body.interval_days ?? existing?.interval_days ?? 7);
    const nextDue = body.next_due ?? existing?.next_due ?? today();
    const rotate = body.rotate === undefined ? (existing ? Boolean(existing.rotate) : true) : Boolean(body.rotate);
    const valid = new Set(activeMemberIds.all().map((m) => m.id));
    const memberIds = Array.isArray(body.member_ids)
      ? [...new Set(body.member_ids.map(Number))].filter((id) => valid.has(id))
      : existing
        ? membersOf.all(existing.id).map((m) => m.member_id)
        : [];
    if (!title) throw badRequest('Bitte gib der Aufgabe einen Namen.');
    if (!Number.isInteger(points) || points < 1 || points > 5) throw badRequest('Punkte müssen zwischen 1 und 5 liegen.');
    if (!Number.isInteger(interval) || interval < 0 || interval > 365) throw badRequest('Ungültiges Intervall.');
    if (!validDate(nextDue)) throw badRequest('Ungültiges Fälligkeitsdatum.');
    return { title, icon: cleanEmoji(body.icon ?? existing?.icon, '🧹'), points, interval, nextDue, rotate, memberIds };
  }

  function saveMembers(choreId, memberIds) {
    clearMembers.run(choreId);
    memberIds.forEach((id, i) => insertMember.run(choreId, id, i));
  }

  function leaderboard(since) {
    const rows = new Map(pointsSince.all(since).map((r) => [r.member_id, r]));
    return activeMemberIds.all().map(({ id }) => ({
      member_id: id,
      points: rows.get(id)?.points || 0,
      count: rows.get(id)?.count || 0
    }));
  }

  router.get('/', (_req, res) => {
    const todayISO = today();
    const members = new Map();
    for (const row of choreMembers.all()) {
      if (!members.has(row.chore_id)) members.set(row.chore_id, []);
      members.get(row.chore_id).push(row.member_id);
    }
    res.json({
      today: todayISO,
      chores: activeChores.all().map((c) => ({ ...c, rotate: Boolean(c.rotate), member_ids: members.get(c.id) || [] })),
      leaderboard: {
        month: leaderboard(`${todayISO.slice(0, 7)}-01`),
        total: leaderboard('0000-01-01')
      },
      history: recentLog.all(),
      pending: pendingLog.all(), // von Kindern gemeldet, wartet auf Bestätigung
      pending_wishes: pendingWishes.get().n // angefragte Belohnungen
    });
  });

  router.post('/', (req, res) => {
    const c = readChore(req.body || {});
    const id = db.transaction(() => {
      const info = insertChore.run(c.title, c.icon, c.points, c.interval, c.nextDue, c.rotate ? 1 : 0, c.memberIds[0] ?? null);
      const choreId = Number(info.lastInsertRowid);
      saveMembers(choreId, c.memberIds);
      return choreId;
    })();
    res.status(201).json(getChore.get(id));
  });

  router.patch('/:id', (req, res) => {
    const existing = getChore.get(parseId(req.params.id));
    if (!existing || !existing.active) throw notFound('Aufgabe nicht gefunden.');
    const c = readChore(req.body || {}, existing);
    // Zuständigkeit behalten, solange die Person noch dabei ist
    const assignee = c.memberIds.includes(existing.assignee_id) ? existing.assignee_id : (c.memberIds[0] ?? null);
    db.transaction(() => {
      updateChore.run(c.title, c.icon, c.points, c.interval, c.nextDue, c.rotate ? 1 : 0, assignee, existing.id);
      saveMembers(existing.id, c.memberIds);
    })();
    res.json(getChore.get(existing.id));
  });

  router.delete('/:id', (req, res) => {
    deleteChore.run(parseId(req.params.id));
    res.status(204).end();
  });

  router.post('/:id/done', (req, res) => {
    const chore = getChore.get(parseId(req.params.id));
    if (!chore || !chore.active) throw notFound('Aufgabe nicht gefunden.');
    const doer = req.body?.member_id ? getMember.get(parseId(req.body.member_id)) : { id: req.member.id, name: req.member.name };
    if (!doer) throw badRequest('Unbekanntes Mitglied.');
    const logId = service.complete(chore, doer.id, 'done');
    const by = doer.id === req.member.id ? '' : ` (eingetragen von ${req.member.name})`;
    activity(doer.id, chore.icon, `${doer.name} hat „${chore.title}“ erledigt · ${pointsText(db, chore.points)}${by}`);
    res.json({ ok: true, log_id: logId });
  });

  router.post('/:id/skip', (req, res) => {
    const chore = getChore.get(parseId(req.params.id));
    if (!chore || !chore.active) throw notFound('Aufgabe nicht gefunden.');
    res.json({ ok: true, log_id: service.skip(chore, req.member.id) });
  });

  /** Eigene Einträge, Einträge von Kindern (für alle Eltern) oder als Admin alle. */
  function mayChange(log, member) {
    if (log.member_id === member.id || member.role === 'admin') return true;
    return getMember.get(log.member_id)?.kind === 'child';
  }

  router.delete('/log/:logId', (req, res) => {
    const log = getLog.get(parseId(req.params.logId));
    if (!log) throw notFound('Eintrag nicht gefunden.');
    if (!mayChange(log, req.member)) throw forbidden('Nur eigene Einträge können rückgängig gemacht werden.');
    service.revert(log);
    res.status(204).end();
  });

  // Von einem Kind gemeldete Aufgabe bestätigen -> Sterne zählen
  router.post('/log/:logId/approve', (req, res) => {
    const log = getLog.get(parseId(req.params.logId));
    if (!log || log.action !== 'pending') throw notFound('Keine offene Meldung gefunden.');
    approveLog.run(log.id);
    const kid = getMember.get(log.member_id);
    activity(log.member_id, log.chore_icon, `${kid?.name || 'Ein Kind'} hat „${log.chore_title}“ erledigt · ${pointsText(db, log.points)} (bestätigt von ${req.member.name})`);
    res.json({ ok: true });
  });

  // Ablehnen: Aufgabe ist wieder offen, keine Sterne
  router.post('/log/:logId/reject', (req, res) => {
    const log = getLog.get(parseId(req.params.logId));
    if (!log || log.action !== 'pending') throw notFound('Keine offene Meldung gefunden.');
    service.revert(log, { strict: false });
    res.json({ ok: true });
  });

  return router;
};
