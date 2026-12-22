'use strict';

/** Beispiel-WG für die Demo. Passwort für alle: demo123 */
function seedWg(call) {
  const ok = (r) => {
    if (r.status >= 400) throw new Error(JSON.stringify(r.body));
    return r.body;
  };
  const as = (name) => ok(call('POST', '/api/auth/login', { member_id: ids[name], password: 'demo123' }));
  const ids = {};

  ok(call('POST', '/api/auth/setup', { household: 'WG Lindenstraße', mode: 'wg', starter: false, name: 'Anna', emoji: '🦊', color: '#e4583b', password: 'demo123' }));
  const invites = [ok(call('POST', '/api/invites')).token, ok(call('POST', '/api/invites')).token];
  ok(call('POST', '/api/auth/join', { token: invites[0], name: 'Ben', emoji: '🐻', color: '#3b82c4', password: 'demo123' }));
  ok(call('POST', '/api/auth/join', { token: invites[1], name: 'Cem', emoji: '🐸', color: '#2c9466', password: 'demo123' }));
  ok(call('GET', '/api/members')).forEach((m) => (ids[m.name] = m.id));
  const { Anna: A, Ben: B, Cem: C } = ids;

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const day = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  // Ausgaben nicht vor den Monatsanfang legen, damit die Monatsstatistik gefüllt ist
  const thisMonth = (offset) => (day(offset).slice(0, 7) === day(0).slice(0, 7) ? day(offset) : day(0));

  as('Anna');
  const chores = [
    ['Bad putzen', '🛁', 3, 7, [A, B, C], day(-1)],
    ['Müll rausbringen', '🗑️', 1, 3, [B, C, A], day(0)],
    ['Küche wischen', '🧽', 2, 7, [C, A, B], day(2)],
    ['Staubsaugen', '🧹', 2, 7, [A, B, C], day(4)],
    ['Pflanzen gießen', '🪴', 1, 3, [B, A], day(1)],
    ['Kühlschrank ausmisten', '🧊', 4, 30, [A, B, C], day(12)]
  ].map(([title, icon, points, interval_days, member_ids, next_due]) =>
    ok(call('POST', '/api/chores', { title, icon, points, interval_days, member_ids, next_due })).id
  );
  for (const [name, n] of [['Anna', 'Hafermilch, 2 Packungen'], ['Anna', 'Tomaten, 500 g']]) {
    as(name);
    const [item, note = ''] = n.split(', ');
    ok(call('POST', '/api/shopping', { name: item, note }));
  }
  ok(call('POST', '/api/expenses', { title: 'Wocheneinkauf', amount: '64,80', paid_by: A, member_ids: [A, B, C], category: 'Lebensmittel', spent_on: thisMonth(-3) }));
  ok(call('POST', '/api/expenses', { title: 'Putzmittel & Schwämme', amount: '18,45', paid_by: A, member_ids: [A, B, C], category: 'Haushalt', spent_on: day(0) }));

  as('Ben');
  ok(call('POST', `/api/chores/${chores[3]}/done`));
  ok(call('POST', `/api/chores/${chores[4]}/done`));
  for (const n of ['Brot', 'Kaffee']) ok(call('POST', '/api/shopping', { name: n, note: n === 'Kaffee' ? 'Bohnen' : '' }));
  ok(call('POST', '/api/expenses', { title: 'Internet', amount: '39,99', paid_by: B, member_ids: [A, B, C], category: 'Strom & Internet', spent_on: thisMonth(-2) }));
  const pinned = ok(call('POST', '/api/feed', { body: 'Am Samstag kommt der Vermieter wegen der Heizung – ist irgendwer zwischen 10 und 12 Uhr zu Hause? 🔧' }));

  as('Cem');
  ok(call('POST', `/api/chores/${chores[2]}/done`));
  for (const n of ['Spülmittel', 'Klopapier']) ok(call('POST', '/api/shopping', { name: n }));
  for (const n of ['Butter', 'Eier', 'Nudeln', 'Käse']) {
    const item = ok(call('POST', '/api/shopping', { name: n }));
    ok(call('PATCH', `/api/shopping/${item.id}`, { done: true }));
  }
  ok(call('POST', '/api/shopping/clear-done'));
  ok(call('POST', '/api/expenses', { title: 'Pizzaabend', amount: 42, paid_by: C, split: 'custom', shares: { [A]: 14, [B]: 18, [C]: 10 }, category: 'Essen gehen', spent_on: thisMonth(-1) }));
  ok(call('POST', `/api/feed/${pinned.id}/reactions`, { emoji: '👍' }));
  const pizza = ok(call('POST', '/api/feed', { body: 'Wer hat Lust auf Pizza am Freitag? Ich heiz den Ofen vor 🍕' }));

  // Essensplan für die aktuelle Woche
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const weekDay = (n) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const plan = [
    [0, 'Spaghetti Bolognese', '🍝', A, 'Spaghetti, 500 g\nHackfleisch, 400 g\nPassierte Tomaten, 1 Flasche\nZwiebeln, 2'],
    [1, 'Linsencurry', '🍛', C, 'Rote Linsen, 250 g\nKokosmilch, 1 Dose\nCurrypaste'],
    [2, 'Reste-Abend', '🍽️', null, ''],
    [3, 'Ofengemüse mit Feta', '🥘', B, 'Paprika, 3\nZucchini, 2\nFeta, 1 Packung'],
    [4, 'Pizza selbstgemacht', '🍕', C, 'Mehl, 500 g\nHefe, 1 Würfel\nMozzarella, 2\nTomaten, 1 Dose'],
    [6, 'Pfannkuchen', '🥞', A, 'Mehl, 250 g\nEier, 4\nMilch, 500 ml']
  ];
  const mealIds = {};
  for (const [d, title, icon, cook, ingredients] of plan) {
    mealIds[d] = ok(call('PUT', '/api/meals', { day: weekDay(d), slot: 'dinner', title, cook_id: cook, ingredients })).id;
  }
  ok(call('POST', `/api/meals/${mealIds[4]}/attendance`, { status: 'in' }));
  for (const d of ok(call('GET', '/api/dishes'))) {
    const icon = plan.find((p) => p[1] === d.name)?.[2];
    ok(call('PATCH', `/api/dishes/${d.id}`, { icon, favorite: ['Pizza selbstgemacht', 'Linsencurry'].includes(d.name) }));
  }

  as('Anna');
  ok(call('POST', `/api/feed/${pinned.id}/pin`));
  ok(call('POST', `/api/feed/${pinned.id}/reactions`, { emoji: '👍' }));
  ok(call('POST', `/api/feed/${pizza.id}/reactions`, { emoji: '❤️' }));
  ok(call('POST', `/api/chores/${chores[1]}/done`));
  ok(call('POST', '/api/auth/logout'));
}

