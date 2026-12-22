'use strict';

/**
 * Einkaufsliste
 *   GET    /api/shopping            – offene Artikel, erledigte (letzte 7 Tage), Vorschläge
 *   POST   /api/shopping            – { name, note } (steht es schon offen drauf, wird nichts doppelt angelegt)
 *   PATCH  /api/shopping/:id        – { name?, note?, done? }
 *   DELETE /api/shopping/:id
 *   POST   /api/shopping/clear-done – erledigte Artikel entfernen
 */

const express = require('express');
const { badRequest, notFound, parseId, cleanText } = require('../validation');
const { createShoppingService, keyOf } = require('../shopping-service');

module.exports = function shoppingRoutes({ db }) {
  const router = express.Router();
  const shopping = createShoppingService(db);

  const openItems = db.prepare('SELECT * FROM shopping_items WHERE done = 0 ORDER BY id DESC');
  const doneItems = db.prepare("SELECT * FROM shopping_items WHERE done = 1 AND done_at >= datetime('now', '-7 days') ORDER BY done_at DESC LIMIT 50");
  const history = db.prepare('SELECT key, name FROM shopping_history ORDER BY times DESC, last_added DESC LIMIT 40');
  const suggestions = () => {
    const open = new Set(openItems.all().map((i) => keyOf(i.name)));
    return history.all().filter((h) => !open.has(h.key)).slice(0, 14).map((h) => h.name);
  };
  const getItem = db.prepare('SELECT * FROM shopping_items WHERE id = ?');
  const updateItem = db.prepare('UPDATE shopping_items SET name = ?, note = ?, done = ?, done_by = ?, done_at = ? WHERE id = ?');
  const deleteItem = db.prepare('DELETE FROM shopping_items WHERE id = ?');
  const clearDone = db.prepare('DELETE FROM shopping_items WHERE done = 1');

  router.get('/', (_req, res) => {
    res.json({ open: openItems.all(), done: doneItems.all(), suggestions: suggestions() });
  });

  router.post('/', (req, res) => {
    const name = cleanText(req.body?.name, 80);
    const note = cleanText(req.body?.note, 120);
    if (!name) throw badRequest('Was soll auf die Liste?');
    const { item, duplicate } = db.transaction(() => shopping.add(name, note, req.member.id))();
    if (duplicate) return res.json({ ...item, duplicate: true });
    res.status(201).json(item);
  });

  router.patch('/:id', (req, res) => {
    const item = getItem.get(parseId(req.params.id));
    if (!item) throw notFound('Artikel nicht gefunden.');
    const body = req.body || {};
    const name = body.name === undefined ? item.name : cleanText(body.name, 80);
    const note = body.note === undefined ? item.note : cleanText(body.note, 120);
    if (!name) throw badRequest('Der Artikel braucht einen Namen.');
    const done = body.done === undefined ? Boolean(item.done) : Boolean(body.done);
    const changed = done !== Boolean(item.done);
    updateItem.run(
      name,
      note,
      done ? 1 : 0,
      done ? (changed ? req.member.id : item.done_by) : null,
      done ? (changed ? new Date().toISOString().replace('T', ' ').slice(0, 19) : item.done_at) : null,
      item.id
    );
    res.json(getItem.get(item.id));
  });

  router.delete('/:id', (req, res) => {
    deleteItem.run(parseId(req.params.id));
    res.status(204).end();
  });

  router.post('/clear-done', (_req, res) => {
    const info = clearDone.run();
    res.json({ removed: info.changes });
  });

  return router;
};
