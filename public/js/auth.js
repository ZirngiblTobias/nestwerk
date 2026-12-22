// Einrichtung, Anmeldung und Einzug per Einladung.

import { $, $$, html, icon } from './utils.js';
import { get, post } from './api.js';
import { avatar } from './state.js';
import { profileFields, wireProfile, readProfile } from './profile.js';
import { MODES } from './terms.js';

const LOGO = '/icons/icon.svg';

function frame(inner) {
  const root = $('#auth');
  root.innerHTML = html`
    <div class="auth-card">
      <img class="auth-logo" src="${LOGO}" alt="">
      ${inner}
      <p class="footnote">${icon('shield-check')} Deine Daten bleiben auf deinem eigenen Server.</p>
    </div>`;
  root.hidden = false;
  return root;
}

/** Fehler im Formular anzeigen statt als Toast. */
async function submitWith(form, action) {
  const error = form.querySelector('.form-error');
  const btn = form.querySelector('[type=submit]');
  error.textContent = '';
  btn.disabled = true;
  try {
    await action();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

/** Ersteinrichtung in drei Schritten: Haushaltsform → (Kinder) → Haushalt & Profil. */
const KID_EMOJIS = ['🦄', '🦖', '🐣', '🐶', '🐱', '🐰', '🐼', '🦁', '🐬', '🚀', '⚽', '🎨'];
const KID_COLORS = ['#9a6ad6', '#2c9466', '#e0a12b', '#d9577f', '#3aa7a3', '#3b82c4', '#6b7a8f', '#e4583b'];

export function renderSetup(onDone) {
  const wizard = { step: 1, mode: null, kids: [] };

  const steps = () => {
    const total = wizard.mode === 'familie' ? 3 : 2;
    const current = wizard.step === 1 ? 1 : wizard.step === 2 ? 2 : total;
    return html`<div class="steps">${Array.from({ length: total }, (_, i) => html`<span class="${i < current ? 'on' : ''}"></span>`)}</div>`;
  };

  function draw() {
    if (wizard.step === 1) return drawModes();
    if (wizard.step === 2) return drawKids();
    return drawProfile();
  }

  function drawModes() {
    const root = frame(html`
      ${steps()}
      <h1>Willkommen bei Nestwerk</h1>
      <p class="lead">Wie wohnt ihr? Das lässt sich später jederzeit ändern.</p>
      <div class="mode-grid">
        ${Object.entries(MODES).map(([key, m]) => html`
          <button type="button" class="mode-card" data-mode="${key}">
            <span class="mode-icon">${m.icon}</span>
            <strong>${m.title}</strong>
            <small>${m.text}</small>
          </button>`)}
      </div>`);
    $$('[data-mode]', root).forEach((b) =>
      b.addEventListener('click', () => {
        wizard.mode = b.dataset.mode;
        wizard.step = wizard.mode === 'familie' ? 2 : 3;
        if (wizard.mode === 'familie' && !wizard.kids.length) wizard.kids = [{ name: '', emoji: KID_EMOJIS[0] }];
        draw();
      })
    );
  }

  function drawKids() {
    const root = frame(html`
      ${steps()}
      <h1>Wie viele Kinder?</h1>
      <p class="lead">Kinder bekommen ein Profil ohne Login. Ihr Eltern tragt erledigte Aufgaben für sie ein – dafür gibt's Sterne.</p>
      <div class="card" style="padding:20px">
        <div class="stepper">
          <button type="button" class="icon-btn" data-step="-1" aria-label="Weniger">−</button>
          <strong>${wizard.kids.length}</strong>
          <button type="button" class="icon-btn" data-step="1" aria-label="Mehr">+</button>
        </div>
        <div class="kid-rows">
          ${wizard.kids.map((k, i) => html`
            <div class="kid-row">
              <button type="button" class="avatar kid-emoji" data-kid="${i}" style="--s:48px;--c:${KID_COLORS[i % KID_COLORS.length]}" aria-label="Symbol wechseln">${k.emoji}</button>
              <input class="input" data-kid-name="${i}" maxlength="40" placeholder="Name von Kind ${i + 1}" value="${k.name}">
            </div>`)}
        </div>
        ${wizard.kids.length ? html`<p class="hint" style="margin:12px 2px 0">Tipp: Aufs Symbol tippen, um ein anderes zu wählen.</p>` : ''}
      </div>
      <div class="sheet-actions" style="margin-top:16px">
        <button type="button" class="btn btn-ghost" data-nav="back">Zurück</button>
        <button type="button" class="btn btn-primary" data-nav="next">Weiter ${icon('arrow-right')}</button>
      </div>`);
    const syncNames = () => $$('[data-kid-name]', root).forEach((input) => (wizard.kids[input.dataset.kidName].name = input.value));
    $$('[data-step]', root).forEach((b) =>
      b.addEventListener('click', () => {
        syncNames();
        const n = Math.max(0, Math.min(8, wizard.kids.length + Number(b.dataset.step)));
        while (wizard.kids.length < n) wizard.kids.push({ name: '', emoji: KID_EMOJIS[wizard.kids.length % KID_EMOJIS.length] });
        wizard.kids.length = n;
        drawKids();
      })
    );
    $$('[data-kid]', root).forEach((b) =>
      b.addEventListener('click', () => {
        const kid = wizard.kids[b.dataset.kid];
        kid.emoji = KID_EMOJIS[(KID_EMOJIS.indexOf(kid.emoji) + 1) % KID_EMOJIS.length];
        b.textContent = kid.emoji;
      })
    );
    $('[data-nav=back]', root).addEventListener('click', () => {
      syncNames();
      wizard.step = 1;
      draw();
    });
    $('[data-nav=next]', root).addEventListener('click', () => {
      syncNames();
      wizard.step = 3;
      draw();
    });
  }

  function drawProfile() {
    const t = MODES[wizard.mode];
    const root = frame(html`
      ${steps()}
      <h1>${t.icon} Fast geschafft</h1>
      <p class="lead">${t.welcome}</p>
      <form class="card" novalidate>
        <label class="field"><span>${wizard.mode === 'single' ? 'Name deines Zuhauses' : 'Name eures Haushalts'}</span><input name="household" maxlength="60" placeholder="${t.placeholder}" required></label>
        ${profileFields()}
        <label class="toggle">
          <span>Typische Aufgaben anlegen<small>${t.starter}</small></span>
          <input type="checkbox" name="starter" checked>
        </label>
        <p class="form-error" role="alert"></p>
        <div class="sheet-actions">
          <button type="button" class="btn btn-ghost" data-nav="back">Zurück</button>
          <button class="btn btn-primary" type="submit">Los geht's ${icon('arrow-right')}</button>
        </div>
      </form>`);
    const form = $('form', root);
    wireProfile(form);
    $('[data-nav=back]', root).addEventListener('click', () => {
      wizard.step = wizard.mode === 'familie' ? 2 : 1;
      draw();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitWith(form, async () => {
        const household = form.household.value.trim();
        if (!household) throw new Error(wizard.mode === 'single' ? 'Gib deinem Zuhause einen Namen.' : 'Bitte gib eurem Haushalt einen Namen.');
        await post('/api/auth/setup', {
          household,
          mode: wizard.mode,
          starter: form.starter.checked,
          kids: wizard.kids.map((k, i) => ({ name: k.name.trim() || `Kind ${i + 1}`, emoji: k.emoji, color: KID_COLORS[i % KID_COLORS.length] })),
          ...readProfile(form)
        });
        onDone();
      });
    });
  }

  draw();
}

/** Anmeldung: Person antippen, Passwort eingeben – Kinder mit PIN-Tastatur. */
export function renderLogin(status, onDone) {
  const root = frame(html`
    <h1>${status.household?.name || 'Nestwerk'}</h1>
    <p class="lead">Wer bist du?</p>
    <form novalidate>
      <div class="who-grid">
        ${status.members.map((m) => html`<button type="button" class="who" data-id="${m.id}" data-kind="adult" aria-pressed="false">${avatar(m, 56)}<span>${m.name}</span></button>`)}
      </div>
      ${status.kids?.length
        ? html`<p class="muted small" style="margin:-4px 4px 10px;font-weight:700">Kinder</p>
          <div class="who-grid kids">
            ${status.kids.map((m) => html`<button type="button" class="who" data-id="${m.id}" data-kind="child" aria-pressed="false">${avatar(m, 48)}<span>${m.name}</span></button>`)}
          </div>`
        : ''}
      <div class="card" style="padding:18px" id="pwBox" hidden>
        <label class="field"><span id="pwLabel">Passwort</span><input name="password" type="password" autocomplete="current-password"></label>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">${icon('key-round')} Anmelden</button>
      </div>
      <div class="card pin-box" id="pinBox" hidden>
        <p id="pinLabel" class="pin-label">Deine PIN</p>
        <div class="pin-dots" aria-live="polite"><span></span><span></span><span></span><span></span></div>
        <p class="form-error pin-error" role="alert"></p>
        <div class="keypad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button type="button" data-key="${n}">${n}</button>`)}
          <button type="button" data-key="clear" aria-label="Löschen">✕</button>
          <button type="button" data-key="0">0</button>
          <button type="button" data-key="back" aria-label="Zurück">⌫</button>
        </div>
      </div>
    </form>`);
  const form = $('form', root);
  let chosen = null;
  let pin = '';

  const showPin = () => $$('.pin-dots span', root).forEach((dot, i) => dot.classList.toggle('on', i < pin.length));

  $$('.who', root).forEach((btn) =>
    btn.addEventListener('click', () => {
      $$('.who', root).forEach((b) => b.setAttribute('aria-pressed', b === btn));
      chosen = { id: Number(btn.dataset.id), kind: btn.dataset.kind, name: btn.querySelector('span:last-child').textContent.trim() };
      const child = chosen.kind === 'child';
      $('#pwBox', root).hidden = child;
      $('#pinBox', root).hidden = !child;
      if (child) {
        pin = '';
        showPin();
        $('#pinLabel', root).textContent = `Hallo ${chosen.name}! Deine PIN:`;
        $('.pin-error', root).textContent = '';
      } else {
        $('#pwLabel', root).textContent = `Passwort für ${chosen.name}`;
        form.password.value = '';
        form.password.focus();
      }
    })
  );

  $$('[data-key]', root).forEach((key) =>
    key.addEventListener('click', async () => {
      const k = key.dataset.key;
      if (k === 'clear') pin = '';
      else if (k === 'back') pin = pin.slice(0, -1);
      else if (pin.length < 4) pin += k;
      showPin();
      if (pin.length === 4) {
        try {
          await post('/api/auth/kid-login', { member_id: chosen.id, pin });
          onDone();
        } catch (err) {
          $('.pin-error', root).textContent = err.message;
          $('.pin-dots', root).classList.add('shake');
          setTimeout(() => $('.pin-dots', root)?.classList.remove('shake'), 500);
          pin = '';
          showPin();
        }
      }
    })
  );

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!chosen || chosen.kind === 'child') return;
    submitWith(form, async () => {
      await post('/api/auth/login', { member_id: chosen.id, password: form.password.value });
      onDone();
    });
  });
}

/** Einzug per Einladungslink /einladung/<token>. */
export async function renderJoin(token, onDone) {
  const info = await get(`/api/auth/invite/${encodeURIComponent(token)}`);
  if (!info.valid) {
    frame(html`
      <h1>Einladung abgelaufen</h1>
      <p class="lead">Dieser Link ist nicht mehr gültig. Bitte lass dir einen neuen schicken.</p>
      <a class="btn btn-soft btn-block" href="/">Zur Anmeldung</a>`);
    return;
  }
  const root = frame(html`
    <h1>${info.household.mode === 'wg' ? 'Zieh ein bei' : 'Willkommen bei'} „${info.household.name}“</h1>
    <p class="lead">Leg dein Profil an – das dauert eine Minute.</p>
    <form class="card" novalidate>
      ${profileFields({ emoji: '🐻', color: '#3b82c4' })}
      <p class="form-error" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">${info.household.mode === 'wg' ? 'Einziehen' : 'Beitreten'} ${icon('arrow-right')}</button>
    </form>`);
  const form = $('form', root);
  wireProfile(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitWith(form, async () => {
      await post('/api/auth/join', { token, ...readProfile(form) });
      history.replaceState(null, '', '/');
      onDone();
    });
  });
}
