'use strict';

/**
 * Einrichtung, Anmeldung, Einladungen, Mitglieder, Kinderprofile und Haushalt.
 *
 * Öffentlich (ohne Login):
 *   GET  /api/auth/status             – Eingerichtet? Wer bin ich? Login-Kacheln (nur Erwachsene)
 *   POST /api/auth/setup              – Ersteinrichtung: Haushaltsform, Kinder, Startaufgaben, erstes Mitglied (Admin)
 *   POST /api/auth/login              – { member_id, password }
 *   POST /api/auth/logout
 *   GET  /api/auth/invite/:token      – Ist die Einladung gültig?
 *   POST /api/auth/join               – Mit Einladung einziehen
 *
 * Mit Login:
 *   GET    /api/members               – alle Mitglieder (kind: adult | child)
 *   PATCH  /api/members/me            – eigener Name, Emoji, Farbe
 *   POST   /api/members/me/password   – Passwort ändern
 *   POST   /api/members/children      – Kinderprofil anlegen (Admin)
 *   PATCH  /api/members/:id           – Rolle (Erwachsene) bzw. Name/Emoji/Farbe (Kinder) – Admin
 *   DELETE /api/members/:id           – Mitglied entfernen (Admin)
 *   GET/POST /api/invites, DELETE /api/invites/:id (Admin)
 *   GET    /api/household             – Einstellungen
 *   PATCH  /api/household             – Name, Haushaltsform, Ausgaben aufteilen, Mahlzeiten (Admin)
 */

const express = require('express');
const { hashPassword, verifyPassword, newToken, hashToken } = require('../crypto-utils');
const { badRequest, notFound, conflict, parseId, cleanText, validColor, cleanEmoji } = require('../validation');
const { MODES, SLOTS, splitDefault, readHousehold, STARTER_CHORES } = require('../household');
const { addDays } = require('../dates');

const INVITE_DAYS = 7;
const MIN_PASSWORD = 6;
const MAX_CHILDREN = 8;
const DEFAULT_COLORS = ['#e4583b', '#3b82c4', '#2c9466', '#9a6ad6', '#e0a12b', '#d9577f', '#3aa7a3', '#6b7a8f'];

/** Kinder-PIN: genau 4 Ziffern, leer = keine PIN. */
function readPin(value) {
  if (value === undefined || value === null || value === '') return null;
  const pin = String(value);
  if (!/^\d{4}$/.test(pin)) throw badRequest('Die PIN muss aus genau 4 Ziffern bestehen.');
  return pin;
}