/** Beispiel-Familie: Sabine und Jonas (Passwort demo123), Lina und Tom (PIN 1234). */
function seedFamily(call) {
  const ok = (r) => {
    if (r.status >= 400) throw new Error(JSON.stringify(r.body));
    return r.body;
  };
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const day = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  ok(call('POST', '/api/auth/setup', {
    household: 'Familie Berger', mode: 'familie', starter: true, name: 'Sabine', emoji: '🌻', color: '#e4583b', password: 'demo123',
    kids: [{ name: 'Lina', emoji: '🦄', color: '#9a6ad6' }, { name: 'Tom', emoji: '🦖', color: '#2c9466' }]
  }));
  const invite = ok(call('POST', '/api/invites')).token;
  ok(call('POST', '/api/auth/join', { token: invite, name: 'Jonas', emoji: '🐻', color: '#3b82c4', password: 'demo123' }));
  const members = ok(call('GET', '/api/members'));
  const id = (name) => members.find((m) => m.name === name).id;
  ok(call('POST', '/api/auth/login', { member_id: id('Sabine'), password: 'demo123' }));
  for (const kid of ['Lina', 'Tom']) ok(call('PATCH', `/api/members/${id(kid)}`, { pin: '1234' }));

  for (const [title, icon, cost] of [['30 Min. länger aufbleiben', '🌙', 5], ['Eis essen gehen', '🍦', 10], ['Neues Buch', '📚', 15], ['Kinoabend', '🎬', 25]]) {
    ok(call('POST', '/api/rewards', { title, icon, cost }));
  }
  const chores = ok(call('GET', '/api/chores')).chores;
  const find = (t) => chores.find((c) => c.title === t);
  // Lina und Tom haben schon Sterne gesammelt
  for (let i = 0; i < 4; i++) ok(call('POST', `/api/chores/${find('Zimmer aufräumen').id}/done`, { member_id: id(i % 2 ? 'Tom' : 'Lina') }));
  ok(call('POST', `/api/chores/${find('Tisch decken').id}/done`, { member_id: id('Lina') }));
  ok(call('PATCH', `/api/chores/${find('Zimmer aufräumen').id}`, { next_due: day(0) }));
  ok(call('PATCH', `/api/chores/${find('Tisch decken').id}`, { next_due: day(0) }));
  ok(call('POST', '/api/chores', { title: 'Hausaufgaben', icon: '📚', points: 2, interval_days: 1, member_ids: [id('Lina'), id('Tom')], rotate: false, next_due: day(0) }));

  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const weekDay = (n) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  ok(call('PATCH', '/api/household', { meal_slots: ['lunch', 'dinner'] }));
  for (const [d, slot, title, cook, ingredients] of [
    [0, 'dinner', 'Spaghetti Bolognese', 'Jonas', 'Spaghetti, 500 g\nHackfleisch, 400 g\nPassierte Tomaten, 1 Flasche'],
    [1, 'dinner', 'Pfannkuchen', 'Sabine', 'Mehl, 250 g\nEier, 4\nMilch, 500 ml'],
    [2, 'lunch', 'Gemüsesuppe', 'Sabine', 'Karotten, 4\nKartoffeln, 500 g\nLauch, 1'],
    [3, 'dinner', 'Fischstäbchen mit Kartoffelbrei', 'Jonas', 'Fischstäbchen, 1 Packung\nKartoffeln, 1 kg'],
    [4, 'dinner', 'Pizza selbstgemacht', 'Jonas', 'Mehl, 500 g\nHefe, 1 Würfel\nMozzarella, 2'],
    [5, 'lunch', 'Bei Oma 👵', null, '']
  ]) ok(call('PUT', '/api/meals', { day: weekDay(d), slot, title, cook_id: cook ? id(cook) : null, ingredients }));

  for (const n of ['Milch', 'Brot', 'Bananen', 'Joghurt']) ok(call('POST', '/api/shopping', { name: n }));
  ok(call('POST', '/api/expenses', { title: 'Wocheneinkauf', amount: '87,40', paid_by: id('Sabine'), category: 'Lebensmittel', spent_on: day(0) }));
  ok(call('POST', '/api/expenses', { title: 'Schwimmkurs Lina', amount: 45, paid_by: id('Jonas'), category: 'Freizeit', spent_on: day(0) }));
  ok(call('POST', '/api/feed', { body: 'Elternabend am Donnerstag, 19 Uhr – wer geht hin? 🏫' }));
  ok(call('POST', '/api/auth/logout'));
}

module.exports = { seedWg, seedFamily };
