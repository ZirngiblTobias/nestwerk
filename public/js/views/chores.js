// Putzplan: Aufgaben mit Rotation, Punkten und Verlauf.

import { $, $$, html, raw, element, icon, dueLabel, intervalLabel, formatDate, localISO } from '../utils.js';
import { get, post, patch, del } from '../api.js';
import { state, avatar, memberById, activeMembers, nameOf, refresh, mode, terms } from '../state.js';
import { attempt, confirmAction, openSheet, toast, memberChips, wireChips, readChips, wirePressGroup } from '../ui.js';

export const title = 'Putzplan'; // je nach Haushaltsform "Aufgaben" (siehe terms.js)

/** "+3" bzw. "⭐ 3" bei Familien */
const pts = (n) => (terms().pointIcon === '⭐' ? `⭐ ${n}` : `+${n}`);
const solo = () => mode() === 'single';
export const fab = { label: 'Aufgabe', icon: 'plus', onClick: () => choreSheet() };

const CHORE_ICONS = ['🧹', '🧽', '🛁', '🚽', '🍽️', '🍴', '🗑️', '♻️', '🧺', '👕', '🪴', '🐾', '🪟', '🛒', '🧊', '🛏️', '🚿', '🧸', '🦷', '📚', '🚗', '🍳', '🐶', '🧼'];
const INTERVALS = [
  [1, 'Täglich'],
  [3, 'Alle 3 Tage'],
  [7, 'Wöchentlich'],
  [14, 'Alle 2 Wochen'],
  [30, 'Monatlich'],
  [0, 'Einmalig']
];
const EFFORT = ['', 'Mini', 'Leicht', 'Mittel', 'Aufwendig', 'Großprojekt'];

let sub = 'aufgaben';
let scoreRange = 'month';
let last = null;

export const load = () => get('/api/chores');

const family = () => mode() === 'familie';
const REWARD_ICONS = ['🍦', '🎬', '🎮', '📱', '🍕', '🧸', '🎨', '🏊', '🎡', '📚', '🌙', '💶', '🍫', '⚽', '🛝', '🎁'];

/** Zahl an der Tab-Leiste: fällige Aufgaben für mich + offene Meldungen und Wünsche der Kinder. */
export function dueForMe(data) {
  const mine = data.chores.filter((c) => c.next_due <= data.today && (c.assignee_id === state.me.id || c.assignee_id === null)).length;
  return mine + (data.pending?.length || 0) + (data.pending_wishes || 0);
}

export function render(root, data) {
  last = data;
  if (solo() && sub === 'punkte') sub = 'aufgaben';
  if (!family() && sub === 'belohnungen') sub = 'aufgaben';
  root.innerHTML = html`
    <div class="segmented ${family() ? 'small-text' : ''}" role="tablist">
      <button type="button" data-sub="aufgaben" aria-pressed="${sub === 'aufgaben'}">Aufgaben</button>
      ${solo() ? '' : html`<button type="button" data-sub="punkte" aria-pressed="${sub === 'punkte'}">${terms().points}</button>`}
      ${family() ? html`<button type="button" data-sub="belohnungen" aria-pressed="${sub === 'belohnungen'}">Belohnungen${data.pending_wishes ? html` <span class="seg-dot">${data.pending_wishes}</span>` : ''}</button>` : ''}
      <button type="button" data-sub="verlauf" aria-pressed="${sub === 'verlauf'}">Verlauf</button>
    </div>
    <div id="choreBody"></div>`;
  $$('[data-sub]', root).forEach((b) =>
    b.addEventListener('click', () => {
      sub = b.dataset.sub;
      render(root, last);
    })
  );
  const body = $('#choreBody', root);
  if (sub === 'punkte') renderScores(body, data);
  else if (sub === 'belohnungen') renderRewards(body);
  else if (sub === 'verlauf') renderHistory(body, data);
  else renderTasks(body, data);
}

// ---------- Aufgaben ----------

function renderTasks(body, data) {
  renderApprovals(body, data);
  if (!data.chores.length) {
    body.innerHTML = html`<div class="empty"><span class="big">🧹</span><strong>Noch keine Aufgaben</strong>Leg los mit Klassikern wie „Bad putzen“, „Müll rausbringen“ oder „Staubsaugen“.</div>`;
    return;
  }
  const groups = { overdue: [], today: [], soon: [], later: [] };
  for (const c of data.chores) groups[dueLabel(c.next_due, data.today).group].push(c);
  const titles = { overdue: 'Überfällig', today: 'Heute', soon: 'Diese Woche', later: 'Später' };
  for (const [key, list] of Object.entries(groups)) {
    if (!list.length) continue;
    body.append(element(html`<h2 class="section-title">${titles[key]} <span class="count">${list.length}</span></h2>`));
    for (const c of list) body.append(choreCard(c, data));
  }
}

