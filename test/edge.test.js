'use strict';

// Randfälle und gezielte Fehlersuche für Nestwerk.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/create-app');
const { parseEuro, toCents } = require('../src/validation');
const { splitEqual, computeBalances, suggestSettlements } = require('../src/money');

async function startApp({ today = '2026-12-04' } = {}) {
  let clock = new Date(`${today}T10:00:00Z`);
  const { app, db } = createApp({ dbPath: ':memory:', now: () => clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '';
    async function call(method, url, body, headers = {}) {
      const res = await fetch(base + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
      });
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      const text = await res.text();
      let parsed = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        /* kein JSON */
      }
      return { status: res.status, body: parsed };
    }
    return { call };
  }
  return { db, client, setToday: (iso) => (clock = new Date(`${iso}T10:00:00Z`)), close: () => new Promise((r) => server.close(() => (db.close(), r()))) };
}

/** WG mit Anna (Admin), Ben und Cem. */
async function wg(api, extra = {}) {
  const anna = api.client();
  assert.equal((await anna.call('POST', '/api/auth/setup', { household: 'WG', mode: 'wg', name: 'Anna', password: 'geheim1', starter: false, ...extra })).status, 201);
  const join = async (name) => {
    const inv = (await anna.call('POST', '/api/invites')).body;
    const c = api.client();
    assert.equal((await c.call('POST', '/api/auth/join', { token: inv.token, name, password: 'geheim2' })).status, 201);
    return c;
  };
  const ben = await join('Ben');
  const cem = await join('Cem');
  const members = (await anna.call('GET', '/api/members')).body;
  const id = Object.fromEntries(members.map((m) => [m.name, m.id]));
  return { anna, ben, cem, id };
}

/** Familie mit Mama (Admin), Kind Lea (PIN 1234). */
async function family(api) {
  const mama = api.client();
  assert.equal((await mama.call('POST', '/api/auth/setup', { household: 'Familie', mode: 'familie', name: 'Mama', password: 'geheim1', starter: false, kids: [{ name: 'Lea' }] })).status, 201);
  const members = (await mama.call('GET', '/api/members')).body;
  const lea = members.find((m) => m.name === 'Lea');
  assert.equal((await mama.call('PATCH', `/api/members/${lea.id}`, { pin: '1234' })).status, 200);
  const kid = api.client();
  assert.equal((await kid.call('POST', '/api/auth/kid-login', { member_id: lea.id, pin: '1234' })).status, 200);
  return { mama, kid, leaId: lea.id, mamaId: members.find((m) => m.name === 'Mama').id };
}

test('Beträge: Tausenderpunkt, Rundung, Aufteilung mit Cent-Rest', () => {
  assert.equal(parseEuro('1.234'), 1234);
  assert.equal(parseEuro('1.234,56'), 1234.56);
  assert.equal(parseEuro('0.50'), 0.5);
  assert.equal(parseEuro('12.5'), 12.5);
  assert.equal(toCents('1,005'), 101);
  assert.equal(toCents('-5'), null);
  // 10 € auf 3 Personen: 334 + 333 + 333
  const parts = splitEqual(1000, [1, 2, 3]).map((p) => p.share_cents);
  assert.deepEqual(parts, [334, 333, 333]);
});

test('Salden gehen immer auf null auf, Ausgleichsvorschläge begleichen alles', () => {
  // zufällige, aber reproduzierbare Ausgaben
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let round = 0; round < 50; round++) {
    const members = [1, 2, 3, 4, 5].slice(0, 2 + rnd(4));
    const paid = new Map();
    const owed = new Map();
    for (let i = 0; i < 1 + rnd(8); i++) {
      const amount = 1 + rnd(50000);
      let who = members.filter(() => rnd(2));
      if (!who.length) who = [members[0]];
      const payer = members[rnd(members.length)];
      paid.set(payer, (paid.get(payer) || 0) + amount);
      for (const s of splitEqual(amount, who)) owed.set(s.member_id, (owed.get(s.member_id) || 0) + s.share_cents);
    }
    const bal = computeBalances(members, paid, owed);
    assert.equal(bal.reduce((s, b) => s + b.balance_cents, 0), 0, `Runde ${round}`);
    const after = new Map(bal.map((b) => [b.member_id, b.balance_cents]));
    const settle = suggestSettlements(bal);
    assert.ok(settle.length <= members.length - 1, 'höchstens n−1 Zahlungen');
    for (const t of settle) {
      after.set(t.from_id, after.get(t.from_id) + t.amount_cents);
      after.set(t.to_id, after.get(t.to_id) - t.amount_cents);
    }
    assert.ok([...after.values()].every((v) => v === 0), `Runde ${round}: Ausgleich bleibt offen`);
  }
});

