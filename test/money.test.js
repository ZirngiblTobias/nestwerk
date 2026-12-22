'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { splitEqual, computeBalances, suggestSettlements } = require('../src/money');

test('splitEqual verteilt Cent-Reste reihum und verliert nichts', () => {
  assert.deepEqual(splitEqual(1000, [1, 2, 3]).map((s) => s.share_cents), [334, 333, 333]);
  assert.deepEqual(splitEqual(1, [1, 2]).map((s) => s.share_cents), [1, 0]);
  for (const total of [1, 99, 1000, 12345]) {
    assert.equal(splitEqual(total, [1, 2, 3, 4, 5, 6, 7]).reduce((n, s) => n + s.share_cents, 0), total);
  }
});

test('computeBalances: bezahlt minus Anteil', () => {
  const b = computeBalances([1, 2], new Map([[1, 3000]]), new Map([[1, 1500], [2, 1500]]));
  assert.deepEqual(b.map((x) => x.balance_cents), [1500, -1500]);
});

test('suggestSettlements gleicht alles mit wenigen Zahlungen aus', () => {
  const balances = [
    { member_id: 1, balance_cents: 5000 },
    { member_id: 2, balance_cents: -2000 },
    { member_id: 3, balance_cents: -3000 },
    { member_id: 4, balance_cents: 0 }
  ];
  const result = suggestSettlements(balances);
  assert.equal(result.length, 2);
  const after = new Map(balances.map((b) => [b.member_id, b.balance_cents]));
  for (const p of result) {
    after.set(p.from_id, after.get(p.from_id) + p.amount_cents);
    after.set(p.to_id, after.get(p.to_id) - p.amount_cents);
  }
  assert.ok([...after.values()].every((v) => v === 0));
});
