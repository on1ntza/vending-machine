const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JsonFileRepository = require('../src/repositories/json/json-file.repository');
const CashService = require('../src/services/cash.service');

async function setup(coins) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cash-'));
  const coinFile = path.join(dir, 'cash.json');
  await fs.writeFile(coinFile, JSON.stringify({ coins }));
  return new CashService(
    new JsonFileRepository(coinFile, 'coins', 'valueCents'),
    new JsonFileRepository(path.join(dir, 'cash-movements.json'), 'movements', 'id')
  );
}

test('el total se calcula a partir de las monedas', async () => {
  const cash = await setup([
    { valueCents: 50, quantity: 2 },
    { valueCents: 200, quantity: 1 },
  ]);
  assert.equal((await cash.getBox()).totalCents, 300);
});

test('insertar monedas aumenta la caja y registra un movimiento', async () => {
  const cash = await setup([
    { valueCents: 100, quantity: 1 },
    { valueCents: 200, quantity: 0 },
  ]);
  const result = await cash.insertCoins('PUR001', [{ valueCents: 200, quantity: 1 }]);
  assert.equal(result.amountCents, 200);
  assert.equal((await cash.getBox()).totalCents, 300);
  const movements = await cash.listMovements({ purchaseId: 'PUR001' });
  assert.equal(movements.length, 1);
  assert.equal(movements[0].type, 'INSERT');
});

test('rechaza monedas que la máquina no admite', async () => {
  const cash = await setup([{ valueCents: 100, quantity: 1 }]);
  await assert.rejects(
    cash.insertCoins('PUR001', [{ valueCents: 25, quantity: 1 }]),
    { code: 'INVALID_COIN' }
  );
});

test('dispenseChange descuenta las monedas de la caja', async () => {
  const cash = await setup([
    { valueCents: 20, quantity: 1 },
    { valueCents: 10, quantity: 2 },
  ]);
  const result = await cash.dispenseChange('PUR001', 40);
  assert.equal(result.amountCents, 40);
  assert.equal((await cash.getBox()).totalCents, 0);
});

test('sin vueltas posibles lanza CHANGE_UNAVAILABLE y no toca la caja', async () => {
  const cash = await setup([{ valueCents: 50, quantity: 1 }]);
  await assert.rejects(cash.dispenseChange('PUR001', 30), { code: 'CHANGE_UNAVAILABLE' });
  assert.equal((await cash.getBox()).totalCents, 50);
  assert.equal((await cash.listMovements()).length, 0);
});

test('canGiveChange cuenta las monedas recién introducidas', async () => {
  const cash = await setup([
    { valueCents: 50, quantity: 0 },
    { valueCents: 100, quantity: 0 },
  ]);
  assert.equal(await cash.canGiveChange(50), false);
  assert.equal(
    await cash.canGiveChange(50, [{ valueCents: 50, quantity: 1 }]),
    true
  );
});

test('refundCoins falla si no hay monedas suficientes en caja', async () => {
  const cash = await setup([{ valueCents: 100, quantity: 1 }]);
  await assert.rejects(
    cash.refundCoins('PUR001', [{ valueCents: 100, quantity: 2 }]),
    { code: 'VALIDATION_ERROR' }
  );
});
