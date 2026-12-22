// Pinnwand: Beiträge schreiben, reagieren, anpinnen – dazwischen automatische Meldungen.

import { $, $$, html, element, icon, timeAgo } from '../utils.js';
import { get, post, del } from '../api.js';
import { state, avatar, memberById, refresh } from '../state.js';
import { attempt, confirmAction, toast } from '../ui.js';

export const title = 'Pinnwand';
export const fab = null; // Schreiben passiert direkt oben im Eingabefeld

let reactionList = [];
let olderPosts = [];

export async function load() {
  olderPosts = [];
  return get('/api/feed');
}

export function render(root, data) {
  reactionList = data.reactions;
  root.innerHTML = html`
    <form class="card composer" id="composer">
      ${avatar(state.me, 44)}
      <textarea name="body" rows="1" maxlength="2000" placeholder="Was gibt's Neues?" aria-label="Neuer Beitrag"></textarea>
      <button class="btn btn-primary" type="submit" aria-label="Posten">${icon('send')}</button>
    </form>
    <div id="pinned"></div>
    <div id="posts"></div>
    <div id="more"></div>`;

  const form = $('#composer', root);
  const textarea = form.body;
  textarea.addEventListener('input', () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = textarea.value.trim();
    if (!body) return;
    const ok = await attempt(async () => {
      await post('/api/feed', { body });
      await refresh();
    });
    if (ok) textarea.value = '';
  });

  const pinnedRoot = $('#pinned', root);
  pinnedRoot.replaceChildren(...data.pinned.map(entry));
  const postsRoot = $('#posts', root);
  const all = [...data.posts, ...olderPosts];
  if (!all.length && !data.pinned.length) {
    postsRoot.innerHTML = html`<div class="empty"><span class="big">📌</span><strong>Noch ist es ruhig hier</strong>Schreib den ersten Beitrag – zum Beispiel „Wer hat Lust auf Pizza am Freitag?“</div>`;
  } else {
    postsRoot.replaceChildren(...all.map(entry));
  }
  renderMore($('#more', root), data.hasMore, all);
}

function renderMore(box, hasMore, all) {
  box.replaceChildren();
  if (!hasMore) return;
  const btn = element(html`<button class="btn btn-ghost btn-block" type="button" style="margin-top:14px">Ältere Einträge laden</button>`);
  btn.addEventListener('click', () =>
    attempt(async () => {
      const last = all[all.length - 1];
      const page = await get(`/api/feed?before=${last.id}`);
      olderPosts.push(...page.posts);
      $('#posts').append(...page.posts.map(entry));
      renderMore(box, page.hasMore, [...all, ...page.posts]);
    })
  );
  box.append(btn);
}

function entry(p) {
  return p.kind === 'activity' ? activity(p) : postCard(p);
}

function activity(p) {
  return element(html`
    <div class="activity">
      <span class="icon">${p.icon || '✨'}</span>
      <span>${p.body}</span>
      <time>${timeAgo(p.created_at)}</time>
    </div>`);
}

function postCard(p) {
  const author = memberById(p.member_id);
  const mine = p.member_id === state.me.id;
  const canDelete = mine || state.me.role === 'admin';
  const card = element(html`
    <article class="card post ${p.pinned ? 'pinned' : ''}">
      <div class="post-head">
        ${avatar(p.member_id, 42)}
        <div class="post-who">
          <strong>${author?.name || 'Ehemaliges Mitglied'}</strong>
          <small>${p.pinned ? '📌 angepinnt · ' : ''}${timeAgo(p.created_at)}</small>
        </div>
        <button class="icon-btn" type="button" data-act="pin" aria-label="${p.pinned ? 'Lösen' : 'Anpinnen'}">${icon(p.pinned ? 'pin-off' : 'pin')}</button>
        ${canDelete ? html`<button class="icon-btn" type="button" data-act="delete" aria-label="Löschen">${icon('trash-2')}</button>` : ''}
      </div>
      <p class="post-body"></p>
      <div class="reactions"></div>
    </article>`);
  card.querySelector('.post-body').textContent = p.body;
  renderReactions(card.querySelector('.reactions'), p);

  card.querySelector('[data-act=pin]').addEventListener('click', () =>
    attempt(async () => {
      await post(`/api/feed/${p.id}/pin`);
      await refresh();
    }, p.pinned ? 'Gelöst' : 'Angepinnt')
  );
  card.querySelector('[data-act=delete]')?.addEventListener('click', async () => {
    if (!(await confirmAction('Diesen Beitrag löschen?', { ok: 'Löschen' }))) return;
    attempt(async () => {
      await del(`/api/feed/${p.id}`);
      await refresh();
    }, 'Gelöscht');
  });
  return card;
}

function renderReactions(box, p) {
  box.replaceChildren();
  for (const [emoji, ids] of Object.entries(p.reactions || {})) {
    const names = ids.map((id) => (id === state.me.id ? 'Du' : memberById(id)?.name || '?')).join(', ');
    const btn = element(html`<button type="button" class="reaction ${ids.includes(state.me.id) ? 'mine' : ''}" title="${names}">${emoji} ${ids.length}</button>`);
    btn.addEventListener('click', () => react(p, emoji));
    box.append(btn);
  }
  const add = element(html`<button type="button" class="reaction reaction-add" aria-label="Reagieren">${icon('smile-plus')}</button>`);
  add.addEventListener('click', () => {
    const existing = box.parentElement.querySelector('.picker');
    if (existing) return existing.remove();
    $$('.picker').forEach((x) => x.remove());
    const picker = element(html`<div class="picker">${reactionList.map((e) => html`<button type="button">${e}</button>`)}</div>`);
    $$('button', picker).forEach((b) => b.addEventListener('click', () => react(p, b.textContent)));
    box.after(picker);
  });
  box.append(add);
}

async function react(p, emoji) {
  try {
    await post(`/api/feed/${p.id}/reactions`, { emoji });
    await refresh();
  } catch (err) {
    toast(err.message, { type: 'error' });
  }
}
