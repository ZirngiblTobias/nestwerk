'use strict';

/**
 * Pinnwand
 *   GET    /api/feed?before=<id>        – neueste 40 Einträge (angepinnte zuerst)
 *   POST   /api/feed                    – { body }
 *   DELETE /api/feed/:id                – eigener Beitrag (Admins: jeder)
 *   POST   /api/feed/:id/pin            – an-/abpinnen
 *   POST   /api/feed/:id/reactions      – { emoji } an/aus
 */

const express = require('express');
const { badRequest, notFound, forbidden, parseId, cleanText } = require('../validation');

const REACTIONS = ['👍', '❤️', '😂', '🎉', '🙏', '😮'];
const PAGE_SIZE = 40;

module.exports = function feedRoutes({ db }) {
  const router = express.Router();

  const pinnedPosts = db.prepare('SELECT * FROM posts WHERE pinned = 1 ORDER BY id DESC');
  const recentPosts = db.prepare('SELECT * FROM posts WHERE pinned = 0 AND id < ? ORDER BY id DESC LIMIT ?');
  const reactionsFor = db.prepare('SELECT post_id, member_id, emoji FROM post_reactions WHERE post_id IN (SELECT value FROM json_each(?))');
  const insertPost = db.prepare("INSERT INTO posts(member_id, kind, body) VALUES (?, 'post', ?)");
  const getPost = db.prepare('SELECT * FROM posts WHERE id = ?');
  const deletePost = db.prepare('DELETE FROM posts WHERE id = ?');
  const setPinned = db.prepare('UPDATE posts SET pinned = ? WHERE id = ?');
  const hasReaction = db.prepare('SELECT 1 FROM post_reactions WHERE post_id = ? AND member_id = ? AND emoji = ?');
  const addReaction = db.prepare('INSERT INTO post_reactions(post_id, member_id, emoji) VALUES (?, ?, ?)');
  const removeReaction = db.prepare('DELETE FROM post_reactions WHERE post_id = ? AND member_id = ? AND emoji = ?');

  function withReactions(posts) {
    if (!posts.length) return posts;
    const rows = reactionsFor.all(JSON.stringify(posts.map((p) => p.id)));
    const byPost = new Map();
    for (const r of rows) {
      if (!byPost.has(r.post_id)) byPost.set(r.post_id, {});
      (byPost.get(r.post_id)[r.emoji] ||= []).push(r.member_id);
    }
    return posts.map((p) => ({ ...p, reactions: byPost.get(p.id) || {} }));
  }

  router.get('/', (req, res) => {
    const before = parseId(req.query.before) || Number.MAX_SAFE_INTEGER;
    const isFirstPage = !req.query.before;
    const pinned = isFirstPage ? pinnedPosts.all() : [];
    const recent = recentPosts.all(before, PAGE_SIZE + 1);
    const hasMore = recent.length > PAGE_SIZE;
    res.json({
      pinned: withReactions(pinned),
      posts: withReactions(recent.slice(0, PAGE_SIZE)),
      hasMore,
      reactions: REACTIONS
    });
  });

  router.post('/', (req, res) => {
    const body = cleanText(req.body?.body, 2000);
    if (!body) throw badRequest('Schreib erst etwas.');
    const info = insertPost.run(req.member.id, body);
    res.status(201).json(getPost.get(info.lastInsertRowid));
  });

  router.delete('/:id', (req, res) => {
    const post = getPost.get(parseId(req.params.id));
    if (!post) throw notFound('Beitrag nicht gefunden.');
    if (post.member_id !== req.member.id && req.member.role !== 'admin') throw forbidden('Du kannst nur deine eigenen Beiträge löschen.');
    deletePost.run(post.id);
    res.status(204).end();
  });

  router.post('/:id/pin', (req, res) => {
    const post = getPost.get(parseId(req.params.id));
    if (!post) throw notFound('Beitrag nicht gefunden.');
    setPinned.run(post.pinned ? 0 : 1, post.id);
    res.json({ pinned: !post.pinned });
  });

  router.post('/:id/reactions', (req, res) => {
    const post = getPost.get(parseId(req.params.id));
    const emoji = req.body?.emoji;
    if (!post) throw notFound('Beitrag nicht gefunden.');
    if (!REACTIONS.includes(emoji)) throw badRequest('Unbekannte Reaktion.');
    if (hasReaction.get(post.id, req.member.id, emoji)) removeReaction.run(post.id, req.member.id, emoji);
    else addReaction.run(post.id, req.member.id, emoji);
    res.json({ ok: true });
  });

  return router;
};
