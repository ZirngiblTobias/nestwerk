'use strict';

/**
 * NUR FÜR DIE BROWSER-DEMO: vereinfachter Ersatz für src/crypto-utils.js.
 * Die Demo läuft komplett im Browser mit Beispieldaten – echte Sicherheit ist
 * hier weder nötig noch möglich. Der echte Server nutzt scrypt und Zufalls-Tokens.
 */

const random = () =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

module.exports = {
  hashPassword: (password) => `demo$${password}`,
  verifyPassword: (password, stored) => stored === `demo$${password}`,
  newToken: () => random().replace(/-/g, ''),
  hashToken: (token) => `t${token}`
};