test('Ausgaben: Eingabefehler, eigene Aufteilung, Ausgleich', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, ben, id } = await wg(api);
  const base = { title: 'Einkauf', paid_by: id.Anna, category: 'Lebensmittel', spent_on: '2026-12-04', split: 'equal', member_ids: [id.Anna, id.Ben, id.Cem] };
  const big = await anna.call('POST', '/api/expenses', { ...base, amount: '1.234' });
  assert.equal(big.status, 201);
  assert.equal(big.body.amount_cents ?? big.body.expense?.amount_cents, 123400);
  assert.equal((await anna.call('POST', '/api/expenses', { ...base, amount: '10', member_ids: [] })).status, 400);
  assert.equal((await anna.call('POST', '/api/expenses', { ...base, amount: '10', member_ids: [9999] })).status, 400);
  assert.equal((await anna.call('POST', '/api/expenses', { ...base, amount: '10', paid_by: 9999 })).status, 400);
  assert.equal((await anna.call('POST', '/api/expenses', { ...base, amount: '10', spent_on: '2026-02-30' })).status, 400);
  const odd = await anna.call('POST', '/api/expenses', { ...base, amount: '10', category: 'Erfunden' });
  assert.equal(odd.body.category, 'Sonstiges'); // unbekannte Kategorie landet bei „Sonstiges“
  // eigene Aufteilung muss genau aufgehen
  assert.equal((await anna.call('POST', '/api/expenses', { ...base, amount: '10', split: 'custom', shares: { [id.Anna]: '5', [id.Ben]: '4' } })).status, 400);
  assert.equal((await anna.call('POST', '/api/expenses', { ...base, amount: '10', split: 'custom', shares: { [id.Anna]: '5', [id.Ben]: '5' } })).status, 201);
  const data = (await ben.call('GET', '/api/expenses')).body;
  const sum = data.balances.reduce((s, b) => s + (b.balance_cents ?? b.balance), 0);
  assert.equal(sum, 0);
  // Ausgleich an sich selbst oder über 0 € ist Unsinn
  assert.equal((await ben.call('POST', '/api/expenses/settle', { from_id: id.Ben, to_id: id.Ben, amount: 5 })).status, 400);
  assert.equal((await ben.call('POST', '/api/expenses/settle', { from_id: id.Ben, to_id: id.Anna, amount: 0 })).status, 400);
  // Fremde Ausgabe darf Ben nicht löschen (weder Ersteller noch Zahler noch Admin)
  assert.equal((await ben.call('DELETE', `/api/expenses/${big.body.id ?? big.body.expense.id}`)).status, 403);
});

test('Rechte: nur Admins verwalten Haushalt und Mitglieder', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { ben, id } = await wg(api);
  assert.equal((await ben.call('POST', '/api/invites')).status, 403);
  assert.equal((await ben.call('PATCH', '/api/household', { name: 'Gekapert' })).status, 403);
  assert.equal((await ben.call('DELETE', `/api/members/${id.Cem}`)).status, 403);
  assert.equal((await ben.call('PATCH', `/api/members/${id.Ben}`, { role: 'admin' })).status, 403);
  assert.equal((await ben.call('GET', '/api/backup')).status, 403);
});

test('Mitglied mit offenem Saldo kann nicht entfernt werden', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, id } = await wg(api);
  await anna.call('POST', '/api/expenses', { title: 'Pizza', amount: 30, paid_by: id.Anna, category: 'Essen gehen', spent_on: '2026-12-04', split: 'equal', member_ids: [id.Anna, id.Cem] });
  assert.equal((await anna.call('DELETE', `/api/members/${id.Cem}`)).status, 409);
  // Letzten Admin darf man nicht zum normalen Mitglied machen
  const demote = await anna.call('PATCH', `/api/members/${id.Anna}`, { role: 'member' });
  assert.ok([400, 409].includes(demote.status), `Status ${demote.status}`);
});