function choreCard(c, data) {
  const due = dueLabel(c.next_due, data.today);
  const assignee = c.assignee_id ? memberById(c.assignee_id) : null;
  const card = element(html`
    <article class="card chore ${due.group === 'overdue' ? 'overdue' : due.group === 'today' ? 'today' : ''}">
      <span class="emoji-tile">${c.icon}</span>
      <div class="chore-main" role="button" tabindex="0" aria-label="${c.title}: Optionen">
        <strong>${c.title}</strong>
        <div class="chore-meta">
          ${solo() ? '' : assignee ? html`${avatar(assignee, 24)}<span class="small">${nameOf(assignee.id)}</span>` : html`<span class="badge">Wer will</span>`}
          <span class="badge ${due.tone ? `badge-${due.tone}` : ''}">${due.label}</span>
          ${solo() ? '' : html`<span class="badge badge-accent">${pts(c.points)}</span>`}
        </div>
      </div>
      <button class="done-btn" type="button" aria-label="${c.title} erledigt">${icon('check')}</button>
    </article>`);
  card.querySelector('.done-btn').addEventListener('click', () => markDone(c));
  const options = () => choreOptions(c);
  card.querySelector('.chore-main').addEventListener('click', options);
  card.querySelector('.chore-main').addEventListener('keydown', (e) => e.key === 'Enter' && options());
  return card;
}

async function markDone(c, memberId = null) {
  try {
    const res = await post(`/api/chores/${c.id}/done`, memberId ? { member_id: memberId } : {});
    await refresh();
    const who = memberId ? ` für ${nameOf(memberId)}` : '';
    toast(`${c.icon} ${c.title} erledigt${who}${solo() ? '' : ` · ${pts(c.points)}`}`, { action: { label: 'Rückgängig', run: () => undo(res.log_id) } });
  } catch (err) {
    toast(err.message, { type: 'error' });
  }
}

async function undo(logId) {
  await attempt(async () => {
    await del(`/api/chores/log/${logId}`);
    await refresh();
  }, 'Rückgängig gemacht');
}

function choreOptions(c) {
  openSheet({
    title: `${c.icon} ${c.title}`,
    body: html`
      <p class="muted" style="margin:-8px 0 18px">${intervalLabel(c.interval_days)} · ${EFFORT[c.points]}${solo() ? '' : ` (${pts(c.points)})`}${c.rotate && c.member_ids.length > 1 ? ' · reihum' : ''}</p>
      ${solo() ? '' : html`<div class="field"><span>Erledigt von …</span></div>${memberChips('doer', [state.me.id], { multi: false })}`}
      <div class="sheet-actions" style="margin-top:16px">
        <button type="button" class="btn btn-good" data-act="done">${icon('check')} Erledigt</button>
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn btn-ghost" data-act="skip">${icon('skip-forward')} Überspringen</button>
        <button type="button" class="btn btn-ghost" data-act="edit">${icon('pencil')} Bearbeiten</button>
      </div>`,
    setup(form, close) {
      wireChips(form);
      form.querySelector('[data-act=done]').addEventListener('click', () => {
        const [doer] = readChips(form, 'doer');
        close();
        markDone(c, doer && doer !== state.me.id ? doer : null);
      });
      form.querySelector('[data-act=skip]').addEventListener('click', async () => {
        close();
        try {
          const res = await post(`/api/chores/${c.id}/skip`);
          await refresh();
          toast(`${c.title} übersprungen`, { action: { label: 'Rückgängig', run: () => undo(res.log_id) } });
        } catch (err) {
          toast(err.message, { type: 'error' });
        }
      });
      form.querySelector('[data-act=edit]').addEventListener('click', () => {
        close();
        choreSheet(c);
      });
    }
  });
}

// ---------- Bestätigungen (von Kindern gemeldet) ----------

