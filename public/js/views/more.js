// Mehr: Profil, Mitglieder, Einladungen, Design, Backup, Abmelden.

import { $, $$, html, raw, element, icon } from '../utils.js';
import { get, post, patch, del } from '../api.js';
import { state, avatar, isAdmin, refresh, mode, terms } from '../state.js';
import { MODES, SLOT_LABELS } from '../terms.js';
import { COLORS } from '../profile.js';
import { attempt, confirmAction, openSheet, toast } from '../ui.js';
import { profileFields, wireProfile, readProfile } from '../profile.js';

export const title = 'Mehr';
export const fab = null;

let onLogout = () => {};
export const setLogoutHandler = (fn) => (onLogout = fn);

const KID_EMOJIS = ['🦄', '🦖', '🐣', '🐶', '🐱', '🐰', '🐼', '🦁', '🐬', '🚀', '⚽', '🎨', '🧒', '👧', '👦', '👶'];

export async function load() {
  const [members, invites, household] = await Promise.all([
    get('/api/members'),
    isAdmin() ? get('/api/invites') : Promise.resolve([]),
    get('/api/household')
  ]);
  state.members = members;
  state.household = household;
  return { members, invites };
}

export function render(root, data) {
  const active = data.members.filter((m) => m.active);
  const adults = active.filter((m) => m.kind !== 'child');
  const kids = active.filter((m) => m.kind === 'child');
  const t = terms();
  const hh = state.household;
  const theme = currentThemeChoice();
  root.innerHTML = html`
    <button type="button" class="card profile-card" id="editProfile" style="width:100%;text-align:left;border:1px solid var(--line)">
      ${avatar(state.me, 64)}
      <div style="flex:1"><strong>${state.me.name}</strong><span class="muted small">${state.me.role === 'admin' ? 'Admin' : 'Mitglied'} · Profil bearbeiten</span></div>
      ${icon('chevron-right')}
    </button>

    <h2 class="section-title">${hh.name}</h2>
    <button type="button" class="card mode-summary" id="modeBtn" ${isAdmin() ? '' : raw('disabled')}>
      <span class="mode-icon">${MODES[hh.mode].icon}</span>
      <span class="item-main"><strong>${MODES[hh.mode].title}</strong><small>${hh.split_expenses ? 'Ausgaben werden aufgeteilt' : 'Ausgaben als Übersicht'} · Essensplan: ${hh.meal_slots.map((s) => SLOT_LABELS[s]).join(', ')}</small></span>
      ${isAdmin() ? icon('chevron-right') : ''}
    </button>

    ${mode() !== 'single' || adults.length > 1
      ? html`<h2 class="section-title">${t.group} <span class="count">${adults.length}</span></h2><div class="card list" id="memberList"></div>`
      : ''}
    ${isAdmin() && t.invite ? html`<button type="button" class="btn btn-soft btn-block" id="inviteBtn" style="margin-top:12px">${icon('user-plus')} ${t.invite}</button>` : ''}
    <div id="inviteList"></div>

    ${mode() === 'familie' || kids.length
      ? html`<h2 class="section-title">Kinder <span class="count">${kids.length}</span></h2>
        <div class="card list" id="kidList"></div>
        ${isAdmin() ? html`<button type="button" class="btn btn-soft btn-block" id="addKidBtn" style="margin-top:12px">${icon('baby')} Kind hinzufügen</button>` : ''}`
      : ''}

    <h2 class="section-title">Einstellungen</h2>
    <div class="card menu">
      ${isAdmin() ? html`<button type="button" class="menu-item" id="renameBtn"><span class="ico">${icon('house')}</span><span class="label">${mode() === 'single' ? 'Name' : 'Haushaltsname'}</span><span class="value">${hh.name}</span>${icon('chevron-right')}</button>` : ''}
      <button type="button" class="menu-item" id="passwordBtn"><span class="ico">${icon('lock')}</span><span class="label">Passwort ändern</span>${icon('chevron-right')}</button>
      <div class="menu-item" style="cursor:default"><span class="ico">${icon('moon')}</span><span class="label">Design</span></div>
      <div class="segmented" style="margin:0 0 14px">
        <button type="button" data-theme-choice="system" aria-pressed="${theme === 'system'}">Automatisch</button>
        <button type="button" data-theme-choice="light" aria-pressed="${theme === 'light'}">Hell</button>
        <button type="button" data-theme-choice="dark" aria-pressed="${theme === 'dark'}">Dunkel</button>
      </div>
      ${isAdmin()
        ? html`
          <button type="button" class="menu-item" id="backupBtn"><span class="ico">${icon('download')}</span><span class="label">Backup herunterladen</span>${icon('chevron-right')}</button>
          <button type="button" class="menu-item" id="restoreBtn"><span class="ico">${icon('upload')}</span><span class="label">Backup einspielen</span>${icon('chevron-right')}</button>`
        : ''}
      <button type="button" class="menu-item" id="logoutBtn"><span class="ico">${icon('log-out')}</span><span class="label">Abmelden</span></button>
    </div>
    <input type="file" id="restoreFile" accept="application/json,.json" hidden>

    <div class="privacy-note">
      ${icon('shield-check')}
      <div><strong>Eure Daten gehören euch</strong><p>Nestwerk läuft auf eurem eigenen Server. Keine Cloud, kein Tracking, keine Werbung – alles liegt in einer einzigen Datei bei euch.</p></div>
    </div>
    <p class="muted small" style="text-align:center;margin-top:16px">Nestwerk 0.3 · Open Source</p>`;

  if ($('#memberList', root)) renderMembers($('#memberList', root), adults);
  if ($('#kidList', root)) renderKids($('#kidList', root), kids);
  renderInvites($('#inviteList', root), data.invites);
  if (isAdmin()) $('#modeBtn', root).addEventListener('click', modeSheet);
  $('#addKidBtn', root)?.addEventListener('click', () => kidSheet(null));

  $('#editProfile', root).addEventListener('click', profileSheet);
  $('#inviteBtn', root)?.addEventListener('click', createInvite);
  $('#renameBtn', root)?.addEventListener('click', renameSheet);
  $('#passwordBtn', root).addEventListener('click', passwordSheet);
  $('#logoutBtn', root).addEventListener('click', async () => {
    if (!(await confirmAction('Auf diesem Gerät abmelden?', { ok: 'Abmelden', danger: false }))) return;
    await post('/api/auth/logout').catch(() => {});
    onLogout();
  });
  $$('[data-theme-choice]', root).forEach((b) =>
    b.addEventListener('click', () => {
      setTheme(b.dataset.themeChoice);
      $$('[data-theme-choice]', root).forEach((x) => x.setAttribute('aria-pressed', x === b));
    })
  );
  $('#backupBtn', root)?.addEventListener('click', () => (window.location.href = '/api/backup'));
  $('#restoreBtn', root)?.addEventListener('click', () => $('#restoreFile').click());
  $('#restoreFile', root).addEventListener('change', restoreBackup);
}