test('Einladungen: falsch, abgelaufen, mehrfach', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna } = await wg(api);
  const guest = api.client();
  assert.equal((await guest.call('POST', '/api/auth/join', { token: 'quatsch', name: 'X', password: 'geheim9' })).status, 400);
  const inv = (await anna.call('POST', '/api/invites')).body;
  assert.equal((await guest.call('POST', '/api/auth/join', { token: inv.token, name: '', password: 'geheim9' })).status, 400);
  assert.equal((await guest.call('POST', '/api/auth/join', { token: inv.token, name: 'Dora', password: '123' })).status, 400);
  api.db.prepare("UPDATE invites SET expires_at = '2000-01-01T00:00:00.000Z'").run(); // abgelaufen
  const late = await api.client().call('POST', '/api/auth/join', { token: inv.token, name: 'Dora', password: 'geheim9' });
  assert.ok([400, 404, 410].includes(late.status), `abgelaufen: ${late.status}`);
});

test('Kinder: nur Kinder-Bereich, Sterne nicht doppelt ausgeben, Bestätigung', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { mama, kid, leaId } = await family(api);
  // Kind sieht keine Erwachsenen-Bereiche
  for (const url of ['/api/expenses', '/api/feed', '/api/members', '/api/backup', '/api/shopping']) {
    assert.ok([401, 403].includes((await kid.call('GET', url)).status), url);
  }
  // Aufgabe für Lea, Bestätigung durch Eltern einschalten
  await mama.call('PATCH', '/api/household', { kid_approval: true });
  const chore = (await mama.call('POST', '/api/chores', { title: 'Zimmer aufräumen', points: 3, interval_days: 1, member_ids: [leaId], next_due: '2026-12-04' })).body;
  const done = (await kid.call('POST', `/api/kids/chores/${chore.id}/done`)).body;
  assert.equal(done.pending, true);
  let me = (await kid.call('GET', '/api/kids/me')).body;
  assert.equal(me.stars.earned, 0);
  await mama.call('POST', `/api/chores/log/${done.log_id}/approve`);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.equal(me.stars.available, 3);
  // Zweimal bestätigen bringt keine Extra-Sterne
  await mama.call('POST', `/api/chores/log/${done.log_id}/approve`);
  assert.equal((await kid.call('GET', '/api/kids/me')).body.stars.available, 3);
  // Wunsch für 3 Sterne: zweiter gleichzeitiger Wunsch darf nicht über das Guthaben gehen
  const reward = (await mama.call('POST', '/api/rewards', { title: 'Eis', cost: 3 })).body;
  assert.equal((await kid.call('POST', `/api/kids/rewards/${reward.id}/redeem`)).status, 201);
  assert.equal((await kid.call('POST', `/api/kids/rewards/${reward.id}/redeem`)).status, 400);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.equal(me.stars.reserved, 3);
  assert.equal(me.stars.available, 0);
  // Ablehnen gibt die Sterne frei
  const red = (await mama.call('GET', '/api/rewards')).body.redemptions.find((r) => r.status === 'pending');
  await mama.call('POST', `/api/rewards/redemptions/${red.id}/reject`);
  assert.equal((await kid.call('GET', '/api/kids/me')).body.stars.available, 3);
  // Kind kann keine fremden Aufgaben abhaken
  const other = (await mama.call('POST', '/api/chores', { title: 'Müll', points: 1, interval_days: 7, member_ids: [], next_due: '2026-12-04' })).body;
  assert.ok([400, 403, 404].includes((await kid.call('POST', `/api/kids/chores/${other.id}/done`)).status));
});