function readProfile(body, { requirePassword = true } = {}) {
  const name = cleanText(body.name, 40);
  const password = String(body.password ?? '');
  if (!name) throw badRequest('Bitte gib einen Namen ein.');
  if (requirePassword && password.length < MIN_PASSWORD) throw badRequest(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`);
  return { name, password, emoji: cleanEmoji(body.emoji, '🙂'), color: validColor(body.color) ? body.color : null };
}

function accountRoutes({ db, auth, activity, loginLimiter, today }) {
  const router = express.Router();

  const memberCount = db.prepare('SELECT COUNT(*) AS n FROM members');
  const loginTiles = db.prepare("SELECT id, name, emoji, color FROM members WHERE active = 1 AND kind = 'adult' ORDER BY id");
  const insertHousehold = db.prepare('INSERT INTO household(id, name, mode, split_expenses, meal_slots) VALUES (1, ?, ?, ?, ?)');
  const insertMember = db.prepare('INSERT INTO members(name, emoji, color, password_hash, role, kind) VALUES (?, ?, ?, ?, ?, ?)');
  const getMemberForLogin = db.prepare("SELECT id, name, password_hash FROM members WHERE id = ? AND active = 1 AND kind = 'adult'");
  const getKidForLogin = db.prepare("SELECT id, name, password_hash FROM members WHERE id = ? AND active = 1 AND kind = 'child' AND password_hash != ''");
  const kidTiles = db.prepare("SELECT id, name, emoji, color FROM members WHERE active = 1 AND kind = 'child' AND password_hash != '' ORDER BY id");
  const findInvite = db.prepare('SELECT * FROM invites WHERE token_hash = ? AND used_by IS NULL AND expires_at > ?');
  const useInvite = db.prepare('UPDATE invites SET used_by = ? WHERE id = ?');
  const nameTaken = db.prepare('SELECT 1 FROM members WHERE active = 1 AND lower(name) = lower(?) AND id != ?');
  const activeAdults = db.prepare("SELECT id FROM members WHERE active = 1 AND kind = 'adult'");
  const activeChores = db.prepare('SELECT id FROM chores WHERE active = 1');
  const choreMemberIds = db.prepare('SELECT member_id, position FROM chore_members WHERE chore_id = ? ORDER BY position');
  const addChoreMember = db.prepare('INSERT OR IGNORE INTO chore_members(chore_id, member_id, position) VALUES (?, ?, ?)');
  const insertChore = db.prepare('INSERT INTO chores(title, icon, points, interval_days, next_due, rotate, assignee_id) VALUES (?, ?, ?, ?, ?, 1, ?)');

  const pickColor = () => DEFAULT_COLORS[memberCount.get().n % DEFAULT_COLORS.length];

  /** Startaufgaben passend zur Haushaltsform anlegen. */
  function createStarterChores(mode, adultIds, kidIds) {
    STARTER_CHORES[mode].forEach(([title, icon, points, interval, who], i) => {
      const ids = who === 'kids' ? kidIds : who === 'adults' ? adultIds : [...adultIds, ...kidIds];
      if (who === 'kids' && !kidIds.length) return; // keine Kinder -> keine Kinderaufgaben
      const info = insertChore.run(title, icon, points, interval, addDays(today(), i % 4), ids[0] ?? null);
      ids.forEach((id, pos) => addChoreMember.run(Number(info.lastInsertRowid), id, pos));
    });
  }

  router.get('/status', (req, res) => {
    const setupDone = memberCount.get().n > 0;
    res.json({
      setupDone,
      household: setupDone ? readHousehold(db) : null,
      members: setupDone ? loginTiles.all() : [],
      kids: setupDone ? kidTiles.all() : [], // Kinder mit PIN
      me: auth.currentMember(req)
    });
  });

  router.post('/setup', (req, res) => {
    const body = req.body || {};
    const householdName = cleanText(body.household, 60);
    const mode = MODES.includes(body.mode) ? body.mode : 'wg';
    if (!householdName) throw badRequest('Bitte gib deinem Haushalt einen Namen.');
    const p = readProfile(body);
    const kids = mode === 'familie' && Array.isArray(body.kids) ? body.kids.slice(0, MAX_CHILDREN) : [];
    const kidProfiles = kids.map((k, i) => ({
      name: cleanText(k?.name, 40) || `Kind ${i + 1}`,
      emoji: cleanEmoji(k?.emoji, '🧒'),
      color: validColor(k?.color) ? k.color : DEFAULT_COLORS[(i + 1) % DEFAULT_COLORS.length]
    }));

    const id = db.transaction(() => {
      if (memberCount.get().n > 0) throw conflict('Nestwerk ist bereits eingerichtet.');
      insertHousehold.run(householdName, mode, splitDefault(mode) ? 1 : 0, 'dinner');
      const info = insertMember.run(p.name, p.emoji, p.color || DEFAULT_COLORS[0], hashPassword(p.password), 'admin', 'adult');
      const adminId = Number(info.lastInsertRowid);
      // Kinder: kein Passwort, kein Login – Eltern tragen für sie ein
      const kidIds = kidProfiles.map((k) => Number(insertMember.run(k.name, k.emoji, k.color, '', 'member', 'child').lastInsertRowid));
      if (body.starter !== false) createStarterChores(mode, [adminId], kidIds);
      return adminId;
    })();
    const verb = { familie: 'hat die Familie', paar: 'hat euer Zuhause', wg: 'hat die WG', single: 'hat' }[mode];
    if (mode !== 'single') activity(id, '🏡', `${p.name} ${verb} „${householdName}“ in Nestwerk eingerichtet`);
    auth.startSession(res, id);
    res.status(201).json({ ok: true });
  });

  router.post('/login', (req, res) => {
    const memberId = parseId(req.body?.member_id);
    const key = `${req.ip}|${memberId}`;
    loginLimiter.check(key);
    const member = memberId && getMemberForLogin.get(memberId);
    if (!member || !verifyPassword(String(req.body?.password ?? ''), member.password_hash)) {
      loginLimiter.fail(key);
      throw badRequest('Das Passwort stimmt nicht.');
    }
    loginLimiter.reset(key);
    auth.startSession(res, member.id);
    res.json({ ok: true });
  });

  // Kinder melden sich mit einer 4-stelligen PIN an (gleiche Bremse gegen Raten wie beim Passwort)
  router.post('/kid-login', (req, res) => {
    const memberId = parseId(req.body?.member_id);
    const key = `${req.ip}|kid|${memberId}`;
    loginLimiter.check(key);
    const kid = memberId && getKidForLogin.get(memberId);
    if (!kid || !verifyPassword(String(req.body?.pin ?? ''), kid.password_hash)) {
      loginLimiter.fail(key);
      throw badRequest('Die PIN stimmt nicht.');
    }
    loginLimiter.reset(key);
    auth.startSession(res, kid.id);
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    auth.endSession(req, res);
    res.json({ ok: true });
  });

  router.get('/invite/:token', (req, res) => {
    const invite = findInvite.get(hashToken(req.params.token), new Date().toISOString());
    res.json({ valid: Boolean(invite), household: invite ? readHousehold(db) : null });
  });

  router.post('/join', (req, res) => {
    const body = req.body || {};
    const p = readProfile(body);
    const id = db.transaction(() => {
      const invite = findInvite.get(hashToken(String(body.token ?? '')), new Date().toISOString());
      if (!invite) throw badRequest('Die Einladung ist ungültig oder abgelaufen.');
      if (nameTaken.get(p.name, 0)) throw conflict('Diesen Namen gibt es im Haushalt schon.');
      const adultsBefore = activeAdults.all().map((m) => m.id);
      const info = insertMember.run(p.name, p.emoji, p.color || pickColor(), hashPassword(p.password), 'member', 'adult');
      const memberId = Number(info.lastInsertRowid);
      useInvite.run(memberId, invite.id);
      // Bei Aufgaben, an denen alle Erwachsenen beteiligt sind, gehört die neue Person automatisch dazu.
      for (const { id: choreId } of activeChores.all()) {
        const rows = choreMemberIds.all(choreId);
        const ids = rows.map((r) => r.member_id);
        if (adultsBefore.length && adultsBefore.every((a) => ids.includes(a))) {
          addChoreMember.run(choreId, memberId, rows.length ? rows[rows.length - 1].position + 1 : 0);
        }
      }
      return memberId;
    })();
    activity(id, '🎉', `${p.name} ist dazugekommen. Willkommen!`);
    auth.startSession(res, id);
    res.status(201).json({ ok: true });
  });

  return router;
}

function memberRoutes({ db, auth, activity }) {
  const router = express.Router();
  const allMembers = db.prepare("SELECT id, name, emoji, color, role, kind, active, created_at, (kind = 'child' AND password_hash != '') AS has_pin FROM members ORDER BY active DESC, kind, id");
  const setPin = db.prepare("UPDATE members SET password_hash = ? WHERE id = ? AND kind = 'child'");
  const updateProfile = db.prepare('UPDATE members SET name = ?, emoji = ?, color = ? WHERE id = ?');
  const getMember = db.prepare('SELECT * FROM members WHERE id = ?');
  const setPassword = db.prepare('UPDATE members SET password_hash = ? WHERE id = ?');
  const deleteSessions = db.prepare('DELETE FROM sessions WHERE member_id = ?');
  const setRole = db.prepare('UPDATE members SET role = ? WHERE id = ?');
  const adminCount = db.prepare("SELECT COUNT(*) AS n FROM members WHERE role = 'admin' AND active = 1");
  const childCount = db.prepare("SELECT COUNT(*) AS n FROM members WHERE kind = 'child' AND active = 1");
  const deactivate = db.prepare('UPDATE members SET active = 0 WHERE id = ?');
  const nameTaken = db.prepare('SELECT 1 FROM members WHERE active = 1 AND lower(name) = lower(?) AND id != ?');
  const insertChild = db.prepare("INSERT INTO members(name, emoji, color, password_hash, role, kind) VALUES (?, ?, ?, '', 'member', 'child')");
  const balanceOf = db.prepare(`
    SELECT
      (SELECT COALESCE(SUM(amount_cents), 0) FROM expenses WHERE paid_by = ?) -
      (SELECT COALESCE(SUM(share_cents), 0) FROM expense_shares WHERE member_id = ?) AS balance
  `);
  const removeFromChores = db.prepare('DELETE FROM chore_members WHERE member_id = ?');
  const clearAssignee = db.prepare('UPDATE chores SET assignee_id = NULL WHERE assignee_id = ?');

  router.get('/', (_req, res) => res.json(allMembers.all()));

  router.patch('/me', (req, res) => {
    const body = req.body || {};
    const me = getMember.get(req.member.id);
    const name = body.name === undefined ? me.name : cleanText(body.name, 40);
    if (!name) throw badRequest('Bitte gib einen Namen ein.');
    if (nameTaken.get(name, me.id)) throw conflict('Diesen Namen gibt es im Haushalt schon.');
    updateProfile.run(name, body.emoji === undefined ? me.emoji : cleanEmoji(body.emoji, me.emoji), validColor(body.color) ? body.color : me.color, me.id);
    res.json({ ok: true });
  });

  router.post('/me/password', (req, res) => {
    const { current, next } = req.body || {};
    const me = getMember.get(req.member.id);
    if (!verifyPassword(String(current ?? ''), me.password_hash)) throw badRequest('Das aktuelle Passwort stimmt nicht.');
    if (String(next ?? '').length < MIN_PASSWORD) throw badRequest(`Das neue Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`);
    db.transaction(() => {
      setPassword.run(hashPassword(String(next)), me.id);
      deleteSessions.run(me.id);
    })();
    auth.startSession(res, me.id);
    res.json({ ok: true });
  });

  router.post('/children', auth.requireAdmin, (req, res) => {
    const name = cleanText(req.body?.name, 40);
    if (!name) throw badRequest('Bitte gib einen Namen ein.');
    if (nameTaken.get(name, 0)) throw conflict('Diesen Namen gibt es im Haushalt schon.');
    if (childCount.get().n >= MAX_CHILDREN) throw badRequest(`Höchstens ${MAX_CHILDREN} Kinderprofile.`);
    const color = validColor(req.body?.color) ? req.body.color : DEFAULT_COLORS[(childCount.get().n + 1) % DEFAULT_COLORS.length];
    const pin = readPin(req.body?.pin);
    const info = insertChild.run(name, cleanEmoji(req.body?.emoji, '🧒'), color);
    if (pin) setPin.run(hashPassword(pin), info.lastInsertRowid);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  router.patch('/:id', auth.requireAdmin, (req, res) => {
    const target = getMember.get(parseId(req.params.id));
    if (!target || !target.active) throw notFound('Mitglied nicht gefunden.');
    const body = req.body || {};
    if (target.kind === 'child') {
      const name = body.name === undefined ? target.name : cleanText(body.name, 40);
      if (!name) throw badRequest('Bitte gib einen Namen ein.');
      if (nameTaken.get(name, target.id)) throw conflict('Diesen Namen gibt es im Haushalt schon.');
      // pin: "1234" setzen, "" bzw. null entfernen, weglassen = unverändert
      const pin = body.pin === undefined ? undefined : readPin(body.pin);
      updateProfile.run(name, body.emoji === undefined ? target.emoji : cleanEmoji(body.emoji, target.emoji), validColor(body.color) ? body.color : target.color, target.id);
      if (pin !== undefined) {
        setPin.run(pin ? hashPassword(pin) : '', target.id);
        if (!pin) deleteSessions.run(target.id);
      }
      return res.json({ ok: true });
    }
    if (!['admin', 'member'].includes(body.role)) throw badRequest('Ungültige Rolle.');
    if (body.role === 'member' && target.role === 'admin' && adminCount.get().n <= 1) throw conflict('Es muss mindestens einen Admin geben.');
    setRole.run(body.role, target.id);
    res.json({ ok: true });
  });

  router.delete('/:id', auth.requireAdmin, (req, res) => {
    const target = getMember.get(parseId(req.params.id));
    if (!target || !target.active) throw notFound('Mitglied nicht gefunden.');
    if (target.id === req.member.id) throw conflict('Du kannst dich nicht selbst entfernen.');
    if (target.role === 'admin' && adminCount.get().n <= 1) throw conflict('Der letzte Admin kann nicht entfernt werden.');
    if (balanceOf.get(target.id, target.id).balance !== 0) throw conflict(`${target.name} hat noch offene Beträge. Bitte erst ausgleichen.`);
    db.transaction(() => {
      deactivate.run(target.id);
      deleteSessions.run(target.id);
      removeFromChores.run(target.id);
      clearAssignee.run(target.id);
    })();
    if (target.kind === 'adult') activity(req.member.id, '👋', `${target.name} ist ausgezogen`);
    res.status(204).end();
  });

  return router;
}

function inviteRoutes({ db, auth }) {
  const router = express.Router();
  const insertInvite = db.prepare('INSERT INTO invites(token_hash, created_by, expires_at) VALUES (?, ?, ?)');
  const openInvites = db.prepare(`
    SELECT i.id, i.expires_at, i.created_at, m.name AS created_by_name
    FROM invites i LEFT JOIN members m ON m.id = i.created_by
    WHERE i.used_by IS NULL AND i.expires_at > ? ORDER BY i.id DESC
  `);
  const deleteInvite = db.prepare('DELETE FROM invites WHERE id = ? AND used_by IS NULL');

  router.use(auth.requireAdmin);
  router.get('/', (_req, res) => res.json(openInvites.all(new Date().toISOString())));
  router.post('/', (req, res) => {
    const token = newToken();
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
    insertInvite.run(hashToken(token), req.member.id, expiresAt);
    // Der Klartext-Token existiert nur in dieser Antwort – gespeichert wird der Hash.
    res.status(201).json({ token, path: `/einladung/${token}`, expires_at: expiresAt });
  });
  router.delete('/:id', (req, res) => {
    deleteInvite.run(parseId(req.params.id));
    res.status(204).end();
  });
  return router;
}

function householdRoutes({ db, auth }) {
  const router = express.Router();
  const update = db.prepare('UPDATE household SET name = ?, mode = ?, split_expenses = ?, meal_slots = ?, kid_approval = ? WHERE id = 1');

  router.get('/', (_req, res) => res.json(readHousehold(db)));

  router.patch('/', auth.requireAdmin, (req, res) => {
    const current = readHousehold(db);
    const body = req.body || {};
    const name = body.name === undefined ? current.name : cleanText(body.name, 60);
    if (!name) throw badRequest('Bitte gib einen Namen ein.');
    const mode = body.mode === undefined ? current.mode : body.mode;
    if (!MODES.includes(mode)) throw badRequest('Unbekannte Haushaltsform.');
    // Beim Wechsel der Haushaltsform gilt deren Standard, außer es wurde ausdrücklich etwas angegeben
    const split = body.split_expenses !== undefined ? Boolean(body.split_expenses) : mode !== current.mode ? splitDefault(mode) : current.split_expenses;
    const slots = Array.isArray(body.meal_slots) ? SLOTS.filter((s) => body.meal_slots.includes(s)) : current.meal_slots;
    if (!slots.length) throw badRequest('Wähle mindestens eine Mahlzeit für den Essensplan.');
    const approval = body.kid_approval === undefined ? current.kid_approval : Boolean(body.kid_approval);
    update.run(name, mode, split ? 1 : 0, slots.join(','), approval ? 1 : 0);
    res.json(readHousehold(db));
  });

  return router;
}

module.exports = { accountRoutes, memberRoutes, inviteRoutes, householdRoutes };
