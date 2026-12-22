'use strict';

/**
 * Sterne-Konto eines Kindes:
 *   verdient   = Summe der bestätigten Aufgaben-Punkte (chore_log, action = 'done')
 *   ausgegeben = Summe eingelöster Belohnungen (status = 'approved')
 *   reserviert = angefragte, noch nicht entschiedene Belohnungen (status = 'pending')
 *   verfügbar  = verdient − ausgegeben − reserviert
 */
function createRewardsService(db) {
  const earned = db.prepare("SELECT COALESCE(SUM(points), 0) AS n FROM chore_log WHERE member_id = ? AND action = 'done'");
  const byStatus = db.prepare('SELECT COALESCE(SUM(cost), 0) AS n FROM reward_redemptions WHERE member_id = ? AND status = ?');

  function balanceOf(memberId) {
    const e = earned.get(memberId).n;
    const spent = byStatus.get(memberId, 'approved').n;
    const reserved = byStatus.get(memberId, 'pending').n;
    return { member_id: memberId, earned: e, spent, reserved, available: e - spent - reserved };
  }

  return { balanceOf };
}

module.exports = { createRewardsService };
