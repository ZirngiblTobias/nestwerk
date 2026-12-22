// Profil-Felder (Name, Emoji, Farbe, Passwort) – genutzt bei Einrichtung, Einladung und im Profil.

import { $, html } from './utils.js';
import { wirePressGroup } from './ui.js';

export const EMOJIS = ['🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐸', '🐵', '🦉', '🐧', '🐙', '🦄', '🐝', '🐢', '🐳', '🦔', '🌻', '🌵', '🍀', '🍄', '⭐', '🌈', '🔥', '⚡'];
export const COLORS = ['#e4583b', '#3b82c4', '#2c9466', '#9a6ad6', '#e0a12b', '#d9577f', '#3aa7a3', '#6b7a8f'];

/** Markup für Name, Emoji- und Farbwahl (+ optional Passwort). */
export function profileFields({ name = '', emoji = EMOJIS[0], color = COLORS[0], password = true } = {}) {
  return html`
    <label class="field"><span>Dein Name</span><input name="name" maxlength="40" autocomplete="nickname" value="${name}" required></label>
    <div class="field"><span>Dein Symbol</span></div>
    <div class="emoji-grid">
      ${EMOJIS.map((e) => html`<button type="button" data-emoji="${e}" aria-pressed="${e === emoji}" aria-label="${e}">${e}</button>`)}
    </div>
    <div class="field"><span>Deine Farbe</span></div>
    <div class="color-row">
      ${COLORS.map((c) => html`<button type="button" data-color="${c}" style="--c:${c}" aria-pressed="${c === color}" aria-label="Farbe ${c}"></button>`)}
    </div>
    ${password
      ? html`
        <label class="field"><span>Passwort (mind. 6 Zeichen)</span><input name="password" type="password" minlength="6" autocomplete="new-password" required></label>
        <label class="field"><span>Passwort wiederholen</span><input name="password2" type="password" autocomplete="new-password" required></label>`
      : ''}`;
}

export function wireProfile(root) {
  wirePressGroup(root, '[data-emoji]');
  wirePressGroup(root, '[data-color]');
}

/** Werte auslesen und prüfen. Wirft Error mit verständlicher Meldung. */
export function readProfile(root, { password = true } = {}) {
  const data = {
    name: root.querySelector('[name=name]').value.trim(),
    emoji: $('[data-emoji][aria-pressed="true"]', root)?.dataset.emoji || EMOJIS[0],
    color: $('[data-color][aria-pressed="true"]', root)?.dataset.color || COLORS[0]
  };
  if (!data.name) throw new Error('Bitte gib deinen Namen ein.');
  if (password) {
    data.password = root.querySelector('[name=password]').value;
    if (data.password.length < 6) throw new Error('Das Passwort braucht mindestens 6 Zeichen.');
    if (data.password !== root.querySelector('[name=password2]').value) throw new Error('Die Passwörter stimmen nicht überein.');
  }
  return data;
}