function renderApprovals(body, data) {
  if (!data.pending.length && !data.pending_wishes) return;
  const card = element(html`<div class="card approvals"><p class="approvals-title">✋ Wartet auf eure Bestätigung</p><div class="list"></div></div>`);
  const list = card.querySelector('.list');
  for (const log of data.pending) {
    const row = element(html`
      <div class="item">
        ${avatar(log.member_id, 40)}
        <div class="item-main">
          <strong class="truncate">${log.chore_icon} ${log.chore_title}</strong>
          <small>${nameOf(log.member_id)} meldet: erledigt · ${pts(log.points)} · ${formatDate(log.done_on, { weekday: 'short', day: 'numeric', month: 'short' })}</small>
        </div>
        <button type="button" class="icon-btn reject" aria-label="Ablehnen">${icon('x')}</button>
        <button type="button" class="done-btn small" aria-label="Bestätigen">${icon('check')}</button>
      </div>`);
    row.querySelector('.done-btn').addEventListener('click', () =>
      attempt(async () => {
        await post(`/api/chores/log/${log.id}/approve`);
        await refresh();
      }, `Bestätigt · ${pts(log.points)} für ${nameOf(log.member_id)}`)
    );
    row.querySelector('.reject').addEventListener('click', async () => {
      const ok = await confirmAction(`„${log.chore_title}“ ist noch nicht fertig? Die Aufgabe ist dann wieder offen, es gibt keine ${terms().points}.`, {
        title: 'Noch nicht fertig?',
        ok: 'Wieder öffnen'
      });
      if (!ok) return;
      attempt(async () => {
        await post(`/api/chores/log/${log.id}/reject`);
        await refresh();
      }, 'Aufgabe ist wieder offen');
    });
    list.append(row);
  }
  if (data.pending_wishes) {
    const row = element(html`<button type="button" class="item wish-hint"><span class="emoji-tile">🎁</span><span class="item-main"><strong>${data.pending_wishes} ${data.pending_wishes === 1 ? 'Wunsch' : 'Wünsche'} zum Einlösen</strong><small>Unter „Belohnungen“ ansehen</small></span>${icon('chevron-right')}</button>`);
    row.addEventListener('click', () => {
      sub = 'belohnungen';
      refresh();
    });
    list.append(row);
  }
  body.append(card);
}

// ---------- Belohnungen (Familie) ----------

