const test = require('node:test');
const assert = require('node:assert/strict');
const { PurchaseStatus: S, canTransition } = require('../src/domain/enums/purchase-status');

test('permite las transiciones del flujo normal', () => {
  assert.ok(canTransition(S.PENDING, S.PAYMENT_IN_PROGRESS));
  assert.ok(canTransition(S.PAYMENT_IN_PROGRESS, S.PAID));
  assert.ok(canTransition(S.PAID, S.DISPENSING));
  assert.ok(canTransition(S.DISPENSING, S.COMPLETED));
});

test('no permite saltos de estado', () => {
  assert.equal(canTransition(S.PENDING, S.COMPLETED), false);
  assert.equal(canTransition(S.PENDING, S.PAID), false);
  assert.equal(canTransition(S.PAID, S.COMPLETED), false);
});

test('los estados finales no tienen salidas', () => {
  const finals = [S.COMPLETED, S.CANCELLED, S.REFUNDED, S.FAILED, S.MANUAL_REVIEW];
  for (const from of finals) {
    for (const to of Object.values(S)) {
      assert.equal(canTransition(from, to), false, `${from} -> ${to}`);
    }
  }
});
