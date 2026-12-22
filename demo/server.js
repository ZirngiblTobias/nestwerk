'use strict';

/**
 * "Server im Browser" für die Demo: echte Routen aus src/, SQLite als WebAssembly,
 * ein simulierter Cookie für die Anmeldung.
 */

const { createContext, protectedRoutes } = require('../src/create-app');
const { accountRoutes } = require('../src/routes/account');
const backupRoutes = require('../src/routes/backup');

function createDemoServer({ loadCookie, saveCookie }) {
  const ctx = createContext({ dbPath: ':memory:' });
  let cookie = loadCookie() || '';

  const mounts = [
    ['/api', backupRoutes(ctx), false],
    ['/api/auth', accountRoutes(ctx), false],
    ...protectedRoutes(ctx).map(([m, r]) => [m, r, true])
  ];

  function runHandlers(handlers, req, res) {
    for (const handler of handlers) {
      let next = false;
      handler(req, res, (err) => {
        if (err) throw err;
        next = true;
      });
      if (!next) return;
    }
  }

  function handle(method, url, body) {
    const { pathname, searchParams } = new URL(url, 'http://demo.local');
    if (pathname === '/api/health') return { status: 200, body: { ok: true } };
    const req = { method, path: pathname, query: Object.fromEntries(searchParams), body, headers: { cookie }, ip: 'demo' };
    const res = {
      statusCode: 200,
      body: null,
      status(c) { this.statusCode = c; return this; },
      json(d) { this.body = d; return this; },
      end() { return this; },
      setHeader(name, value) {
        if (name.toLowerCase() !== 'set-cookie') return this;
        const [pair] = String(value).split(';');
        cookie = /Max-Age=0/.test(value) ? '' : pair;
        saveCookie(cookie);
        return this;
      }
    };
    try {
      for (const [mount, router, needsLogin] of mounts) {
        if (pathname !== mount && !pathname.startsWith(`${mount}/`)) continue;
        const found = router.match(method, pathname.slice(mount.length) || '/');
        if (!found) continue;
        req.params = found.params;
        if (needsLogin) ctx.auth.requireMember(req, res, () => {});
        runHandlers(found.handlers, req, res);
        return { status: res.statusCode, body: res.body };
      }
      return { status: 404, body: { error: 'Unbekannter API-Endpunkt.' } };
    } catch (err) {
      if (err.status && err.status < 500) return { status: err.status, body: { error: err.message } };
      console.error(err);
      return { status: 500, body: { error: 'Interner Fehler in der Demo.' } };
    }
  }

  return { db: ctx.db, handle, logout: () => { cookie = ''; saveCookie(''); } };
}

module.exports = { createDemoServer };
