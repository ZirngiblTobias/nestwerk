'use strict';

/**
 * Haushaltsformen und Einstellungen.
 *
 *   familie – Eltern mit Login, Kinder als Profile ohne Login; Ausgaben standardmäßig nicht aufgeteilt
 *   paar    – zwei Erwachsene; Ausgaben werden aufgeteilt
 *   wg      – Mitbewohner; Ausgaben werden aufgeteilt
 *   single  – eine Person; keine Pinnwand, keine Einladungen, Ausgaben nur als Übersicht
 */

const MODES = ['familie', 'paar', 'wg', 'single'];
const SLOTS = ['breakfast', 'lunch', 'dinner'];

/** Standard: Ausgaben aufteilen? */
const splitDefault = (mode) => mode === 'wg' || mode === 'paar';

function readHousehold(db) {
  const row = db.prepare('SELECT name, mode, split_expenses, meal_slots, kid_approval FROM household WHERE id = 1').get();
  if (!row) return null;
  return {
    name: row.name,
    mode: row.mode,
    split_expenses: Boolean(row.split_expenses),
    meal_slots: String(row.meal_slots || 'dinner').split(',').filter((s) => SLOTS.includes(s)),
    kid_approval: Boolean(row.kid_approval)
  };
}

/** Typische Startaufgaben je Haushaltsform. who: all | adults | kids */
const STARTER_CHORES = {
  wg: [
    ['Bad putzen', '🛁', 3, 7, 'all'],
    ['Küche wischen', '🧽', 2, 7, 'all'],
    ['Müll rausbringen', '🗑️', 1, 3, 'all'],
    ['Staubsaugen', '🧹', 2, 7, 'all'],
    ['Altglas wegbringen', '♻️', 1, 14, 'all']
  ],
  paar: [
    ['Bad putzen', '🛁', 3, 7, 'all'],
    ['Staubsaugen', '🧹', 2, 7, 'all'],
    ['Wäsche waschen', '🧺', 2, 4, 'all'],
    ['Müll rausbringen', '🗑️', 1, 3, 'all'],
    ['Betten beziehen', '🛏️', 2, 14, 'all']
  ],
  familie: [
    ['Spülmaschine ausräumen', '🍽️', 1, 1, 'all'],
    ['Zimmer aufräumen', '🧸', 2, 3, 'kids'],
    ['Tisch decken', '🍴', 1, 1, 'kids'],
    ['Wäsche waschen', '🧺', 2, 2, 'adults'],
    ['Bad putzen', '🛁', 3, 7, 'adults'],
    ['Müll rausbringen', '🗑️', 1, 3, 'all']
  ],
  single: [
    ['Bad putzen', '🛁', 3, 7, 'all'],
    ['Staubsaugen', '🧹', 2, 7, 'all'],
    ['Wäsche waschen', '🧺', 2, 7, 'all'],
    ['Pflanzen gießen', '🪴', 1, 3, 'all'],
    ['Kühlschrank ausmisten', '🧊', 3, 30, 'all']
  ]
};

module.exports = { MODES, SLOTS, splitDefault, readHousehold, STARTER_CHORES };
