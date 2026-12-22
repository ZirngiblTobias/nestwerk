'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/create-app');

/** Startet eine Test-App mit In-Memory-Datenbank und fester Uhr. */
async function startApp({ today = '2026-12-04' } = {}) {
  let clock = new Date(`${today}T10:00:00Z`);
  const { app, db } = createApp({ dbPath: ':memory:', now: () => clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  /** Ein "Browser" mit eigenem Cookie. */
  function client() {
    let cookie = '';
    async function call(method, url, body, extraHeaders = {}) {
      const res = await fetch(base + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    }
    return { call };
  }

  return {
    base,
    db,
    client,
    setToday: (iso) => { clock = new Date(`${iso}T10:00:00Z`); },
    close: () => new Promise((resolve) => server.close(() => { db.close(); resolve(); }))
  };
}

/** Haushalt mit Anna (Admin) und Ben einrichten. */
async function household(api) {
  const anna = api.client();
  const r = await anna.call('POST', '/api/auth/setup', { household: 'WG Lindenstraße', name: 'Anna', emoji: '🦊', password: 'geheim1', starter: false });
  assert.equal(r.status, 201);
  const invite = await anna.call('POST', '/api/invites');
  assert.equal(invite.status, 201);
  const ben = api.client();
  const join = await ben.call('POST', '/api/auth/join', { token: invite.body.token, name: 'Ben', emoji: '🐻', password: 'geheim2' });
  assert.equal(join.status, 201);
  const members = (await anna.call('GET', '/api/members')).body;
  return { anna, ben, annaId: members[0].id, benId: members[1].id };
}

test('Einrichtung, Login, Logout und Schutz der API', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const guest = api.client();

  let status = (await guest.call('GET', '/api/auth/status')).body;
  assert.equal(status.setupDone, false);
  assert.equal((await guest.call('GET', '/api/feed')).status, 401);

  const { annaId } = await household(api);
  status = (await guest.call('GET', '/api/auth/status')).body;
  assert.equal(status.setupDone, true);
  assert.equal(status.members.length, 2);
  assert.equal(status.me, null);
  assert.equal(status.members[0].password_hash, undefined, 'keine Hashes nach außen');

  // zweite Einrichtung verboten
  assert.equal((await guest.call('POST', '/api/auth/setup', { household: 'X', name: 'Y', password: 'abcdef' })).status, 409);

  const wrong = await guest.call('POST', '/api/auth/login', { member_id: annaId, password: 'falsch' });
  assert.equal(wrong.status, 400);
  const ok = await guest.call('POST', '/api/auth/login', { member_id: annaId, password: 'geheim1', starter: false });
  assert.equal(ok.status, 200);
  assert.equal((await guest.call('GET', '/api/auth/status')).body.me.name, 'Anna');
  assert.equal((await guest.call('GET', '/api/feed')).status, 200);
  await guest.call('POST', '/api/auth/logout');
  assert.equal((await guest.call('GET', '/api/feed')).status, 401);
});

test('Einladungen sind einmalig und Login wird nach vielen Fehlversuchen gebremst', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const anna = api.client();
  await anna.call('POST', '/api/auth/setup', { household: 'Familie', name: 'Anna', password: 'geheim1', starter: false });
  const invite = (await anna.call('POST', '/api/invites')).body;
  const c1 = api.client();
  assert.equal((await c1.call('GET', `/api/auth/invite/${invite.token}`)).body.valid, true);
  assert.equal((await c1.call('POST', '/api/auth/join', { token: invite.token, name: 'Ben', password: 'geheim2' })).status, 201);
  const c2 = api.client();
  assert.equal((await c2.call('POST', '/api/auth/join', { token: invite.token, name: 'Cem', password: 'geheim3' })).status, 400);

  const annaId = (await anna.call('GET', '/api/members')).body[0].id;
  const attacker = api.client();
  for (let i = 0; i < 8; i++) await attacker.call('POST', '/api/auth/login', { member_id: annaId, password: 'x' });
  assert.equal((await attacker.call('POST', '/api/auth/login', { member_id: annaId, password: 'geheim1' })).status, 429);
});

test('CSRF-Schutz: ändernde Anfragen nur als JSON und von der eigenen Seite', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const form = await fetch(`${api.base}/api/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'household=x&name=y&password=abcdef'
  });
  assert.equal(form.status, 415);
  const foreign = await api.client().call('POST', '/api/auth/setup', { household: 'x', name: 'y', password: 'abcdef' }, { Origin: 'https://evil.example' });
  assert.equal(foreign.status, 403);
});

test('Putzplan: erledigen, Rotation, Punkte, Rückgängig', async (t) => {
  const api = await startApp({ today: '2026-12-04' });
  t.after(api.close);
  const { anna, ben, annaId, benId } = await household(api);

  const chore = (await anna.call('POST', '/api/chores', {
    title: 'Bad putzen', icon: '🛁', points: 3, interval_days: 7, member_ids: [annaId, benId], next_due: '2026-12-04'
  })).body;
  assert.equal(chore.assignee_id, annaId);

  const done = await anna.call('POST', `/api/chores/${chore.id}/done`);
  assert.equal(done.status, 200);
  let data = (await ben.call('GET', '/api/chores')).body;
  assert.equal(data.chores[0].assignee_id, benId, 'Ben ist als Nächstes dran');
  assert.equal(data.chores[0].next_due, '2026-12-11');
  assert.equal(data.leaderboard.month.find((r) => r.member_id === annaId).points, 3);

  // Ben überspringt -> Anna wieder dran, keine Punkte
  await ben.call('POST', `/api/chores/${chore.id}/skip`);
  data = (await ben.call('GET', '/api/chores')).body;
  assert.equal(data.chores[0].assignee_id, annaId);
  assert.equal(data.leaderboard.total.find((r) => r.member_id === benId).points, 0);

  // Bens Skip rückgängig -> Ben wieder dran, alter Termin
  const [skipLog, annaLog] = data.history;
  assert.equal((await ben.call('DELETE', `/api/chores/log/${annaLog.id}`)).status, 403, 'fremde Einträge nicht');
  assert.equal((await ben.call('DELETE', `/api/chores/log/${skipLog.id}`)).status, 204);
  data = (await ben.call('GET', '/api/chores')).body;
  assert.equal(data.chores[0].assignee_id, benId);
  assert.equal(data.chores[0].next_due, '2026-12-11');

  // einmalige Aufgabe verschwindet nach Erledigen
  const once = (await anna.call('POST', '/api/chores', { title: 'Keller ausmisten', points: 5, interval_days: 0 })).body;
  await ben.call('POST', `/api/chores/${once.id}/done`);
  data = (await anna.call('GET', '/api/chores')).body;
  assert.equal(data.chores.some((c) => c.id === once.id), false);

  // Pinnwand bekommt Meldungen
  const feed = (await anna.call('GET', '/api/feed')).body;
  assert.ok(feed.posts.some((p) => p.kind === 'activity' && p.body.includes('Bad putzen')));
});

test('Einkaufsliste: keine Duplikate (auch mit Umlauten), abhaken, Vorschläge', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, ben } = await household(api);

  const milk = (await anna.call('POST', '/api/shopping', { name: 'Äpfel', note: '1 kg' })).body;
  const again = await ben.call('POST', '/api/shopping', { name: 'äpfel' });
  assert.equal(again.body.duplicate, true);
  await anna.call('POST', '/api/shopping', { name: 'Brot' });

  await ben.call('PATCH', `/api/shopping/${milk.id}`, { done: true });
  let list = (await anna.call('GET', '/api/shopping')).body;
  assert.equal(list.open.length, 1);
  assert.equal(list.done.length, 1);
  assert.ok(list.suggestions.includes('Äpfel'));
  assert.ok(!list.suggestions.includes('Brot'), 'offene Artikel nicht vorschlagen');

  await anna.call('POST', '/api/shopping/clear-done');
  list = (await anna.call('GET', '/api/shopping')).body;
  assert.equal(list.done.length, 0);
});

test('Ausgaben: Salden, eigene Aufteilung, Ausgleich, Rechte', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, ben, annaId, benId } = await household(api);

  // Anna zahlt 30 € für beide, Ben zahlt 10 € nur für sich
  const e1 = await anna.call('POST', '/api/expenses', { title: 'Wocheneinkauf', amount: '30,00', paid_by: annaId, member_ids: [annaId, benId], category: 'Lebensmittel' });
  assert.equal(e1.status, 201);
  await ben.call('POST', '/api/expenses', { title: 'Pizza', amount: 10, paid_by: benId, member_ids: [benId] });

  let data = (await anna.call('GET', '/api/expenses')).body;
  const bal = (id) => data.balances.find((b) => b.member_id === id).balance_cents;
  assert.equal(bal(annaId), 1500);
  assert.equal(bal(benId), -1500);
  assert.deepEqual(data.settlements, [{ from_id: benId, to_id: annaId, amount_cents: 1500 }]);

  // eigene Aufteilung muss aufgehen
  const badSplit = await anna.call('POST', '/api/expenses', { title: 'Strom', amount: 100, paid_by: annaId, split: 'custom', shares: { [annaId]: 40, [benId]: 50 } });
  assert.equal(badSplit.status, 400);
  const goodSplit = await anna.call('POST', '/api/expenses', { title: 'Strom', amount: 100, paid_by: annaId, split: 'custom', shares: { [annaId]: 40, [benId]: 60 } });
  assert.equal(goodSplit.status, 201);

  // Ben darf Annas Ausgabe nicht löschen
  assert.equal((await ben.call('DELETE', `/api/expenses/${e1.body.id}`)).status, 403);

  // Ben gleicht aus
  data = (await anna.call('GET', '/api/expenses')).body;
  assert.equal(bal(benId), -7500);
  await ben.call('POST', '/api/expenses/settle', { from_id: benId, to_id: annaId, amount: 75 });
  data = (await anna.call('GET', '/api/expenses')).body;
  assert.equal(bal(benId), 0);
  assert.equal(data.settlements.length, 0);

  // Monatsstatistik zählt Ausgleich nicht als Ausgabe
  assert.equal(data.month.total_cents, 3000 + 1000 + 10000);
});

test('Mitglied mit offenem Saldo kann nicht ausziehen, Admin-Rechte werden geprüft', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, ben, annaId, benId } = await household(api);
  await anna.call('POST', '/api/expenses', { title: 'Klopapier', amount: 8, paid_by: annaId, member_ids: [annaId, benId] });
  assert.equal((await ben.call('POST', '/api/invites')).status, 403);
  assert.equal((await ben.call('DELETE', `/api/members/${annaId}`)).status, 403);
  assert.equal((await anna.call('DELETE', `/api/members/${benId}`)).status, 409);
  await ben.call('POST', '/api/expenses/settle', { from_id: benId, to_id: annaId, amount: 4 });
  assert.equal((await anna.call('DELETE', `/api/members/${benId}`)).status, 204);
  assert.equal((await ben.call('GET', '/api/feed')).status, 401, 'ausgezogen = abgemeldet');
});

test('Backup und Wiederherstellung', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const { anna, ben, annaId, benId } = await household(api);
  await anna.call('POST', '/api/feed', { body: 'Hallo WG!' });
  await anna.call('POST', '/api/expenses', { title: 'Spüli', amount: 3, paid_by: annaId, member_ids: [annaId, benId] });
  assert.equal((await ben.call('GET', '/api/backup')).status, 403);
  const backup = (await anna.call('GET', '/api/backup')).body;
  assert.equal(backup.app, 'nestwerk');
  assert.ok(backup.members[0].password_hash.startsWith('scrypt$'));

  await anna.call('POST', '/api/feed', { body: 'wird verworfen' });
  assert.equal((await anna.call('POST', '/api/restore', backup)).status, 200);
  // Sitzungen sind weg -> neu anmelden
  assert.equal((await anna.call('GET', '/api/feed')).status, 401);
  await anna.call('POST', '/api/auth/login', { member_id: annaId, password: 'geheim1', starter: false });
  const feed = (await anna.call('GET', '/api/feed')).body;
  assert.ok(feed.posts.some((p) => p.body === 'Hallo WG!'));
  assert.ok(!feed.posts.some((p) => p.body === 'wird verworfen'));
});

test('Familie: Kinderprofile ohne Login, Startaufgaben, Ausgaben ohne Aufteilung', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const mama = api.client();
  const r = await mama.call('POST', '/api/auth/setup', {
    household: 'Familie Berger', mode: 'familie', name: 'Mama', password: 'geheim1',
    kids: [{ name: 'Lina', emoji: '🦄' }, { name: 'Tom', emoji: '🦖' }]
  });
  assert.equal(r.status, 201);

  const status = (await mama.call('GET', '/api/auth/status')).body;
  assert.equal(status.household.mode, 'familie');
  assert.equal(status.household.split_expenses, false);
  assert.equal(status.members.length, 1, 'nur Erwachsene als Login-Kachel');

  const members = (await mama.call('GET', '/api/members')).body;
  const kids = members.filter((m) => m.kind === 'child');
  assert.deepEqual(kids.map((k) => k.name), ['Lina', 'Tom']);
  assert.equal((await api.client().call('POST', '/api/auth/login', { member_id: kids[0].id, password: '' })).status, 400);

  // Startaufgaben inkl. Kinderaufgaben, die nur den Kindern gehören
  const chores = (await mama.call('GET', '/api/chores')).body.chores;
  const zimmer = chores.find((c) => c.title === 'Zimmer aufräumen');
  assert.deepEqual(zimmer.member_ids, kids.map((k) => k.id));
  // Mama trägt für Lina ein -> Punkte bei Lina
  await mama.call('POST', `/api/chores/${zimmer.id}/done`, { member_id: kids[0].id });
  const board = (await mama.call('GET', '/api/chores')).body.leaderboard.month;
  assert.equal(board.find((b) => b.member_id === kids[0].id).points, 2);

  // Papa zieht per Einladung ein und gehört automatisch zu den "alle"-Aufgaben
  const inv = (await mama.call('POST', '/api/invites')).body;
  const papa = api.client();
  await papa.call('POST', '/api/auth/join', { token: inv.token, name: 'Papa', password: 'geheim2' });
  const papaId = (await mama.call('GET', '/api/members')).body.find((m) => m.name === 'Papa').id;
  const after = (await papa.call('GET', '/api/chores')).body.chores;
  assert.ok(after.find((c) => c.title === 'Bad putzen').member_ids.includes(papaId), 'Erwachsenen-Aufgabe');
  assert.ok(!after.find((c) => c.title === 'Zimmer aufräumen').member_ids.includes(papaId), 'Kinderaufgabe nicht');

  // Ausgaben werden nicht aufgeteilt -> keine Schulden
  await papa.call('POST', '/api/expenses', { title: 'Wocheneinkauf', amount: 120, paid_by: papaId, member_ids: [papaId] });
  const fin = (await mama.call('GET', '/api/expenses')).body;
  assert.equal(fin.split, false);
  assert.ok(fin.balances.every((b) => b.balance_cents === 0));
  assert.equal(fin.month.by_member[0].total, 12000);
  // Kinder können nicht zahlen
  assert.equal((await mama.call('POST', '/api/expenses', { title: 'Eis', amount: 3, paid_by: kids[1].id })).status, 400);

  // Kinderprofil anlegen, umbenennen, entfernen
  const baby = (await mama.call('POST', '/api/members/children', { name: 'Mia', emoji: '🐣' })).body;
  assert.equal((await mama.call('PATCH', `/api/members/${baby.id}`, { name: 'Mia Sophie' })).status, 200);
  assert.equal((await papa.call('POST', '/api/members/children', { name: 'X' })).status, 403);
  assert.equal((await mama.call('DELETE', `/api/members/${baby.id}`)).status, 204);
});

test('Haushaltsform wechseln setzt den Standard fürs Aufteilen', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const me = api.client();
  await me.call('POST', '/api/auth/setup', { household: 'Meins', mode: 'single', name: 'Tobi', password: 'geheim1', starter: false });
  let hh = (await me.call('GET', '/api/household')).body;
  assert.deepEqual([hh.mode, hh.split_expenses], ['single', false]);
  hh = (await me.call('PATCH', '/api/household', { mode: 'paar' })).body;
  assert.deepEqual([hh.mode, hh.split_expenses], ['paar', true]);
  hh = (await me.call('PATCH', '/api/household', { split_expenses: false, meal_slots: ['lunch', 'dinner'] })).body;
  assert.deepEqual([hh.split_expenses, hh.meal_slots], [false, ['lunch', 'dinner']]);
  assert.equal((await me.call('PATCH', '/api/household', { meal_slots: [] })).status, 400);
});

test('Essensplan: planen, Gerichte-Sammlung, Teilnahme, Woche übernehmen, Zutaten einkaufen', async (t) => {
  const api = await startApp({ today: '2026-12-02' }); // Mittwoch
  t.after(api.close);
  const { anna, ben, benId } = await household(api);

  const week = (await anna.call('GET', '/api/meals?week=2026-12-04')).body;
  assert.equal(week.week_start, '2026-11-30', 'Montag der Woche');
  assert.equal(week.days.length, 7);
  assert.deepEqual(week.slots, ['dinner']);

  const meal = (await anna.call('PUT', '/api/meals', {
    day: '2026-12-04', slot: 'dinner', title: 'Lasagne', cook_id: benId, ingredients: 'Nudelplatten\nHackfleisch, 500 g\nTomaten, 2 Dosen'
  })).body;
  assert.equal(meal.cook_id, benId);

  // gleicher Platz -> überschreiben statt doppelt
  await anna.call('PUT', '/api/meals', { day: '2026-12-04', slot: 'dinner', title: 'lasagne', cook_id: benId });
  let data = (await ben.call('GET', '/api/meals')).body;
  assert.equal(data.meals.length, 1);
  assert.equal(data.dishes.length, 1, 'gleicher Name = gleiches Gericht');
  assert.ok(data.dishes[0].ingredients.includes('Hackfleisch'));

  // Teilnahme
  await ben.call('POST', `/api/meals/${meal.id}/attendance`, { status: 'out' });
  data = (await anna.call('GET', '/api/meals')).body;
  assert.equal(data.meals[0].attendance[benId], 'out');

  // Zutaten auf die Einkaufsliste, Duplikate werden übersprungen
  await anna.call('POST', '/api/shopping', { name: 'Tomaten' });
  const shop = (await anna.call('POST', '/api/meals/shopping', { week: '2026-12-02' })).body;
  assert.deepEqual(shop, { added: 2, skipped: 1 });
  const list = (await anna.call('GET', '/api/shopping')).body;
  assert.ok(list.open.some((i) => i.name === 'Hackfleisch' && i.note === '500 g'));

  // Woche übernehmen
  const copy = (await anna.call('POST', '/api/meals/copy-week', { from: '2026-11-30', to: '2026-12-07' })).body;
  assert.equal(copy.copied, 1);
  const next = (await anna.call('GET', '/api/meals?week=2026-12-07')).body;
  assert.equal(next.meals[0].day, '2026-12-11');

  // Favorit + Umbenennen eines Gerichts ändert geplante Mahlzeiten mit
  const dish = data.dishes[0];
  await anna.call('PATCH', `/api/dishes/${dish.id}`, { favorite: true, name: 'Omas Lasagne' });
  data = (await anna.call('GET', '/api/meals?week=2026-12-07')).body;
  assert.equal(data.meals[0].title, 'Omas Lasagne');
  assert.equal(data.dishes[0].favorite, 1);

  // Pinnwand-Meldung, wer kocht
  const feed = (await anna.call('GET', '/api/feed')).body;
  assert.ok(feed.posts.some((p) => p.body.includes('Ben kocht am Freitag: Lasagne')));
});

test('Kinder: PIN-Login, eingeschränkte Rechte, Bestätigung und Belohnungen', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const mama = api.client();
  await mama.call('POST', '/api/auth/setup', { household: 'Familie Berger', mode: 'familie', name: 'Mama', password: 'geheim1', starter: false, kids: [{ name: 'Lina' }] });
  let members = (await mama.call('GET', '/api/members')).body;
  const lina = members.find((m) => m.name === 'Lina');
  assert.equal(lina.has_pin, 0);

  // ohne PIN kein Login und keine Kachel
  const kid = api.client();
  assert.equal((await kid.call('GET', '/api/auth/status')).body.kids.length, 0);
  assert.equal((await kid.call('POST', '/api/auth/kid-login', { member_id: lina.id, pin: '1234' })).status, 400);

  // PIN setzen (ungültige PIN wird abgelehnt)
  assert.equal((await mama.call('PATCH', `/api/members/${lina.id}`, { pin: '12a4' })).status, 400);
  assert.equal((await mama.call('PATCH', `/api/members/${lina.id}`, { pin: '4711' })).status, 200);
  assert.equal((await kid.call('GET', '/api/auth/status')).body.kids[0].name, 'Lina');
  assert.equal((await kid.call('POST', '/api/auth/kid-login', { member_id: lina.id, pin: '0000' })).status, 400);
  assert.equal((await kid.call('POST', '/api/auth/kid-login', { member_id: lina.id, pin: '4711' })).status, 200);
  // Kinder dürfen nur in den Kinder-Bereich
  assert.equal((await kid.call('GET', '/api/expenses')).status, 403);
  assert.equal((await kid.call('GET', '/api/chores')).status, 403);
  assert.equal((await kid.call('POST', '/api/auth/login', { member_id: lina.id, password: '4711' })).status, 400, 'PIN gilt nicht als Passwort');
  assert.equal((await mama.call('GET', '/api/kids/me')).status, 403, 'Eltern nicht im Kinder-Bereich');

  // Aufgabe für Lina
  const chore = (await mama.call('POST', '/api/chores', { title: 'Zimmer aufräumen', icon: '🧸', points: 3, interval_days: 1, member_ids: [lina.id] })).body;
  const other = (await mama.call('POST', '/api/chores', { title: 'Steuer', points: 5, interval_days: 30, member_ids: [members[0].id] })).body;
  let me = (await kid.call('GET', '/api/kids/me')).body;
  assert.deepEqual(me.chores.map((c) => c.title), ['Zimmer aufräumen']);
  assert.equal((await kid.call('POST', `/api/kids/chores/${other.id}/done`)).status, 403);

  // Erledigt melden -> wartet auf Bestätigung, noch keine Sterne
  const done = (await kid.call('POST', `/api/kids/chores/${chore.id}/done`)).body;
  assert.equal(done.pending, true);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.equal(me.stars.available, 0);
  assert.equal(me.pending.length, 1);

  // Ablehnen -> Aufgabe wieder offen
  let pending = (await mama.call('GET', '/api/chores')).body.pending;
  await mama.call('POST', `/api/chores/log/${pending[0].id}/reject`);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.equal(me.pending.length, 0);
  assert.equal(me.chores[0].next_due, '2026-12-04');

  // Nochmal melden und bestätigen -> 3 Sterne
  await kid.call('POST', `/api/kids/chores/${chore.id}/done`);
  pending = (await mama.call('GET', '/api/chores')).body.pending;
  await mama.call('POST', `/api/chores/log/${pending[0].id}/approve`);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.equal(me.stars.available, 3);

  // Belohnungen
  const eis = (await mama.call('POST', '/api/rewards', { title: 'Eis essen', icon: '🍦', cost: 3 })).body;
  const kino = (await mama.call('POST', '/api/rewards', { title: 'Kino', icon: '🎬', cost: 10 })).body;
  assert.equal((await kid.call('POST', `/api/kids/rewards/${kino.id}/redeem`)).status, 400);
  assert.equal((await kid.call('POST', `/api/kids/rewards/${eis.id}/redeem`)).status, 201);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.deepEqual([me.stars.reserved, me.stars.available], [3, 0]);
  assert.equal((await kid.call('POST', `/api/kids/rewards/${eis.id}/redeem`)).status, 400, 'reservierte Sterne nicht doppelt');

  const r = (await mama.call('GET', '/api/rewards')).body;
  assert.equal(r.redemptions[0].status, 'pending');
  await mama.call('POST', `/api/rewards/redemptions/${r.redemptions[0].id}/approve`);
  me = (await kid.call('GET', '/api/kids/me')).body;
  assert.deepEqual([me.stars.earned, me.stars.spent, me.stars.available], [3, 3, 0]);

  // Ohne Bestätigungspflicht zählen Sterne sofort
  await mama.call('PATCH', '/api/household', { kid_approval: false });
  await mama.call('PATCH', `/api/chores/${chore.id}`, { next_due: '2026-12-04' });
  assert.equal((await kid.call('POST', `/api/kids/chores/${chore.id}/done`)).body.pending, false);
  assert.equal((await kid.call('GET', '/api/kids/me')).body.stars.available, 3);

  // PIN entfernen meldet das Kind ab
  await mama.call('PATCH', `/api/members/${lina.id}`, { pin: '' });
  assert.equal((await kid.call('GET', '/api/kids/me')).status, 401);
  members = (await mama.call('GET', '/api/members')).body;
  assert.equal(members.find((m) => m.name === 'Lina').has_pin, 0);
});
