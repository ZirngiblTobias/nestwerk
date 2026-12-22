'use strict';

/**
 * Rechenlogik für geteilte Ausgaben – ohne Datenbank, gut testbar.
 *
 * Saldo eines Mitglieds = was es bezahlt hat − was sein Anteil war.
 *   Saldo > 0: bekommt Geld zurück
 *   Saldo < 0: schuldet Geld
 * Die Summe aller Salden ist immer 0.
 */

/**
 * Teilt einen Betrag gleichmäßig in Cent auf. Übrige Cent gehen reihum an die
 * ersten Personen, damit die Summe exakt stimmt (10,00 € / 3 = 3,34 + 3,33 + 3,33).
 */
function splitEqual(totalCents, memberIds) {
  const n = memberIds.length;
  const base = Math.floor(totalCents / n);
  let rest = totalCents - base * n;
  return memberIds.map((id) => ({ member_id: id, share_cents: base + (rest-- > 0 ? 1 : 0) }));
}

/** paid/owed: Map memberId -> Cent. Liefert sortierte Salden. */
function computeBalances(memberIds, paid, owed) {
  return memberIds.map((id) => {
    const p = paid.get(id) || 0;
    const o = owed.get(id) || 0;
    return { member_id: id, paid_cents: p, owed_cents: o, balance_cents: p - o };
  });
}

/**
 * Schlägt möglichst wenige Zahlungen vor, mit denen alle Salden auf 0 kommen.
 * Gierig: Wer am meisten schuldet, zahlt an den, der am meisten bekommt.
 */
function suggestSettlements(balances) {
  const creditors = balances.filter((b) => b.balance_cents > 0).map((b) => ({ id: b.member_id, rest: b.balance_cents }));
  const debtors = balances.filter((b) => b.balance_cents < 0).map((b) => ({ id: b.member_id, rest: -b.balance_cents }));
  creditors.sort((a, b) => b.rest - a.rest);
  debtors.sort((a, b) => b.rest - a.rest);

  const result = [];
  let c = 0;
  let d = 0;
  while (c < creditors.length && d < debtors.length) {
    const amount = Math.min(creditors[c].rest, debtors[d].rest);
    if (amount > 0) result.push({ from_id: debtors[d].id, to_id: creditors[c].id, amount_cents: amount });
    creditors[c].rest -= amount;
    debtors[d].rest -= amount;
    if (creditors[c].rest === 0) c++;
    if (debtors[d].rest === 0) d++;
  }
  return result;
}

module.exports = { splitEqual, computeBalances, suggestSettlements };
