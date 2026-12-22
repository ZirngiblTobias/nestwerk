'use strict';

/** Automatische Meldungen auf der Pinnwand ("Anna hat das Bad geputzt"). */
function createActivity(db) {
  const insert = db.prepare("INSERT INTO posts(member_id, kind, icon, body) VALUES (?, 'activity', ?, ?)");
  return function activity(memberId, icon, body) {
    insert.run(memberId, icon, body.slice(0, 500));
  };
}

module.exports = { createActivity };