async function renderRewards(body) {
  body.innerHTML = html`<p class="muted" style="padding:20px;text-align:center">Lädt …</p>`;
  let data;
  try {
    data = await get('/api/rewards');
  } catch (err) {
    body.innerHTML = '';
    toast(err.message, { type: 'error' });
    return;
  }
  const pending = data.redemptions.filter((r) => r.status === 'pending');
  const done = data.redemptions.filter((r) => r.status !== 'pending').slice(0, 8);
  body.innerHTML = html`
    ${pending.length ? html`<h2 class="section-title">Wünsche der Kinder <span class="count">${pending.length}</span></h2><div class="card list" id="wishList"></div>` : ''}
    <h2 class="section-title">Sterne-Konten</h2>
    <div class="card list" id="balanceList"></div>
    <div class="section-title"><span>Belohnungen</span><button type="button" class="btn btn-soft btn-sm" data-act="new">${icon('plus')} Belohnung</button></div>
    <div id="rewardList"></div>
    ${done.length ? html`<h2 class="section-title">Zuletzt</h2><div class="card list" id="doneWishes"></div>` : ''}
    <p class="muted small" style="margin:14px 6px">Kinder melden sich mit ihrer PIN an, haken Aufgaben ab und wünschen sich Belohnungen. Die PIN legt ihr unter „Mehr“ im Kinderprofil fest.</p>`;

  const wishList = $('#wishList', body);
  for (const r of pending) {
    const row = element(html`
      <div class="item">
        ${avatar(r.member_id, 40)}
        <div class="item-main"><strong class="truncate">${r.icon} ${r.title}</strong><small>${nameOf(r.member_id)} wünscht sich das · ⭐ ${r.cost}</small></div>
        <button type="button" class="icon-btn reject" aria-label="Ablehnen">${icon('x')}</button>
        <button type="button" class="done-btn small" aria-label="Einlösen">${icon('check')}</button>
      </div>`);
    row.querySelector('.done-btn').addEventListener('click', () =>
      attempt(async () => {
        await post(`/api/rewards/redemptions/${r.id}/approve`);
        await refresh();
      }, `🎁 Eingelöst für ${nameOf(r.member_id)}`)
    );
    row.querySelector('.reject').addEventListener('click', () =>
      attempt(async () => {
        await post(`/api/rewards/redemptions/${r.id}/reject`);
        await refresh();
      }, 'Abgelehnt – die Sterne sind wieder frei')
    );
    wishList.append(row);
  }

  const balanceList = $('#balanceList', body);
  if (!data.balances.length) balanceList.innerHTML = html`<p class="empty" style="padding:20px">Noch keine Kinderprofile – leg sie unter „Mehr“ an.</p>`;
  for (const b of data.balances) {
    balanceList.append(element(html`
      <div class="item">
        ${avatar(b.member_id, 40)}
        <div class="item-main"><strong>${nameOf(b.member_id)}</strong><small>${b.earned} verdient · ${b.spent} eingelöst${b.reserved ? ` · ${b.reserved} reserviert` : ''}</small></div>
        <span class="star-count">⭐ ${b.available}</span>
      </div>`));
  }

  const rewardList = $('#rewardList', body);
  if (!data.rewards.length) {
    rewardList.innerHTML = html`<div class="card empty"><span class="big">🎁</span><strong>Noch keine Belohnungen</strong>Zum Beispiel „Eis essen gehen“ für 10 Sterne oder „30 Minuten länger aufbleiben“ für 5.</div>`;
  } else {
    const card = element(html`<div class="card list"></div>`);
    for (const r of data.rewards) {
      const row = element(html`
        <div class="item">
          <span class="emoji-tile">${r.icon}</span>
          <div class="item-main" role="button" tabindex="0"><strong class="truncate">${r.title}</strong><small>⭐ ${r.cost}</small></div>
          ${data.balances.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="redeem">Einlösen</button>` : ''}
        </div>`);
      row.querySelector('.item-main').addEventListener('click', () => rewardSheet(r));
      row.querySelector('[data-act=redeem]')?.addEventListener('click', () => redeemFor(r, data.balances));
      card.append(row);
    }
    rewardList.append(card);
  }

  const doneList = $('#doneWishes', body);
  for (const r of done) {
    doneList.append(element(html`
      <div class="item">
        <span class="emoji-tile">${r.icon}</span>
        <div class="item-main"><strong class="truncate">${r.title}</strong><small>${nameOf(r.member_id)} · ${r.status === 'approved' ? `eingelöst · ⭐ ${r.cost}` : 'abgelehnt'}</small></div>
      </div>`));
  }

  body.querySelector('[data-act=new]').addEventListener('click', () => rewardSheet(null));
}

function rewardSheet(r) {
  openSheet({
    title: r ? 'Belohnung bearbeiten' : 'Neue Belohnung',
    extraActions: r ? html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Entfernen">${icon('trash-2')}</button>` : '',
    body: html`
      <label class="field"><span>Belohnung</span><input name="title" maxlength="80" value="${r?.title || ''}" placeholder="z. B. Eis essen gehen" required></label>
      <div class="field"><span>Symbol</span></div>
      <div class="emoji-grid">${REWARD_ICONS.map((e) => html`<button type="button" data-icon="${e}" aria-pressed="${e === (r?.icon || '🎁')}">${e}</button>`)}</div>
      <label class="field"><span>Kostet ⭐</span><input name="cost" type="number" inputmode="numeric" min="1" max="9999" value="${r?.cost || 10}" required></label>
      <div class="chips" style="margin:-6px 0 16px">${[5, 10, 20, 50].map((n) => html`<button type="button" class="chip" data-cost="${n}">⭐ ${n}</button>`)}</div>`,
    setup(form, close) {
      wirePressGroup(form, '[data-icon]');
      $$('[data-cost]', form).forEach((b) => b.addEventListener('click', () => (form.cost.value = b.dataset.cost)));
      form.querySelector('[data-act=delete]')?.addEventListener('click', () => {
        close();
        attempt(async () => {
          await del(`/api/rewards/${r.id}`);
          await refresh();
        }, 'Belohnung entfernt');
      });
    },
    async onSubmit(form) {
      const payload = { title: form.title.value, icon: $('[data-icon][aria-pressed="true"]', form)?.dataset.icon, cost: Number(form.cost.value) };
      if (r) await patch(`/api/rewards/${r.id}`, payload);
      else await post('/api/rewards', payload);
      await refresh();
    }
  });
}