function renderMembers(box, members) {
  for (const m of members) {
    const row = element(html`
      <div class="item">
        ${avatar(m, 42)}
        <div class="item-main"><strong>${m.name}${m.id === state.me.id ? ' (du)' : ''}</strong><small>seit ${new Date(`${m.created_at.replace(' ', 'T')}Z`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</small></div>
        ${m.role === 'admin' ? html`<span class="badge badge-accent">Admin</span>` : ''}
        ${isAdmin() && m.id !== state.me.id ? html`<button type="button" class="icon-btn" aria-label="Optionen für ${m.name}">${icon('ellipsis')}</button>` : ''}
      </div>`);
    row.querySelector('button')?.addEventListener('click', () => memberOptions(m));
    box.append(row);
  }
}

function memberOptions(m) {
  openSheet({
    title: `${m.emoji} ${m.name}`,
    body: html`
      <div class="sheet-actions" style="flex-direction:column">
        <button type="button" class="btn btn-ghost" data-act="role">${m.role === 'admin' ? 'Admin-Rechte entziehen' : 'Zum Admin machen'}</button>
        <button type="button" class="btn btn-danger" data-act="remove">${terms().remove}</button>
      </div>
      <p class="hint" style="margin-top:12px">Wer entfernt wird, wird abgemeldet. Beiträge, Verlauf und Ausgaben bleiben erhalten. Offene Beträge müssen vorher ausgeglichen sein.</p>`,
    setup(form, close) {
      form.querySelector('[data-act=role]').addEventListener('click', () => {
        close();
        attempt(async () => {
          await patch(`/api/members/${m.id}`, { role: m.role === 'admin' ? 'member' : 'admin' });
          await refresh();
        }, 'Rolle geändert');
      });
      form.querySelector('[data-act=remove]').addEventListener('click', async () => {
        close();
        if (!(await confirmAction(`${m.name} aus dem Haushalt entfernen?`, { ok: 'Entfernen' }))) return;
        attempt(async () => {
          await del(`/api/members/${m.id}`);
          await refresh();
        }, `${m.name} wurde entfernt`);
      });
    }
  });
}

