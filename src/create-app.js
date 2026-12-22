'use strict';

/**
 * Baut die Express-App zusammen. Reihenfolge der Middleware:
 *   Sicherheitsheader -> /api ohne Cache -> Healthcheck -> CSRF-Schutz -> Backup (großes Limit)
 *   -> JSON-Parser -> öffentliche Konto-Routen -> ab hier nur mit Login -> übrige API
 *   -> statische Dateien -> index.html für alle anderen Pfade -> Fehler-Handler
 */

const path = require('node:path');
const express = require('express');
const { openDatabase } = require('./db');
const { todayInTimeZone } = require('./dates');
const { createAuth, createRateLimiter } = require('./auth');
const { createActivity } = require('./activity');
const { securityHeaders, csrfGuard } = require('./security');
const { HttpError } = require('./validation');

const { accountRoutes, memberRoutes, inviteRoutes, householdRoutes } = require('./routes/account');
const feedRoutes = require('./routes/feed');
const choreRoutes = require('./routes/chores');
const shoppingRoutes = require('./routes/shopping');
const expenseRoutes = require('./routes/expenses');
const { mealRoutes, dishRoutes } = require('./routes/meals');
const kidRoutes = require('./routes/kids');
const rewardRoutes = require('./routes/rewards');
const backupRoutes = require('./routes/backup');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/**
 * Alle Routen-Module, die eine Anmeldung brauchen – auch von der Browser-Demo genutzt.
 * Drittes Feld: true = nur Erwachsene. Kinder-Sitzungen kommen nur an /api/kids.
 */
function protectedRoutes(ctx) {
  return [
    ['/api/kids', kidRoutes(ctx), false],
    ...[
    ['/api/members', memberRoutes(ctx)],
    ['/api/invites', inviteRoutes(ctx)],
    ['/api/household', householdRoutes(ctx)],
    ['/api/feed', feedRoutes(ctx)],
    ['/api/chores', choreRoutes(ctx)],
    ['/api/shopping', shoppingRoutes(ctx)],
    ['/api/expenses', expenseRoutes(ctx)],
    ['/api/meals', mealRoutes(ctx)],
    ['/api/dishes', dishRoutes(ctx)],
    ['/api/rewards', rewardRoutes(ctx)]
    ].map(([mount, router]) => [mount, router, true])
  ];
}

/** Gemeinsamer Kontext: Datenbank, Uhr, Login, Pinnwand-Meldungen. */
function createContext({ dbPath, timeZone = 'Europe/Berlin', now = () => new Date(), secureCookies = false }) {
  const db = openDatabase(dbPath);
  return {
    db,
    today: () => todayInTimeZone(timeZone, now()),
    auth: createAuth(db, { secureCookies }),
    activity: createActivity(db),
    loginLimiter: createRateLimiter()
  };
}

function createApp(options) {
  const ctx = createContext(options);
  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy) app.set('trust proxy', true); // hinter Reverse-Proxy: echte Client-IP für die Login-Bremse

  app.use(securityHeaders());
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', csrfGuard());
  app.use('/api', backupRoutes(ctx));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/auth', accountRoutes(ctx));
  app.use('/api', ctx.auth.requireMember);
  for (const [mount, router, adultsOnly] of protectedRoutes(ctx)) {
    if (adultsOnly) app.use(mount, ctx.auth.requireAdult, router);
    else app.use(mount, router);
  }
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Unbekannter API-Endpunkt.')));

  app.use(express.static(PUBLIC_DIR));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message;
    if (err.type === 'entity.parse.failed') message = 'Ungültige JSON-Daten.';
    if (err.type === 'entity.too.large') message = 'Die Daten sind zu groß.';
    if (status >= 500) {
      console.error(err);
      status = 500;
      message = 'Interner Serverfehler. Details stehen im Server-Log.';
    }
    res.status(status).json({ error: message });
  });

  return { app, ...ctx };
}

module.exports = { createApp, createContext, protectedRoutes };
