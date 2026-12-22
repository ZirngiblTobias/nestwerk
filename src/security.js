'use strict';

/** Browser-Schutzheader und Schutz gegen Anfragen fremder Webseiten (CSRF). */

const { HttpError } = require('./validation');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function securityHeaders() {
  return (_req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  };
}

/**
 * Ändernde API-Anfragen (POST, PATCH, PUT, DELETE) müssen
 *  - JSON senden (ein fremdes HTML-Formular kann das nicht ohne Erlaubnis) und
 *  - falls der Browser einen Origin-Header schickt, von derselben Adresse kommen.
 */
function csrfGuard() {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const type = req.headers['content-type'] || '';
    if (!type.startsWith('application/json')) throw new HttpError(415, 'Anfragen müssen JSON senden.');
    const origin = req.headers.origin;
    if (origin && origin !== 'null') {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        /* ungültig */
      }
      if (host !== req.headers.host) throw new HttpError(403, 'Anfrage von fremder Seite abgelehnt.');
    }
    next();
  };
}

module.exports = { securityHeaders, csrfGuard };