/** Eltern lösen direkt für ein Kind ein (z. B. wenn das Kind keine PIN hat). */
function redeemFor(r, balances) {
  const enough = balances.filter((b) => b.available >= r.cost);
  openSheet({
    title: `${r.icon} ${r.title}`,
    submitLabel: 'Einlösen',
    body: html`
      <p class="muted" style="margin:-8px 0 16px">Für wen? Kostet ⭐ ${r.cost}.</p>
      ${enough.length
        ? html`<div class="chips" data-chips="kid">${enough.map((b, i) => html`<button type="button" class="chip" data-id="${b.member_id}" aria-pressed="${i === 0}">${avatar(b.member_id, 24)} ${nameOf(b.member_id)} · ⭐ ${b.available}</button>`)}</div><div style="height:16px"></div>`
        : html`<p class="empty">Noch hat kein Kind genug Sterne.</p>`}`,
    setup: (form) => wireChips(form),
    async onSubmit(form) {
      const [kid] = readChips(form, 'kid');
      if (!kid) throw new Error('Bitte ein Kind auswählen.');
      await post(`/api/rewards/${r.id}/redeem`, { member_id: kid });
      await refresh();
      toast(`🎁 Eingelöst für ${nameOf(kid)}`);
    }
  });
}

// ---------- Anlegen / Bearbeiten ----------

const effortText = (p) => (solo() ? `${EFFORT[p]}` : `${EFFORT[p]} – so viele ${terms().points} gibt es fürs Erledigen`);

function choreSheet(c = null) {
  const interval = c ? c.interval_days : 7;
  const custom = !INTERVALS.some(([d]) => d === interval);
  const members = c ? c.member_ids : activeMembers().map((m) => m.id);
  openSheet({
    title: c ? 'Aufgabe bearbeiten' : 'Neue Aufgabe',
    submitLabel: c ? 'Speichern' : 'Anlegen',
    extraActions: c ? html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Löschen">${icon('trash-2')}</button>` : '',
    body: html`
      <label class="field"><span>Was ist zu tun?</span><input name="title" maxlength="80" value="${c?.title || ''}" placeholder="z. B. Bad putzen" required></label>
      <div class="field"><span>Symbol</span></div>
      <div class="emoji-grid">${CHORE_ICONS.map((e) => html`<button type="button" data-icon="${e}" aria-pressed="${e === (c?.icon || '🧹')}">${e}</button>`)}</div>
      <div class="field"><span>Wie oft?</span></div>
      <div class="chips" style="margin-bottom:10px">
        ${INTERVALS.map(([d, l]) => html`<button type="button" class="chip" data-interval="${d}" aria-pressed="${!custom && d === interval}">${l}</button>`)}
        <button type="button" class="chip" data-interval="custom" aria-pressed="${custom}">Eigene</button>
      </div>
      <label class="field" id="customInterval" ${custom ? '' : raw('hidden')}><span>Alle … Tage</span><input name="days" type="number" inputmode="numeric" min="1" max="365" value="${custom ? interval : 10}"></label>
      <div class="field" style="margin-top:6px"><span>Aufwand</span></div>
      <div class="segmented" style="margin-bottom:6px">
        ${[1, 2, 3, 4, 5].map((p) => html`<button type="button" data-points="${p}" aria-pressed="${p === (c?.points || 2)}">${p}</button>`)}
      </div>
      <p class="hint" id="effortHint" style="margin:4px 2px 16px">${effortText(c?.points || 2)}</p>
      ${solo()
        ? ''
        : html`<div class="field"><span>Wer macht mit?</span></div>
          ${memberChips('members', members)}
          <label class="toggle">
            <span>Reihum wechseln<small>Nach dem Erledigen ist die nächste Person dran</small></span>
            <input type="checkbox" name="rotate" ${c?.rotate === false ? '' : raw('checked')}>
          </label>`}
      <label class="field"><span>Nächstes Mal fällig</span><input name="next_due" type="date" value="${c?.next_due || localISO()}" required></label>`,
    setup(form, close) {
      wireChips(form);
      wirePressGroup(form, '[data-icon]');
      wirePressGroup(form, '[data-interval]', (b) => ($('#customInterval', form).hidden = b.dataset.interval !== 'custom'));
      wirePressGroup(form, '[data-points]', (b) => ($('#effortHint', form).textContent = effortText(Number(b.dataset.points))));
      form.querySelector('[data-act=delete]')?.addEventListener('click', async () => {
        if (!(await confirmAction(`„${c.title}“ löschen? Punkte und Verlauf bleiben erhalten.`, { ok: 'Löschen' }))) return;
        close();
        attempt(async () => {
          await del(`/api/chores/${c.id}`);
          await refresh();
        }, 'Aufgabe gelöscht');
      });
    },
    async onSubmit(form) {
      const sel = $('[data-interval][aria-pressed="true"]', form)?.dataset.interval ?? '7';
      const payload = {
        title: form.title.value,
        icon: $('[data-icon][aria-pressed="true"]', form)?.dataset.icon,
        interval_days: sel === 'custom' ? Number(form.days.value) : Number(sel),
        points: Number($('[data-points][aria-pressed="true"]', form)?.dataset.points || 2),
        member_ids: solo() ? [state.me.id] : readChips(form, 'members'),
        rotate: solo() ? false : form.rotate.checked,
        next_due: form.next_due.value
      };
      if (c) await patch(`/api/chores/${c.id}`, payload);
      else await post('/api/chores', payload);
      await refresh();
      toast(c ? 'Gespeichert' : 'Aufgabe angelegt');
    }
  });
}

