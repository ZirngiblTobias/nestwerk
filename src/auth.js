'use strict';

/**
 * Anmeldung über Sitzungs-Cookies.
 *
 * Ablauf: Login prüft das Passwort -> zufälliges Token -> Hash in `sessions`,
 * Token selbst als HttpOnly-Cookie an den Browser. Jede API-Anfrage bringt das
 * Cookie mit; requireMember() schlägt das Mitglied dazu nach.
 */

const { newToken, hashToken } = require('./crypto-utils');
const { unauthorized, forbidden, HttpError } = require('./validation');

const COOKIE_NAME = 'nestwerk_session';
const SESSION_DAYS = 90;

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createAuth(db, { secureCookies = false } = {}) {
  const insertSession = db.prepare('INSERT INTO sessions(token_hash, member_id, expires_at) VALUES (?, ?, ?)');
  const findSession = db.prepare(`
    SELECT m.id, m.name, m.emoji, m.color, m.role, m.kind
    FROM sessions s JOIN members m ON m.id = s.member_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND m.active = 1
  `);
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  function cookie(value, maxAgeSeconds) {
    return [
      `${COOKIE_NAME}=${value}`,
      'Path=/',
      'HttpOnly', // JavaScript im Browser kommt nicht an das Token
      'SameSite=Lax', // Cookie wird bei Anfragen fremder Seiten nicht mitgeschickt
      `Max-Age=${maxAgeSeconds}`,
      secureCookies ? 'Secure' : null // nur über HTTPS senden (bei Reverse-Proxy mit TLS einschalten)
    ]
      .filter(Boolean)
      .join('; ');
  }

  /** Neue Sitzung für ein Mitglied starten und Cookie setzen. */
  function startSession(res, memberId) {
    const token = newToken();
    const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
    deleteExpired.run(new Date().toISOString());
    insertSession.run(hashToken(token), memberId, expires);
    res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86_400));
  }

  function endSession(req, res) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (token) deleteSession.run(hashToken(token));
    res.setHeader('Set-Cookie', cookie('', 0));
  }

  /** Angemeldetes Mitglied oder null. */
  function currentMember(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (!token) return null;
    return findSession.get(hashToken(token), new Date().toISOString()) || null;
  }

  /** Middleware: nur für angemeldete Mitglieder. Setzt req.member. */
  function requireMember(req, _res, next) {
    const member = currentMember(req);
    if (!member) throw unauthorized();
    req.member = member;
    next();
  }

  function requireAdmin(req, _res, next) {
    if (req.member?.role !== 'admin') throw forbidden('Nur Admins dürfen das.');
    next();
  }

  /** Middleware: nur Erwachsene. Kinder-Sitzungen dürfen ausschließlich /api/kids nutzen. */
  function requireAdult(req, _res, next) {
    if (req.member?.kind === 'child') throw forbidden('Dieser Bereich ist für die Eltern.');
    next();
  }

  function requireChild(req, _res, next) {
    if (req.member?.kind !== 'child') throw forbidden('Dieser Bereich ist für Kinder-Profile.');
    next();
  }

  return { startSession, endSession, currentMember, requireMember, requireAdmin, requireAdult, requireChild };
}

/**
 * Einfache Bremse gegen Passwort-Raten: höchstens `max` Fehlversuche pro
 * Schlüssel (IP + Mitglied) in `windowMs`. Liegt nur im Arbeitsspeicher.
 */
function createRateLimiter({ max = 8, windowMs = 15 * 60_000 } = {}) {
  const attempts = new Map();
  return {
    check(key) {
      const now = Date.now();
      const entry = attempts.get(key);
      if (entry && now - entry.first < windowMs && entry.count >= max) {
        const minutes = Math.ceil((windowMs - (now - entry.first)) / 60_000);
        throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${minutes} Minuten erneut versuchen.`);
      }
    },
    fail(key) {
      const now = Date.now();
      const entry = attempts.get(key);
      if (!entry || now - entry.first >= windowMs) attempts.set(key, { first: now, count: 1 });
      else entry.count++;
    },
    reset(key) {
      attempts.delete(key);
    }
  };
}

module.exports = { createAuth, createRateLimiter, parseCookies, COOKIE_NAME };
