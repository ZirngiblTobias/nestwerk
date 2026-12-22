'use strict';

/**
 * Winziger Express-Ersatz für die Browser-Demo: Router mit Pfadparametern.
 * Die Routen aus src/routes/ laufen damit unverändert.
 */

function compile(path) {
  const keys = [];
  const pattern = path
    .replace(/\/$/, '')
    .replace(/\/:([A-Za-z_]+)/g, (_m, key) => {
      keys.push(key);
      return '/([^/]+)';
    });
  return { re: new RegExp(`^${pattern}/?$`), keys };
}

class Router {
  constructor() {
    this.routes = [];
    for (const method of ['get', 'post', 'patch', 'delete', 'put']) {
      this[method] = (path, ...handlers) => {
        this.routes.push({ method: method.toUpperCase(), ...compile(path), handlers });
        return this;
      };
    }
  }

  use() {
    return this;
  }

  /** Sucht die passende Route. Gibt {handlers, params} oder null zurück. */
  match(method, subPath) {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = route.re.exec(subPath);
      if (!m) continue;
      const params = {};
      route.keys.forEach((key, i) => (params[key] = decodeURIComponent(m[i + 1])));
      return { handlers: route.handlers, params };
    }
    return null;
  }
}

const express = () => {
  throw new Error('Die Demo nutzt keine vollständige Express-App.');
};
express.Router = () => new Router();
express.json = () => (_req, _res, next) => next();

module.exports = express;