function renderInvites(box, invites) {
  if (!invites.length) return;
  box.append(element(html`<p class="muted small" style="margin:14px 6px 6px">Offene Einladungen</p>`));
  const card = element(html`<div class="card list"></div>`);
  for (const inv of invites) {
    const row = element(html`
      <div class="item">
        <span class="emoji-tile">✉️</span>
        <div class="item-main"><strong>Einladung von ${inv.created_by_name || '?'}</strong><small>gültig bis ${new Date(inv.expires_at).toLocaleDateString('de-DE')}</small></div>
        <button type="button" class="icon-btn" aria-label="Einladung zurückziehen">${icon('trash-2')}</button>
      </div>`);
    row.querySelector('button').addEventListener('click', () =>
      attempt(async () => {
        await del(`/api/invites/${inv.id}`);
        await refresh();
      }, 'Einladung zurückgezogen')
    );
    card.append(row);
  }
  box.append(card);
}

async function createInvite() {
  let invite;
  try {
    invite = await post('/api/invites');
  } catch (err) {
    return toast(err.message, { type: 'error' });
  }
  const url = `${location.origin}${invite.path}`;
  openSheet({
    title: 'Einladungslink',
    body: html`
      <p class="muted" style="margin:-8px 0 14px">${terms().inviteText}</p>
      <div class="invite-box" id="inviteUrl"></div>
      <div class="sheet-actions" style="margin-top:14px">
        <button type="button" class="btn btn-primary" data-act="copy">${icon('copy')} Kopieren</button>
        ${navigator.share ? html`<button type="button" class="btn btn-soft" data-act="share">Teilen</button>` : ''}
      </div>
      <p class="hint" style="margin-top:12px">Der Link funktioniert nur dort, wo euer Server erreichbar ist (z. B. im WLAN oder per VPN).</p>`,
    setup(form) {
      $('#inviteUrl', form).textContent = url;
      form.querySelector('[data-act=copy]').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url);
          toast('Link kopiert');
        } catch {
          toast('Kopieren nicht möglich – bitte den Link markieren.', { type: 'error' });
        }
      });
      form.querySelector('[data-act=share]')?.addEventListener('click', () =>
        navigator.share({ title: 'Einladung zu Nestwerk', text: `Komm in unseren Haushalt „${state.household.name}“ bei Nestwerk:`, url }).catch(() => {})
      );
    }
  });
  refresh();
}

function profileSheet() {
  openSheet({
    title: 'Dein Profil',
    body: profileFields({ name: state.me.name, emoji: state.me.emoji, color: state.me.color, password: false }),
    setup: (form) => wireProfile(form),
    async onSubmit(form) {
      const p = readProfile(form, { password: false });
      await patch('/api/members/me', p);
      Object.assign(state.me, p);
      await refresh();
      toast('Profil gespeichert');
    }
  });
}

function renameSheet() {
  openSheet({
    title: 'Haushaltsname',
    body: html`<label class="field"><span>Name</span><input name="name" maxlength="60" value="${state.household.name}" required></label>`,
    async onSubmit(form) {
      await patch('/api/household', { name: form.name.value });
      state.household.name = form.name.value.trim();
      await refresh();
    }
  });
}

