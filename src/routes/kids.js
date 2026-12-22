'use strict';

/**
 * Kinder-Bereich – nur mit einer Kinder-Sitzung (Anmeldung per PIN) erreichbar.
 * Kinder-Sitzungen dürfen sonst nichts: alle anderen /api-Routen verlangen Erwachsene.
 *
 *   GET  /api/kids/me                       – meine Aufgaben, Sterne, Belohnungen
 *   POST /api/kids/chores/:id/done          – Aufgabe erledigt (je nach Einstellung erst nach Bestätigung)
 *   POST /api/kids/rewards/:id/redeem       – Belohnung anfragen (Eltern bestätigen)
 */

const express = require('express');
const { createChoreService } = require('../chore-service');
const { createRewardsService } = require('../rewards-service');
const { readHousehold } = require('../household');
const { badRequest, notFound, forbidden, parseId } = require('../validation');

module.exports = function kidRoutes({ db, today, auth, activity }) {
  const router = express.Router();
  const chores = createChoreService(db, today);
  const rewards = createRewardsService(db);

  const myChores = db.prepare(`
    SELECT c.* FROM chores c JOIN chore_members cm ON cm.chore_id = c.id
    WHERE c.active = 1 AND cm.member_id = ? ORDER BY c.next_due, c.id
  `);
  const getChore = db.prepare('SELECT * FROM chores WHERE id = ?');
  const isMember = db.prepare('SELECT 1 FROM chore_members WHERE chore_id = ? AND member_id = ?');
  const myPending = db.prepare("SELECT id, chore_title, chore_icon, points, done_on FROM chore_log WHERE member_id = ? AND action = 'pending' ORDER BY id DESC");
  const myRecentDone = db.prepare("SELECT id, chore_title, chore_icon, points, done_on FROM chore_log WHERE member_id = ? AND action = 'done' ORDER BY id DESC LIMIT 10");
  const activeRewards = db.prepare('SELECT * FROM rewards WHERE active = 1 ORDER BY cost, id');
  const getReward = db.prepare('SELECT * FROM rewards WHERE id = ? AND active = 1');
  const myRedemptions = db.prepare("SELECT * FROM reward_redemptions WHERE member_id = ? ORDER BY status = 'pending' DESC, id DESC LIMIT 15");
  const insertRedemption = db.prepare(`
    INSERT INTO reward_redemptions(reward_id, member_id, title, icon, cost, status, requested_by) VALUES (?, ?, ?, ?, ?, 'pending', ?)
  `);

  router.use(auth.requireChild);

  router.get('/me', (req, res) => {
    const todayISO = today();
    const household = readHousehold(db);
    res.json({
      today: todayISO,
      household: { name: household.name, kid_approval: household.kid_approval },
      me: req.member,
      stars: rewards.balanceOf(req.member.id),
      // Mit Rotation nur, wenn ich gerade dran bin (oder niemand zugeteilt ist)
      chores: myChores.all(req.member.id).filter((c) => !c.rotate || c.assignee_id === req.member.id || c.assignee_id === null),
      pending: myPending.all(req.member.id),
      recent: myRecentDone.all(req.member.id),
      rewards: activeRewards.all(),
      redemptions: myRedemptions.all(req.member.id)
    });
  });

  router.post('/chores/:id/done', (req, res) => {
    const chore = getChore.get(parseId(req.params.id));
    if (!chore || !chore.active) throw notFound('Diese Aufgabe gibt es nicht mehr.');
    if (!isMember.get(chore.id, req.member.id)) throw forbidden('Das ist nicht deine Aufgabe.');
    const needsApproval = readHousehold(db).kid_approval;
    const logId = chores.complete(chore, req.member.id, needsApproval ? 'pending' : 'done');
    if (!needsApproval) activity(req.member.id, chore.icon, `${req.member.name} hat „${chore.title}“ erledigt · ⭐ ${chore.points}`);
    res.json({ ok: true, log_id: logId, pending: needsApproval });
  });

  router.post('/rewards/:id/redeem', (req, res) => {
    const reward = getReward.get(parseId(req.params.id));
    if (!reward) throw notFound('Diese Belohnung gibt es nicht mehr.');
    db.transaction(() => {
      const balance = rewards.balanceOf(req.member.id);
      if (balance.available < reward.cost) throw badRequest(`Dir fehlen noch ${reward.cost - balance.available} Sterne.`);
      insertRedemption.run(reward.id, req.member.id, reward.title, reward.icon, reward.cost, req.member.id);
    })();
    res.status(201).json({ ok: true });
  });

  return router;
};