// ---------- Punkte ----------

function renderScores(body, data) {
  const rows = [...data.leaderboard[scoreRange]].sort((a, b) => b.points - a.points);
  const max = Math.max(1, ...rows.map((r) => r.points));
  const total = rows.reduce((n, r) => n + r.points, 0);
  body.innerHTML = html`
    <div class="chips" style="margin:18px 0 12px">
      <button type="button" class="chip" data-range="month" aria-pressed="${scoreRange === 'month'}">Dieser Monat</button>
      <button type="button" class="chip" data-range="total" aria-pressed="${scoreRange === 'total'}">Insgesamt</button>
    </div>
    <div class="card podium">
      ${rows.map((r, i) => {
        const m = memberById(r.member_id);
        const share = total ? Math.round((r.points / total) * 100) : 0;
        return html`
          <div class="score">
            <span class="rank">${i === 0 && r.points > 0 ? icon('crown', 'crown') : i + 1}</span>
            ${avatar(m, 40)}
            <div>
              <div class="score-name">${nameOf(r.member_id)} <span class="muted small">· ${r.count}× erledigt · ${share} %</span></div>
              <div class="bar"><span style="width:${(r.points / max) * 100}%;--c:${m?.color || '#999'}"></span></div>
            </div>
            <span class="pts">${terms().pointIcon === '⭐' ? '⭐ ' : ''}${r.points}</span>
          </div>`;
      })}
    </div>
    <p class="muted small" style="margin:12px 6px">${terms().points} gibt es je nach Aufwand (1–5). So sieht man auf einen Blick, ob die Arbeit fair verteilt ist${mode() === 'familie' ? ' – und die Kinder sehen, was sie geschafft haben' : ''}.</p>`;
  $$('[data-range]', body).forEach((b) =>
    b.addEventListener('click', () => {
      scoreRange = b.dataset.range;
      renderScores(body, data);
    })
  );
}

// ---------- Verlauf ----------

function renderHistory(body, data) {
  if (!data.history.length) {
    body.innerHTML = html`<div class="empty"><span class="big">📜</span><strong>Noch nichts erledigt</strong>Hier erscheint, wer wann was gemacht hat.</div>`;
    return;
  }
  const card = element(html`<div class="card list" style="margin-top:18px"></div>`);
  for (const h of data.history) {
    const row = element(html`
      <div class="item">
        <span class="emoji-tile">${h.chore_icon || '✅'}</span>
        <div class="item-main">
          <strong class="truncate">${h.chore_title}</strong>
          <small>${solo() ? '' : `${nameOf(h.member_id)} · `}${h.action === 'done' ? `erledigt${solo() ? '' : ` · ${pts(h.points)}`}` : 'übersprungen'} · ${formatDate(h.done_on, { weekday: 'short', day: 'numeric', month: 'short' })}</small>
        </div>
        ${h.member_id === state.me.id || state.me.role === 'admin' ? html`<button class="icon-btn" type="button" aria-label="Rückgängig">${icon('undo-2')}</button>` : ''}
      </div>`);
    row.querySelector('button')?.addEventListener('click', async () => {
      if (!(await confirmAction(`„${h.chore_title}“ vom ${formatDate(h.done_on)} rückgängig machen?`, { ok: 'Rückgängig', danger: false }))) return;
      undo(h.id);
    });
    card.append(row);
  }
  body.append(card);
}

