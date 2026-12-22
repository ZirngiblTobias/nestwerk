'use strict';

/**
 * Geteilte Ausgaben
 *   GET    /api/expenses           – Ausgaben, Salden, Ausgleichsvorschläge, Monatsstatistik
 *   POST   /api/expenses           – Ausgabe anlegen
 *   PUT    /api/expenses/:id       – Ausgabe ändern
 *   DELETE /api/expenses/:id       – löschen (Ersteller, Zahler oder Admin)
 *   POST   /api/expenses/settle    – Ausgleichszahlung { from_id, to_id, amount }
 *
 * Aufteilung:
 *   split = "equal"  – gleichmäßig auf member_ids (Cent-Rest reihum)
 *   split = "custom" – eigene Beträge je Person in `shares` ({ memberId: Euro }); Summe muss stimmen
 *
 * Eine Ausgleichszahlung von A an B wird wie eine Ausgabe gebucht, die A
 * bezahlt hat und die zu 100 % B "gehört". So bleibt die Saldo-Rechnung einheitlich.
 *
 * Ist "Ausgaben aufteilen" ausgeschaltet (Standard bei Familie und Single), gehört
 * jede Ausgabe komplett der Person, die bezahlt hat. Es entstehen keine Schulden –
 * der Bereich ist dann eine reine Ausgabenübersicht.
 * Kinderprofile zahlen nie und werden nie belastet.
 */

const express = require('express');
const { splitEqual, computeBalances, suggestSettlements } = require('../money');
const { readHousehold } = require('../household');
const { badRequest, notFound, forbidden, toCents, parseId, cleanText, validDate } = require('../validation');

const CATEGORIES = [
  { name: 'Lebensmittel', icon: '🛒' },
  { name: 'Haushalt', icon: '🧽' },
  { name: 'Miete & Nebenkosten', icon: '🏠' },
  { name: 'Strom & Internet', icon: '💡' },
  { name: 'Freizeit', icon: '🎉' },
  { name: 'Essen gehen', icon: '🍕' },
  { name: 'Sonstiges', icon: '📦' }
];
const CATEGORY_NAMES = new Set(CATEGORIES.map((c) => c.name));

const fmt = (cents) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);

