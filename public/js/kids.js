// Kinder-Ansicht: große Karten, Sterne sammeln, Belohnungen wünschen.
// Wird statt der normalen App angezeigt, wenn sich ein Kind per PIN angemeldet hat.

import { $, html, element, dueLabel } from './utils.js';
import { get, post } from './api.js';
import { avatar } from './state.js';
import { confirmAction, toast } from './ui.js';

let timer = null;
let onLogout = () => {};

export function renderKidView(logoutHandler) {
  onLogout = logoutHandler;
  const root = $('#kidView');
  root.hidden = false;
  document.body.classList.add('kid-mode');
  load();
  clearInterval(timer);
  timer = setInterval(() => document.visibilityState === 'visible' && !$('#confirmDialog').open && load(), 20_000);
}

export function closeKidView() {
  clearInterval(timer);
  document.body.classList.remove('kid-mode');
  const root = $('#kidView');
  root.hidden = true;
  root.replaceChildren();
}

async function load() {
  try {
    render(await get('/api/kids/me'));
  } catch (err) {
    if (err.status !== 401) toast(err.message, { type: 'error' });
  }
}

function render(data) {
  const root = $('#kidView');
  const { me, stars } = data;
  const due = data.chores.filter((c) => c.next_due <= data.today);
  const later = data.chores.filter((c) => c.next_due > data.today);
  const approval = data.household.kid_approval;

  root.innerHTML = html`
    <header class="kid-head">
      ${avatar(me, 64)}
      <div>
        <p class="kid-hello">Hallo ${me.name}!</p>
        <p class="muted">${due.length ? `${due.length} ${due.length === 1 ? 'Aufgabe wartet' : 'Aufgaben warten'} auf dich` : 'Für heute ist alles erledigt 🎉'}</p>
      </div>
    </header>

    <section class="kid-stars card">
      <span class="kid-stars-icon">⭐</span>
      <div>
        <strong>${stars.available}</strong>
        <span>${stars.available === 1 ? 'Stern' : 'Sterne'} zum Einlösen</span>
      </div>
      ${stars.reserved ? html`<small>+${stars.reserved} für Wünsche reserviert</small>` : ''}
    </section>

    <h2 class="section-title">Deine Aufgaben</h2>
    <div id="kidChores"></div>

    ${data.pending.length
      ? html`<h2 class="section-title">Wartet auf Mama oder Papa</h2>
        <div class="card list">${data.pending.map((p) => html`
          <div class="item"><span class="emoji-tile">${p.chore_icon || '✅'}</span><div class="item-main"><strong>${p.chore_title}</strong><small>⏳ wird gleich angeschaut · ⭐ ${p.points}</small></div></div>`)}</div>`
      : ''}

    <h2 class="section-title">Belohnungen</h2>
    <div id="kidRewards" class="kid-rewards"></div>

    ${data.redemptions.length
      ? html`<h2 class="section-title">Deine Wünsche</h2>
        <div class="card list">${data.redemptions.map((r) => html`
          <div class="item"><span class="emoji-tile">${r.icon}</span><div class="item-main"><strong>${r.title}</strong><small>${{ pending: '⏳ angefragt', approved: '✅ eingelöst', rejected: '✖️ diesmal nicht' }[r.status]} · ⭐ ${r.cost}</small></div></div>`)}</div>`
      : ''}

    <button type="button" class="btn btn-ghost btn-block" id="kidLogout" style="margin-top:28px">Tschüss 👋</button>`;

  // Aufgaben
  const box = $('#kidChores', root);
  if (!data.chores.length) {
    box.innerHTML = html`<div class="card empty"><span class="big">🌈</span><strong>Keine Aufgaben</strong>Gerade gibt es nichts für dich zu tun.</div>`;
  } else {
    for (const c of [...due, ...later]) box.append(choreCard(c, data, approval));
  }

  // Belohnungen
  const rewards = $('#kidRewards', root);
  if (!data.rewards.length) {
    rewards.innerHTML = html`<div class="card empty" style="grid-column:1/-1"><span class="big">🎁</span><strong>Noch keine Belohnungen</strong>Frag Mama oder Papa, ob sie welche anlegen.</div>`;
  } else {
    for (const r of data.rewards) rewards.append(rewardCard(r, stars.available));
  }

  $('#kidLogout', root).addEventListener('click', async () => {
    await post('/api/auth/logout').catch(() => {});
    onLogout();
  });
}

function choreCard(c, data, approval) {
  const due = dueLabel(c.next_due, data.today);
  const isDue = c.next_due <= data.today;
  const card = element(html`
    <article class="card kid-chore ${isDue ? '' : 'later'}">
      <span class="kid-chore-icon">${c.icon}</span>
      <div class="kid-chore-main">
        <strong>${c.title}</strong>
        <span><span class="badge ${due.tone ? `badge-${due.tone}` : ''}">${due.label}</span> <span class="badge badge-warn">⭐ ${c.points}</span></span>
      </div>
      <button type="button" class="kid-done">Fertig!</button>
    </article>`);
  card.querySelector('.kid-done').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await post(`/api/kids/chores/${c.id}/done`);
      celebrate(btn, c.points);
      toast(approval ? `Super gemacht! Mama oder Papa schauen gleich drüber.` : `Super gemacht! ⭐ ${c.points} für dich`);
      setTimeout(load, 700);
    } catch (err) {
      btn.disabled = false;
      toast(err.message, { type: 'error' });
    }
  });
  return card;
}

function rewardCard(r, available) {
  const missing = r.cost - available;
  const card = element(html`
    <article class="card kid-reward">
      <span class="kid-reward-icon">${r.icon}</span>
      <strong>${r.title}</strong>
      <span class="kid-reward-cost">⭐ ${r.cost}</span>
      ${missing > 0
        ? html`<div class="progress-mini"><span style="width:${Math.max(4, (available / r.cost) * 100)}%"></span></div><small>noch ${missing} ⭐</small>`
        : html`<button type="button" class="btn btn-primary btn-sm">Einlösen</button>`}
    </article>`);
  card.querySelector('button')?.addEventListener('click', async () => {
    const ok = await confirmAction(`Möchtest du „${r.title}“ für ${r.cost} Sterne? Mama oder Papa bestätigen das dann.`, {
      title: `${r.icon} Einlösen?`,
      ok: 'Ja, bitte!',
      danger: false
    });
    if (!ok) return;
    try {
      await post(`/api/kids/rewards/${r.id}/redeem`);
      toast('Wunsch ist abgeschickt! 🎁');
      load();
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  });
  return card;
}

/** Kleine Sternen-Explosion am Knopf. */
function celebrate(anchor, count) {
  const rect = anchor.getBoundingClientRect();
  const n = Math.min(12, 4 + count * 2);
  for (let i = 0; i < n; i++) {
    const star = document.createElement('span');
    star.className = 'burst';
    star.textContent = i % 3 ? '⭐' : '✨';
    star.style.left = `${rect.left + rect.width / 2}px`;
    star.style.top = `${rect.top + rect.height / 2}px`;
    star.style.setProperty('--dx', `${(Math.random() - 0.5) * 220}px`);
    star.style.setProperty('--dy', `${-60 - Math.random() * 160}px`);
    document.body.append(star);
    setTimeout(() => star.remove(), 1100);
  }
}

