'use strict';

/**
 * Passwörter und Sitzungs-Tokens.
 *
 * - Passwörter werden nie im Klartext gespeichert, sondern mit scrypt
 *   (absichtlich langsames Verfahren + zufälliges Salz) gehasht.
 * - Sitzungs-Tokens sind 32 zufällige Bytes. In der Datenbank liegt nur ihr
 *   SHA-256-Hash: Wer die Datenbank kopiert, kann sich damit nicht anmelden.
 *
 * (Die Browser-Demo ersetzt diese Datei durch demo/shims/crypto-utils.js.)
 */

const crypto = require('node:crypto');

const KEY_LENGTH = 32;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltB64, hashB64] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const newToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

module.exports = { hashPassword, verifyPassword, newToken, hashToken };
