// Start der App: Anmeldestatus prüfen, Tabs schalten, regelmäßig aktualisieren.

import { $, $$, html, icon } from './utils.js';
import { get, setUnauthorizedHandler } from './api.js';
import { state, avatar, setRefresher, mode, terms } from './state.js';
import { setupSheet, sheetIsOpen, toast } from './ui.js';
import { renderSetup, renderLogin, renderJoin } from './auth.js';
import { renderKidView, closeKidView } from './kids.js';
import * as feed from './views/feed.js';
import * as chores from './views/chores.js';
import * as shopping from './views/shopping.js';
import * as finances from './views/finances.js';
import * as meals from './views/meals.js';
import * as more from './views/more.js';

const VIEWS = { pinnwand: feed, putzplan: chores, essen: meals, einkauf: shopping, finanzen: finances, mehr: more };

/** Welche Tabs es je Haushaltsform gibt (Single: keine Pinnwand). */
const tabsForMode = () => (mode() === 'single' ? ['putzplan', 'essen', 'einkauf', 'finanzen'] : ['pinnwand', 'putzplan', 'essen', 'einkauf', 'finanzen']);
const POLL_MS = 20_000;

let pollTimer = null;
let loading = 0;

// ---------- Start ----------

async function boot() {
  clearInterval(pollTimer);
  closeKidView();
  $('#shell').hidden = true;
  $('#tabbar').hidden = true;
  $('#fab').hidden = true;

  let status;
  try {
    status = await get('/api/auth/status');
  } catch (err) {
    $('#auth').hidden = false;
    $('#auth').innerHTML = html`<div class="auth-card"><h1>Keine Verbindung</h1><p class="lead">${err.message}<br>Läuft der Server? Seite neu laden, um es erneut zu versuchen.</p></div>`;
    return;
  }

  const invite = location.pathname.match(/^\/einladung\/([\w-]+)/);
  if (!status.setupDone) return renderSetup(boot);
  if (invite && !status.me) return renderJoin(invite[1], boot);
  if (invite) history.replaceState(null, '', '/');
  if (!status.me) return renderLogin(status, boot);
  if (status.me.kind === 'child') {
    $('#auth').hidden = true;
    return renderKidView(() => boot());
  }

  state.me = status.me;
  state.household = status.household;
  state.members = await get('/api/members');
  startApp();
}

function startApp() {
  $('#auth').hidden = true;
  $('#auth').replaceChildren();
  $('#shell').hidden = false;
  $('#tabbar').hidden = false;
  showTab(tabFromHash(), { animate: false });
  refreshBadges();
  pollTimer = setInterval(poll, POLL_MS);
}

function tabFromHash() {
  const wanted = location.hash.slice(1);
  if (wanted === 'mehr' || tabsForMode().includes(wanted)) return wanted;
  return tabsForMode()[0];
}

/** Tab-Leiste an die Haushaltsform anpassen (sichtbare Tabs, Beschriftungen). */
function applyModeToTabs() {
  const visible = tabsForMode();
  $$('#tabbar a').forEach((a) => (a.hidden = !visible.includes(a.dataset.tab)));
  $('#tabbar').style.gridTemplateColumns = `repeat(${visible.length}, 1fr)`;
  $('#tabbar a[data-tab="putzplan"] .label').textContent = terms().choresTab;
  $('#tabbar a[data-tab="finanzen"] .label').textContent = state.household?.split_expenses ? 'Finanzen' : 'Ausgaben';
}

// ---------- Tabs ----------

async function showTab(name, { animate = true } = {}) {
  state.tab = name;
  const view = VIEWS[name];
  applyModeToTabs();
  $('#viewTitle').textContent = name === 'putzplan' ? terms().choresTab : name === 'finanzen' && !state.household?.split_expenses ? 'Ausgaben' : view.title;
  $$('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));

  const fab = $('#fab');
  fab.hidden = !view.fab;
  if (view.fab) {
    fab.innerHTML = html`${icon(view.fab.icon)} ${view.fab.label}`;
    fab.onclick = view.fab.onClick;
  }
  if (animate) {
    const main = $('#view');
    main.classList.remove('view');
    void main.offsetWidth; // Animation neu starten
    main.classList.add('view');
    window.scrollTo({ top: 0 });
  }
  await refresh();
}

/** Aktuellen Tab neu laden und zeichnen; Kopfzeile und Badges aktualisieren. */
async function refresh() {
  const name = state.tab;
  const view = VIEWS[name];
  const ticket = ++loading;
  try {
    const data = await view.load();
    if (ticket !== loading || state.tab !== name) return; // inzwischen gewechselt
    renderHeader();
    applyModeToTabs();
    view.render($('#view'), data);
    updateBadge(name, data);
  } catch (err) {
    if (err.status !== 401) toast(err.message, { type: 'error' });
  }
}

function renderHeader() {
  $('#householdName').textContent = state.household?.name || '';
  $('#meButton').innerHTML = String(avatar(state.me, 42));
}

/** Kleine Zahlen an den Tabs: fällige Aufgaben für mich, offene Einkäufe. */
function updateBadge(name, data) {
  const set = (tab, n) => {
    const dot = $(`#tabbar a[data-tab="${tab}"] .dot`);
    if (!dot) return;
    dot.hidden = !n;
    dot.textContent = n > 9 ? '9+' : String(n);
  };
  if (name === 'putzplan') set('putzplan', chores.dueForMe(data));
  if (name === 'einkauf') set('einkauf', shopping.openCount(data));
}

async function refreshBadges() {
  try {
    const [c, s] = await Promise.all([chores.load(), shopping.load()]);
    updateBadge('putzplan', c);
    updateBadge('einkauf', s);
  } catch {
    /* egal – nächster Versuch beim nächsten Abgleich */
  }
}

/** Regelmäßig abgleichen, damit Änderungen der Mitbewohner auftauchen. */
async function poll() {
  if (document.visibilityState !== 'visible' || sheetIsOpen()) return;
  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA'].includes(active.tagName) && active.value) return; // nicht beim Tippen stören
  try {
    [state.members, state.household] = await Promise.all([get('/api/members'), get('/api/household')]);
  } catch {
    return;
  }
  await refresh();
  refreshBadges();
}

// ---------- Verdrahtung ----------

setRefresher(refresh);
setUnauthorizedHandler(() => boot());
more.setLogoutHandler(() => {
  history.replaceState(null, '', '/');
  boot();
});
setupSheet();

window.addEventListener('hashchange', () => {
  if (!$('#shell').hidden) showTab(tabFromHash());
});
$('#meButton').addEventListener('click', () => (location.hash = 'mehr'));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('#shell').hidden) poll();
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', more.applyTheme);

boot();