test('Kinder-PIN: falsche PIN wird gebremst, PIN entfernen meldet ab', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { mama, kid, leaId } = await family(api);
  const guest = api.client();
  for (let i = 0; i < 8; i++) assert.ok([400, 401].includes((await guest.call('POST', '/api/auth/kid-login', { member_id: leaId, pin: '0000' })).status));
  assert.equal((await guest.call('POST', '/api/auth/kid-login', { member_id: leaId, pin: '1234' })).status, 429);
  assert.equal((await mama.call('PATCH', `/api/members/${leaId}`, { pin: '12' })).status, 400);
  await mama.call('PATCH', `/api/members/${leaId}`, { pin: '' });
  assert.equal((await kid.call('GET', '/api/kids/me')).status, 401);
});

test('Einkaufsliste: Duplikate auch mit Umlauten und Großschreibung', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna } = await wg(api);
  await anna.call('POST', '/api/shopping', { name: 'Äpfel' });
  const dup = (await anna.call('POST', '/api/shopping', { name: '  äpfel ' })).body;
  assert.equal(dup.duplicate, true);
  assert.equal((await anna.call('POST', '/api/shopping', { name: '' })).status, 400);
  const long = (await anna.call('POST', '/api/shopping', { name: 'x'.repeat(500) })).body;
  assert.ok(long.name.length <= 120);
});

test('Pinnwand: Reaktionen nur erlaubte Emojis, fremde Beiträge geschützt', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, ben } = await wg(api);
  const post = (await anna.call('POST', '/api/feed', { body: 'Hallo <b>WG</b>' })).body;
  assert.equal((await anna.call('POST', '/api/feed', { body: '   ' })).status, 400);
  assert.equal((await ben.call('POST', `/api/feed/${post.id}/reactions`, { emoji: '💩' })).status, 400);
  assert.equal((await ben.call('POST', `/api/feed/${post.id}/reactions`, { emoji: '👍' })).status, 200);
  assert.equal((await ben.call('DELETE', `/api/feed/${post.id}`)).status, 403);
  assert.equal((await ben.call('POST', '/api/feed/999/reactions', { emoji: '👍' })).status, 404);
});

test('Essensplan: ungültige Tage und Mahlzeiten, Kopieren nur freie Plätze', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna } = await wg(api);
  assert.equal((await anna.call('PUT', '/api/meals', { day: '2026-02-30', slot: 'dinner', title: 'Pizza' })).status, 400);
  assert.equal((await anna.call('PUT', '/api/meals', { day: '2026-12-04', slot: 'mitternacht', title: 'Pizza' })).status, 400);
  assert.equal((await anna.call('PUT', '/api/meals', { day: '2026-12-04', slot: 'dinner', title: '' })).status, 400);
  await anna.call('PUT', '/api/meals', { day: '2026-11-30', slot: 'dinner', title: 'Nudeln', ingredients: 'Nudeln, 500 g\nTomaten' });
  await anna.call('PUT', '/api/meals', { day: '2026-12-05', slot: 'dinner', title: 'Nudeln' }); // Zutaten hängen am Gericht
  await anna.call('PUT', '/api/meals', { day: '2026-12-07', slot: 'dinner', title: 'Schon belegt' });
  await anna.call('POST', '/api/meals/copy-week', { from: '2026-11-30', to: '2026-12-07' });
  const week = (await anna.call('GET', '/api/meals?week=2026-12-07')).body;
  const monday = week.meals.filter((m) => m.day === '2026-12-07' && m.slot === 'dinner');
  assert.equal(monday.length, 1);
  assert.equal(monday[0].title, 'Schon belegt');
  const shop = (await anna.call('POST', '/api/meals/shopping', { week: '2026-11-30' })).body;
  assert.ok(shop.added >= 2, JSON.stringify(shop));
  const again = (await anna.call('POST', '/api/meals/shopping', { week: '2026-11-30' })).body;
  assert.equal(again.added, 0); // nichts doppelt auf die Liste
});

test('Wiederherstellung: kaputtes Backup lässt alles beim Alten', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna } = await wg(api);
  await anna.call('POST', '/api/shopping', { name: 'Milch' });
  assert.equal((await anna.call('POST', '/api/restore', { app: 'nestwerk' })).status, 400);
  assert.equal((await anna.call('POST', '/api/restore', { app: 'fremd', members: [] })).status, 400);
  assert.equal((await anna.call('GET', '/api/shopping')).body.open.length, 1);
});
