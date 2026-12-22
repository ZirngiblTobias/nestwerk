'use strict';

/**
 * Belohnungen verwalten (Eltern)
 *   GET    /api/rewards                          – Belohnungen, offene/letzte Einlösungen, Sterne-Konten der Kinder
 *   POST   /api/rewards                          – { title, icon?, cost }
 *   PATCH  /api/rewards/:id                      – { title?, icon?, cost? }
 *   DELETE /api/rewards/:id                      – ausblenden (Verlauf bleibt)
 *   POST   /api/rewards/:id/redeem               – { member_id } direkt für ein Kind einlösen
 *   POST   /api/rewards/redemptions/:id/approve  – Anfrage eines Kindes bestätigen
 *   POST   /api/rewards/redemptions/:id/reject   – Anfrage ablehnen (Sterne werden wieder frei)
 */

const express = require('express');
const { createRewardsService } = require('../rewards-service');
const { badRequest, notFound, parseId, cleanText, cleanEmoji } = require('../validation');

module.exports = function rewardRoutes({ db, activity }) {
  const router = express.Router();
  const service = createRewardsService(db);

  const activeRewards = db.prepare('SELECT * FROM rewards WHERE active = 1 ORDER BY cost, id');
  const getReward = db.prepare('SELECT * FROM rewards WHERE id = ? AND active = 1');
  const insertReward = db.prepare('INSERT INTO rewards(title, icon, cost) VALUES (?, ?, ?)');
  const updateReward = db.prepare('UPDATE rewards SET title = ?, icon = ?, cost = ? WHERE id = ?');
  const hideReward = db.prepare('UPDATE rewards SET active = 0 WHERE id = ?');
  const children = db.prepare("SELECT id, name FROM members WHERE active = 1 AND kind = 'child' ORDER BY id");
  const getChild = db.prepare("SELECT id, name FROM members WHERE id = ? AND active = 1 AND kind = 'child'");
  const redemptions = db.prepare(`
    SELECT * FROM reward_redemptions
    WHERE status = 'pending' OR id IN (SELECT id FROM reward_redemptions WHERE status != 'pending' ORDER BY id DESC LIMIT 20)
    ORDER BY status = 'pending' DESC, id DESC
  `);
  const getRedemption = db.prepare('SELECT * FROM reward_redemptions WHERE id = ?');
  const insertRedemption = db.prepare(`
    INSERT INTO reward_redemptions(reward_id, member_id, title, icon, cost, status, requested_by, decided_by, decided_at)
    VALUES (?, ?, ?, ?, ?, 'approved', ?, ?, CURRENT_TIMESTAMP)
  `);
  const decide = db.prepare("UPDATE reward_redemptions SET status = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'");

  function readReward(body, existing = null) {
    const title = cleanText(body.title ?? existing?.title, 80);
    const cost = Number(body.cost ?? existing?.cost);
    if (!title) throw badRequest('Wie heißt die Belohnung?');
    if (!Number.isInteger(cost) || cost < 1 || cost > 9999) throw badRequest('Die Sterne müssen zwischen 1 und 9999 liegen.');
    return { title, cost, icon: cleanEmoji(body.icon ?? existing?.icon, '🎁') };
  }

  router.get('/', (_req, res) => {
    res.json({
      rewards: activeRewards.all(),
      redemptions: redemptions.all(),
      balances: children.all().map((c) => service.balanceOf(c.id))
    });
  });

  router.post('/', (req, res) => {
    const r = readReward(req.body || {});
    const info = insertReward.run(r.title, r.icon, r.cost);
    res.status(201).json(getReward.get(info.lastInsertRowid));
  });

  router.patch('/:id', (req, res) => {
    const existing = getReward.get(parseId(req.params.id));
    if (!existing) throw notFound('Belohnung nicht gefunden.');
    const r = readReward(req.body || {}, existing);
    updateReward.run(r.title, r.icon, r.cost, existing.id);
    res.json(getReward.get(existing.id));
  });

  router.delete('/:id', (req, res) => {
    hideReward.run(parseId(req.params.id));
    res.status(204).end();
  });

  router.post('/:id/redeem', (req, res) => {
    const reward = getReward.get(parseId(req.params.id));
    const child = getChild.get(parseId(req.body?.member_id));
    if (!reward) throw notFound('Belohnung nicht gefunden.');
    if (!child) throw badRequest('Bitte ein Kind auswählen.');
    db.transaction(() => {
      const balance = service.balanceOf(child.id);
      if (balance.available < reward.cost) throw badRequest(`${child.name} fehlen noch ${reward.cost - balance.available} Sterne.`);
      insertRedemption.run(reward.id, child.id, reward.title, reward.icon, reward.cost, req.member.id, req.member.id);
    })();
    activity(child.id, reward.icon, `${child.name} hat „${reward.title}“ eingelöst · ⭐ ${reward.cost}`);
    res.status(201).json({ ok: true });
  });

  for (const [action, status] of [['approve', 'approved'], ['reject', 'rejected']]) {
    router.post(`/redemptions/:id/${action}`, (req, res) => {
      const r = getRedemption.get(parseId(req.params.id));
      if (!r || r.status !== 'pending') throw notFound('Keine offene Anfrage gefunden.');
      decide.run(status, req.member.id, r.id);
      if (status === 'approved') {
        const child = getChild.get(r.member_id);
        activity(r.member_id, r.icon, `${child?.name || 'Ein Kind'} hat „${r.title}“ eingelöst · ⭐ ${r.cost}`);
      }
      res.json({ ok: true });
    });
  }

  return router;
};