module.exports = function expenseRoutes({ db, today, activity }) {
  const router = express.Router();

  const recentExpenses = db.prepare('SELECT * FROM expenses ORDER BY spent_on DESC, id DESC LIMIT 300');
  const sharesFor = db.prepare('SELECT expense_id, member_id, share_cents FROM expense_shares WHERE expense_id IN (SELECT value FROM json_each(?))');
  const sharesOf = db.prepare('SELECT member_id, share_cents FROM expense_shares WHERE expense_id = ?');
  const paidSums = db.prepare('SELECT paid_by AS id, SUM(amount_cents) AS total FROM expenses GROUP BY paid_by');
  const owedSums = db.prepare('SELECT member_id AS id, SUM(share_cents) AS total FROM expense_shares GROUP BY member_id');
  const allMembers = db.prepare("SELECT id, active FROM members WHERE kind = 'adult' ORDER BY id");
  const activeIds = db.prepare("SELECT id FROM members WHERE active = 1 AND kind = 'adult'");
  const getMember = db.prepare("SELECT id, name, active FROM members WHERE id = ? AND kind = 'adult'");
  const monthByMember = db.prepare(`
    SELECT paid_by AS member_id, SUM(amount_cents) AS total FROM expenses
    WHERE kind = 'expense' AND spent_on >= ? GROUP BY paid_by ORDER BY total DESC
  `);
  const monthByCategory = db.prepare(`
    SELECT category, SUM(amount_cents) AS total FROM expenses
    WHERE kind = 'expense' AND spent_on >= ? GROUP BY category ORDER BY total DESC
  `);
  const monthMyShare = db.prepare(`
    SELECT COALESCE(SUM(s.share_cents), 0) AS total FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
    WHERE e.kind = 'expense' AND e.spent_on >= ? AND s.member_id = ?
  `);
  const insertExpense = db.prepare(`
    INSERT INTO expenses(kind, title, amount_cents, category, paid_by, spent_on, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const updateExpense = db.prepare('UPDATE expenses SET title = ?, amount_cents = ?, category = ?, paid_by = ?, spent_on = ? WHERE id = ?');
  const insertShare = db.prepare('INSERT INTO expense_shares(expense_id, member_id, share_cents) VALUES (?, ?, ?)');
  const clearShares = db.prepare('DELETE FROM expense_shares WHERE expense_id = ?');
  const getExpense = db.prepare('SELECT * FROM expenses WHERE id = ?');
  const deleteExpense = db.prepare('DELETE FROM expenses WHERE id = ?');

  function balances() {
    const paid = new Map(paidSums.all().map((r) => [r.id, r.total]));
    const owed = new Map(owedSums.all().map((r) => [r.id, r.total]));
    // aktive Mitglieder immer, ausgezogene nur mit offenem Betrag
    const ids = allMembers.all().filter((m) => m.active || (paid.get(m.id) || 0) !== (owed.get(m.id) || 0)).map((m) => m.id);
    return computeBalances(ids, paid, owed);
  }

  /** Prüft eine Ausgabe aus dem Request und berechnet die Anteile. */
  function readExpense(body) {
    const title = cleanText(body.title, 80);
    const cents = toCents(body.amount);
    const category = CATEGORY_NAMES.has(body.category) ? body.category : 'Sonstiges';
    const spentOn = body.spent_on || today();
    const payer = getMember.get(parseId(body.paid_by));
    const valid = new Set(activeIds.all().map((m) => m.id));

    if (!title) throw badRequest('Wofür war die Ausgabe?');
    if (cents === null) throw badRequest('Bitte einen gültigen Betrag eingeben.');
    if (!validDate(spentOn)) throw badRequest('Ungültiges Datum.');
    if (!payer || !payer.active) throw badRequest('Wer hat bezahlt?');

    let shares;
    if (!readHousehold(db).split_expenses) {
      shares = [{ member_id: payer.id, share_cents: cents }];
    } else if (body.split === 'custom') {
      const entries = Object.entries(body.shares || {})
        .map(([id, euro]) => ({ member_id: Number(id), share_cents: toCents(euro, { allowZero: true }) }))
        .filter((s) => s.share_cents !== 0);
      if (!entries.length || entries.some((s) => !valid.has(s.member_id) || s.share_cents === null)) {
        throw badRequest('Bitte die Beträge pro Person prüfen.');
      }
      const sum = entries.reduce((n, s) => n + s.share_cents, 0);
      if (sum !== cents) throw badRequest(`Die Anteile ergeben ${fmt(sum)}, die Ausgabe beträgt aber ${fmt(cents)}.`);
      shares = entries;
    } else {
      const ids = [...new Set((body.member_ids || []).map(Number))].filter((id) => valid.has(id));
      if (!ids.length) throw badRequest('Für wen war die Ausgabe? Wähle mindestens eine Person.');
      shares = splitEqual(cents, ids);
    }
    return { title, cents, category, spentOn, payer, shares };
  }

  router.get('/', (req, res) => {
    const list = recentExpenses.all();
    const shareRows = list.length ? sharesFor.all(JSON.stringify(list.map((e) => e.id))) : [];
    const byExpense = new Map();
    for (const s of shareRows) {
      if (!byExpense.has(s.expense_id)) byExpense.set(s.expense_id, []);
      byExpense.get(s.expense_id).push({ member_id: s.member_id, share_cents: s.share_cents });
    }
    const bal = balances();
    const monthStart = `${today().slice(0, 7)}-01`;
    const byCategory = monthByCategory.all(monthStart);
    res.json({
      split: readHousehold(db).split_expenses,
      categories: CATEGORIES,
      expenses: list.map((e) => ({ ...e, shares: byExpense.get(e.id) || [] })),
      balances: bal,
      settlements: suggestSettlements(bal),
      month: {
        start: monthStart,
        total_cents: byCategory.reduce((n, c) => n + c.total, 0),
        my_share_cents: monthMyShare.get(monthStart, req.member.id).total,
        by_category: byCategory,
        by_member: monthByMember.all(monthStart)
      }
    });
  });

  router.post('/', (req, res) => {
    const e = readExpense(req.body || {});
    const id = db.transaction(() => {
      const info = insertExpense.run('expense', e.title, e.cents, e.category, e.payer.id, e.spentOn, req.member.id);
      const expenseId = Number(info.lastInsertRowid);
      for (const s of e.shares) insertShare.run(expenseId, s.member_id, s.share_cents);
      return expenseId;
    })();
    const icon = CATEGORIES.find((c) => c.name === e.category)?.icon || '💶';
    activity(e.payer.id, icon, `${e.payer.name} hat ${fmt(e.cents)} für „${e.title}“ ausgelegt`);
    res.status(201).json(getExpense.get(id));
  });

  function assertMayChange(expense, member) {
    if (expense.created_by !== member.id && expense.paid_by !== member.id && member.role !== 'admin') {
      throw forbidden('Nur wer die Ausgabe eingetragen oder bezahlt hat, kann sie ändern.');
    }
  }

  router.put('/:id', (req, res) => {
    const existing = getExpense.get(parseId(req.params.id));
    if (!existing) throw notFound('Ausgabe nicht gefunden.');
    if (existing.kind !== 'expense') throw badRequest('Ausgleichszahlungen kann man nur löschen.');
    assertMayChange(existing, req.member);
    const e = readExpense(req.body || {});
    db.transaction(() => {
      updateExpense.run(e.title, e.cents, e.category, e.payer.id, e.spentOn, existing.id);
      clearShares.run(existing.id);
      for (const s of e.shares) insertShare.run(existing.id, s.member_id, s.share_cents);
    })();
    res.json({ ...getExpense.get(existing.id), shares: sharesOf.all(existing.id) });
  });

  router.delete('/:id', (req, res) => {
    const existing = getExpense.get(parseId(req.params.id));
    if (!existing) throw notFound('Ausgabe nicht gefunden.');
    assertMayChange(existing, req.member);
    deleteExpense.run(existing.id);
    res.status(204).end();
  });

  router.post('/settle', (req, res) => {
    const from = getMember.get(parseId(req.body?.from_id));
    const to = getMember.get(parseId(req.body?.to_id));
    const cents = toCents(req.body?.amount);
    if (!from || !to || from.id === to.id || cents === null) throw badRequest('Bitte Personen und Betrag prüfen.');
    db.transaction(() => {
      const info = insertExpense.run('settlement', `${from.name} → ${to.name}`, cents, 'Sonstiges', from.id, today(), req.member.id);
      insertShare.run(Number(info.lastInsertRowid), to.id, cents);
    })();
    activity(from.id, '🤝', `${from.name} hat ${to.name} ${fmt(cents)} zurückgezahlt`);
    res.status(201).json({ ok: true });
  });

  return router;
};