function passwordSheet() {
  openSheet({
    title: 'Passwort ändern',
    body: html`
      <label class="field"><span>Aktuelles Passwort</span><input name="current" type="password" autocomplete="current-password" required></label>
      <label class="field"><span>Neues Passwort (mind. 6 Zeichen)</span><input name="next" type="password" autocomplete="new-password" required></label>
      <label class="field"><span>Neues Passwort wiederholen</span><input name="next2" type="password" autocomplete="new-password" required></label>
      <p class="hint">Danach bist du auf allen anderen Geräten abgemeldet.</p>`,
    async onSubmit(form) {
      if (form.next.value !== form.next2.value) throw new Error('Die neuen Passwörter stimmen nicht überein.');
      await post('/api/members/me/password', { current: form.current.value, next: form.next.value });
      toast('Passwort geändert');
    }
  });
}

async function restoreBackup(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!(await confirmAction('Das Backup ersetzt ALLE Daten und meldet alle ab. Fortfahren?', { ok: 'Einspielen' }))) return;
  try {
    await post('/api/restore', JSON.parse(await file.text()));
    toast('Backup eingespielt – bitte neu anmelden');
    setTimeout(onLogout, 800);
  } catch (err) {
    toast(err instanceof SyntaxError ? 'Die Datei ist kein gültiges Backup.' : err.message, { type: 'error' });
  }
}

// ---------- Kinder ----------

function renderKids(box, kids) {
  if (!kids.length) {
    box.innerHTML = html`<p class="empty" style="padding:20px">Noch keine Kinderprofile.</p>`;
    return;
  }
  for (const k of kids) {
    const row = element(html`
      <div class="item">
        ${avatar(k, 42)}
        <div class="item-main"><strong>${k.name}</strong><small>${k.has_pin ? '🔢 meldet sich mit PIN an' : 'ohne PIN · Eltern tragen ein'}</small></div>
        ${isAdmin() ? html`<button type="button" class="icon-btn" aria-label="${k.name} bearbeiten">${icon('pencil')}</button>` : ''}
      </div>`);
    row.querySelector('button')?.addEventListener('click', () => kidSheet(k));
    box.append(row);
  }
}

function kidSheet(k) {
  const emoji = k?.emoji || KID_EMOJIS[0];
  const color = k?.color || COLORS[3];
  openSheet({
    title: k ? `${k.name} bearbeiten` : 'Kind hinzufügen',
    extraActions: k ? html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Entfernen">${icon('trash-2')}</button>` : '',
    body: html`
      <label class="field"><span>Name</span><input name="name" maxlength="40" value="${k?.name || ''}" required></label>
      <div class="field"><span>Symbol</span></div>
      <div class="emoji-grid">${KID_EMOJIS.map((e) => html`<button type="button" data-emoji="${e}" aria-pressed="${e === emoji}">${e}</button>`)}</div>
      <div class="field"><span>Farbe</span></div>
      <div class="color-row">${COLORS.map((c) => html`<button type="button" data-color="${c}" style="--c:${c}" aria-pressed="${c === color}" aria-label="Farbe ${c}"></button>`)}</div>
      <label class="field"><span>PIN für die Kinder-Ansicht <small>(4 Ziffern, optional)</small></span>
        <input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="${k?.has_pin ? '•••• (unverändert)' : 'z. B. 2580'}"></label>
      ${k?.has_pin ? html`<label class="toggle" style="margin-top:-6px"><span>PIN entfernen<small>${k.name} kann sich dann nicht mehr selbst anmelden</small></span><input type="checkbox" name="removePin"></label>` : ''}
      <p class="hint">Mit PIN meldet sich ${k?.name || 'das Kind'} auf dem Tablet oder Handy selbst an, hakt Aufgaben ab und wünscht sich Belohnungen. Ohne PIN tragt ihr bei „Erledigt von …“ für das Kind ein.</p>`,
    setup(form, close) {
      wireProfileLike(form);
      form.querySelector('[data-act=delete]')?.addEventListener('click', async () => {
        if (!(await confirmAction(`Profil von ${k.name} entfernen? Bisherige Sterne bleiben im Verlauf.`, { ok: 'Entfernen' }))) return;
        close();
        attempt(async () => {
          await del(`/api/members/${k.id}`);
          await refresh();
        }, 'Entfernt');
      });
    },
    async onSubmit(form) {
      const pin = form.pin.value.trim();
      if (pin && !/^\d{4}$/.test(pin)) throw new Error('Die PIN muss aus genau 4 Ziffern bestehen.');
      const payload = {
        name: form.name.value,
        emoji: $('[data-emoji][aria-pressed="true"]', form)?.dataset.emoji,
        color: $('[data-color][aria-pressed="true"]', form)?.dataset.color
      };
      if (pin) payload.pin = pin;
      else if (form.removePin?.checked) payload.pin = '';
      if (k) await patch(`/api/members/${k.id}`, payload);
      else await post('/api/members/children', payload);
      await refresh();
      toast(k ? 'Gespeichert' : `${payload.name.trim()} ist dabei 🎉`);
    }
  });
}

