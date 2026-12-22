// Einstiegspunkt der Browser-Demo (gebündelt von demo/build.mjs).

import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasmBinary from 'sql.js/dist/sql-wasm-browser.wasm';
import Database from 'better-sqlite3';
import { createDemoServer } from './server.js';
import { seedWg, seedFamily } from './seed.js';

const DB_KEY = 'nestwerk-demo-db-v3';
const COOKIE_KEY = 'nestwerk-demo-cookie-v3';
const SCENARIO_KEY = 'nestwerk-demo-scenario';

const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      /* ohne localStorage läuft die Demo trotzdem – nur ohne Speichern */
    }
  }
};

const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

let saveTimer = null;
const scheduleSave = (db) => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => storage.set(DB_KEY, toBase64(db.export())), 300);
};

function demoToast(message) {
  const box = document.createElement('div');
  box.className = 'toast show';
  box.textContent = message;
  document.getElementById('toasts').append(box);
  setTimeout(() => box.remove(), 4000);
}

async function start() {
  const SQL = await initSqlJs({ wasmBinary });
  const saved = storage.get(DB_KEY);
  const cookieStore = { loadCookie: () => storage.get(COOKIE_KEY), saveCookie: (c) => storage.set(COOKIE_KEY, c) };

  let server;
  try {
    Database.configure(SQL, saved ? fromBase64(saved) : null);
    server = createDemoServer(cookieStore);
  } catch (err) {
    console.warn('Gespeicherte Demo-Daten unbrauchbar, starte neu.', err);
    Database.configure(SQL, null);
    storage.set(COOKIE_KEY, '');
    server = createDemoServer(cookieStore);
  }

  const call = (method, url, body) => server.handle(method, url, body);
  const scenario = storage.get(SCENARIO_KEY) === 'familie' ? 'familie' : 'wg';
  if (!saved) {
    (scenario === 'familie' ? seedFamily : seedWg)(call);
    server.logout();
  }
  document.querySelectorAll('[data-scenario]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.scenario === scenario));
  document.getElementById('demoHint').textContent = scenario === 'familie' ? 'Eltern: Passwort demo123 · Kinder: PIN 1234' : 'Passwort für alle: demo123';
  server.db.onChange = () => scheduleSave(server.db);
  scheduleSave(server.db);

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!new URL(url, location.href).pathname.startsWith('/api/')) return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    const result = call(method, url, init.body ? JSON.parse(init.body) : undefined);
    if (result.status === 204) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json' } });
  };

  document.addEventListener(
    'click',
    (e) => {
      if (e.target.closest('#backupBtn, #restoreBtn')) {
        e.stopPropagation();
        e.preventDefault();
        demoToast('In der Demo deaktiviert – auf deinem Server funktioniert das.');
      }
    },
    true
  );

  const reset = (nextScenario) => {
    if (nextScenario) storage.set(SCENARIO_KEY, nextScenario);
    storage.set(DB_KEY, '');
    storage.set(COOKIE_KEY, '');
    location.reload();
  };
  document.getElementById('demoReset')?.addEventListener('click', () => reset());
  document.querySelectorAll('[data-scenario]').forEach((b) => b.addEventListener('click', () => b.dataset.scenario !== scenario && reset(b.dataset.scenario)));

  await import('../public/js/main.js');
}

start().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('afterbegin', '<p style="padding:16px;color:#cf3d4a;font-family:sans-serif">Die Demo konnte nicht gestartet werden.</p>');
});
