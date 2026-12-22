'use strict';

/**
 * Erledigen einer Aufgabe – gemeinsam genutzt von Eltern (routes/chores.js)
 * und Kindern (routes/kids.js).
 *
 *   action 'done'    – erledigt, Punkte/Sterne zählen sofort
 *   action 'pending' – von einem Kind gemeldet, zählt erst nach Bestätigung der Eltern
 *   action 'skipped' – übersprungen, keine Punkte
 *
 * In allen Fällen wird der vorherige Zustand im Log gemerkt (prev_*), damit
 * Rückgängig bzw. Ablehnen ihn exakt wiederherstellen kann.
 */

const { addDays } = require('./dates');

function createChoreService(db, today) {
  const membersOf = db.prepare('SELECT member_id FROM chore_members WHERE chore_id = ? ORDER BY position');
  const setState = db.prepare('UPDATE chores SET next_due = ?, assignee_id = ?, active = ? WHERE id = ?');
  const insertLog = db.prepare(`
    INSERT INTO chore_log(chore_id, chore_title, chore_icon, member_id, action, points, done_on, prev_due, prev_assignee_id, prev_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const latestLogOf = db.prepare('SELECT id FROM chore_log WHERE chore_id = ? ORDER BY id DESC LIMIT 1');
  const getChore = db.prepare('SELECT * FROM chores WHERE id = ?');
  const deleteLog = db.prepare('DELETE FROM chore_log WHERE id = ?');

  /** Wer ist nach `memberId` dran? */
  function nextInRotation(choreId, memberId) {
    const order = membersOf.all(choreId).map((m) => m.member_id);
    if (!order.length) return null;
    return order[(order.indexOf(memberId) + 1) % order.length];
  }

  /** Aufgabe erledigen (oder melden). Gibt die Log-ID zurück. */
  const complete = db.transaction((chore, memberId, action = 'done') => {
    const todayISO = today();
    const oneTime = chore.interval_days === 0;
    const nextDue = oneTime ? chore.next_due : addDays(todayISO, chore.interval_days);
    const nextAssignee = chore.rotate ? nextInRotation(chore.id, memberId) ?? chore.assignee_id : chore.assignee_id;
    const points = action === 'skipped' ? 0 : chore.points;
    const info = insertLog.run(chore.id, chore.title, chore.icon, memberId, action, points, todayISO, chore.next_due, chore.assignee_id, chore.active);
    setState.run(nextDue, nextAssignee, oneTime ? 0 : 1, chore.id);
    return Number(info.lastInsertRowid);
  });

  /** Aufgabe überspringen: nächste Person, neuer Termin, keine Punkte. */
  const skip = db.transaction((chore, memberId) => {
    const todayISO = today();
    const nextAssignee = chore.rotate ? nextInRotation(chore.id, chore.assignee_id) ?? chore.assignee_id : chore.assignee_id;
    const info = insertLog.run(chore.id, chore.title, chore.icon, memberId, 'skipped', 0, todayISO, chore.next_due, chore.assignee_id, chore.active);
    setState.run(addDays(todayISO, chore.interval_days || 1), nextAssignee, 1, chore.id);
    return Number(info.lastInsertRowid);
  });

  /**
   * Log-Eintrag zurücknehmen. Ist er noch der letzte der Aufgabe, wird der vorherige
   * Zustand wiederhergestellt. strict = true: sonst Fehler (für "Rückgängig").
   */
  const revert = db.transaction((log, { strict = true } = {}) => {
    const chore = log.chore_id ? getChore.get(log.chore_id) : null;
    const isLatest = chore && latestLogOf.get(chore.id)?.id === log.id;
    if (chore && !isLatest && strict) {
      const err = new Error('Nur der letzte Eintrag einer Aufgabe kann rückgängig gemacht werden.');
      err.status = 409;
      throw err;
    }
    if (isLatest) setState.run(log.prev_due, log.prev_assignee_id, log.prev_active ?? 1, chore.id);
    deleteLog.run(log.id);
  });

  return { complete, skip, revert, nextInRotation };
}

module.exports = { createChoreService };
