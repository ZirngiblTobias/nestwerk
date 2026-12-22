// Gemeinsamer Zustand: wer bin ich, wer wohnt hier, welcher Tab ist offen.

import { html, safeColor } from './utils.js';
import { termsFor } from './terms.js';

export const state = {
  me: null, // { id, name, emoji, color, role }
  household: null, // { name, mode, split_expenses, meal_slots }
  members: [], // alle Mitglieder inkl. ausgezogener
  tab: 'pinnwand'
};

export const memberById = (id) => state.members.find((m) => m.id === id);
export const activeMembers = () => state.members.filter((m) => m.active);
export const activeAdults = () => activeMembers().filter((m) => m.kind !== 'child');
export const activeChildren = () => activeMembers().filter((m) => m.kind === 'child');
export const mode = () => state.household?.mode || 'wg';
/** Begriffe der aktuellen Haushaltsform (z. B. terms().points = "Sterne" bei Familien). */
export const terms = () => termsFor(mode());
export const isAdmin = () => state.me?.role === 'admin';
export const nameOf = (id) => (id === state.me?.id ? 'Du' : memberById(id)?.name || 'Ehemalig');

/** Avatar als HTML: farbiger Kreis mit Emoji. */
export function avatar(memberOrId, size = 40) {
  const m = typeof memberOrId === 'object' ? memberOrId : memberById(memberOrId);
  if (!m) return html`<span class="avatar" style="--s:${size}px;--c:#999" title="Ehemalig">👤</span>`;
  return html`<span class="avatar" style="--s:${size}px;--c:${safeColor(m.color)}" title="${m.name}">${m.emoji}</span>`;
}

let refresher = async () => {};
export const setRefresher = (fn) => (refresher = fn);
/** Aktuellen Tab neu laden und zeichnen. */
export const refresh = () => refresher();