// ---------- Haushaltsform ----------

function modeSheet() {
  const hh = state.household;
  openSheet({
    title: 'Haushaltsform',
    body: html`
      <div class="mode-grid compact">
        ${Object.entries(MODES).map(([key, m]) => html`
          <button type="button" class="mode-card" data-mode="${key}" aria-pressed="${key === hh.mode}">
            <span class="mode-icon">${m.icon}</span><strong>${m.title}</strong>
          </button>`)}
      </div>
      <label class="toggle">
        <span>Ausgaben aufteilen<small>Wer wem wie viel schuldet – typisch für WG und Pärchen</small></span>
        <input type="checkbox" name="split" ${hh.split_expenses ? raw('checked') : ''}>
      </label>
      <label class="toggle" id="approvalToggle" ${hh.mode === 'familie' ? '' : raw('hidden')}>
        <span>Kinder-Aufgaben bestätigen<small>Sterne gibt es erst, wenn ein Elternteil „erledigt“ bestätigt</small></span>
        <input type="checkbox" name="approval" ${hh.kid_approval ? raw('checked') : ''}>
      </label>
      <div class="field"><span>Mahlzeiten im Essensplan</span></div>
      <div class="chips" style="margin-bottom:16px">
        ${Object.entries(SLOT_LABELS).map(([key, label]) => html`<button type="button" class="chip" data-slot="${key}" aria-pressed="${hh.meal_slots.includes(key)}">${label}</button>`)}
      </div>`,
    setup(form) {
      $$('[data-mode]', form).forEach((b) =>
        b.addEventListener('click', () => {
          $$('[data-mode]', form).forEach((x) => x.setAttribute('aria-pressed', x === b));
          form.split.checked = ['wg', 'paar'].includes(b.dataset.mode); // Standard der gewählten Form vorschlagen
          $('#approvalToggle', form).hidden = b.dataset.mode !== 'familie';
        })
      );
      $$('[data-slot]', form).forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true')));
    },
    async onSubmit(form) {
      state.household = await patch('/api/household', {
        mode: $('[data-mode][aria-pressed="true"]', form).dataset.mode,
        split_expenses: form.split.checked,
        kid_approval: form.approval.checked,
        meal_slots: $$('[data-slot][aria-pressed="true"]', form).map((b) => b.dataset.slot)
      });
      await refresh();
      toast('Gespeichert');
    }
  });
}

function wireProfileLike(form) {
  for (const sel of ['[data-emoji]', '[data-color]']) {
    $$(sel, form).forEach((btn) =>
      btn.addEventListener('click', () => $$(sel, form).forEach((b) => b.setAttribute('aria-pressed', b === btn)))
    );
  }
}

// ---------- Design ----------

function currentThemeChoice() {
  try {
    return localStorage.getItem('nestwerk-theme') || 'system';
  } catch {
    return 'system';
  }
}

export function setTheme(choice) {
  try {
    localStorage.setItem('nestwerk-theme', choice);
  } catch {
    /* privater Modus */
  }
  applyTheme();
}

export function applyTheme() {
  const choice = currentThemeChoice();
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
