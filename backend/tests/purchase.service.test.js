const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JsonFileRepository = require('../src/repositories/json/json-file.repository');
const ProductService = require('../src/services/product.service');
const InventoryService = require('../src/services/inventory.service');
const CashService = require('../src/services/cash.service');
const SalesService = require('../src/services/sales.service');
const PurchaseService = require('../src/services/purchase.service');
const SimulatedCardProvider = require('../src/services/payment-providers/simulated-card.provider');
const PaymentService = require('../src/services/payment.service');
const MachineService = require('../src/services/machine.service');

function fakeDispenser(behavior = 'ok') {
  const calls = [];
  return {
    calls,
    async dispense(position) {
      calls.push(position);
      if (behavior === 'throw') throw new Error('motor atascado');
      if (behavior === 'fail') return { success: false, position, message: 'atasco' };
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { success: true, position, message: 'ok' };
    },
  };
}

const DEFAULT_COINS = [10, 20, 50, 100, 200].map((valueCents) => ({ valueCents, quantity: 5 }));

async function setup({ stock = 5, dispenser = fakeDispenser(), coins = DEFAULT_COINS } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pur-'));
  const write = (name, content) =>
    fs.writeFile(path.join(dir, name), JSON.stringify(content));

  await write('products.json', {
    products: [
      { id: 'PROD001', name: 'Agua', priceCents: 120, active: true },
      { id: 'PROD002', name: 'Refresco', priceCents: 180, active: false },
    ],
  });
  await write('inventory.json', {
    inventory: [
      { productId: 'PROD001', quantity: stock, minQuantity: 1, position: 1, enabled: true },
      { productId: 'PROD002', quantity: 5, minQuantity: 1, position: 2, enabled: true },
    ],
  });
  await write('cash.json', { coins });
  await write('machine.json', {
    machine: [
      {
        id: 'VM001',
        name: 'Test',
        status: 'ACTIVE',
        maintenanceMode: false,
        currency: 'EUR',
        paymentMethods: { cash: true, card: true },
        configuration: { maxPurchaseAmountCents: 2000, allowCancellation: true, allowChange: true },
      },
    ],
  });

  const repo = (file, root, id) => new JsonFileRepository(path.join(dir, file), root, id);
  const purchaseRepo = repo('purchases.json', 'purchases', 'id');
  const inventory = new InventoryService(repo('inventory.json', 'inventory', 'productId'));
  const cash = new CashService(
    repo('cash.json', 'coins', 'valueCents'),
    repo('cash-movements.json', 'movements', 'id')
  );
  const sales = new SalesService(repo('sales.json', 'sales', 'id'));
  const payments = new PaymentService(repo('payments.json', 'payments', 'id'), {
    CARD: new SimulatedCardProvider({ allowForcedResult: true }),
  });
  const machine = new MachineService(repo('machine.json', 'machine', 'id'), {
    machineId: 'VM001',
    hardwareMode: 'SIMULATION',
  });
  const purchases = new PurchaseService({
    purchaseRepository: purchaseRepo,
    productService: new ProductService(repo('products.json', 'products', 'id')),
    inventoryService: inventory,
    cashService: cash,
    salesService: sales,
    dispenser,
    paymentService: payments,
    machineService: machine,
  });
  return { purchases, purchaseRepo, inventory, cash, sales, dispenser, payments, machine };
}

async function startCash(purchases, productId = 'PROD001') {
  const p = await purchases.create({ productId });
  return purchases.startPayment(p.id, { method: 'CASH' });
}

async function payByCard(purchases, productId = 'PROD001') {
  const p = await purchases.create({ productId });
  return purchases.startPayment(p.id, { method: 'CARD' });
}

const coin = (valueCents, quantity = 1) => [{ valueCents, quantity }];
const sumCoins = (coins) => coins.reduce((s, c) => s + c.valueCents * c.quantity, 0);

test('crea una compra PENDING con el precio del momento', async () => {
  const { purchases } = await setup();
  const p = await purchases.create({ productId: 'PROD001' });
  assert.equal(p.id, 'PUR001');
  assert.equal(p.status, 'PENDING');
  assert.equal(p.unitPriceCents, 120);
  assert.equal(p.totalCents, 120);
});

test('rechaza productos inactivos y productos sin stock', async () => {
  const { purchases } = await setup({ stock: 0 });
  await assert.rejects(purchases.create({ productId: 'PROD002' }), { code: 'PRODUCT_NOT_FOUND' });
  await assert.rejects(purchases.create({ productId: 'PROD001' }), { code: 'OUT_OF_STOCK' });
});

test('efectivo: paga con 2 €, dispensa y devuelve 80 céntimos', async () => {
  const { purchases, cash, inventory, sales, dispenser } = await setup();
  const before = (await cash.getBox()).totalCents;
  const p = await startCash(purchases);

  const paid = await purchases.insertCoins(p.id, coin(200));
  assert.equal(paid.status, 'PAID');
  assert.equal(paid.changeCents, 80);

  const done = await purchases.dispense(p.id);
  assert.equal(done.status, 'COMPLETED');
  assert.equal(sumCoins(done.changeCoins), 80);
  assert.equal((await cash.getBox()).totalCents, before + 120);
  assert.equal((await inventory.getByProductId('PROD001')).quantity, 4);
  assert.equal((await sales.list()).length, 1);
  assert.deepEqual(dispenser.calls, [1]);
});

test('acumula monedas hasta cubrir el importe exacto', async () => {
  const { purchases } = await setup();
  const p = await startCash(purchases);

  const partial = await purchases.insertCoins(p.id, coin(100));
  assert.equal(partial.status, 'PAYMENT_IN_PROGRESS');
  assert.equal(partial.insertedCents, 100);

  const paid = await purchases.insertCoins(p.id, coin(20));
  assert.equal(paid.status, 'PAID');
  assert.equal(paid.changeCents, 0);
});

test('sin vueltas posibles: devuelve el dinero y lanza CHANGE_UNAVAILABLE', async () => {
  const onlyTwos = [10, 20, 50, 100].map((v) => ({ valueCents: v, quantity: 0 }))
    .concat([{ valueCents: 200, quantity: 5 }]);
  const { purchases, cash } = await setup({ coins: onlyTwos });
  const before = (await cash.getBox()).totalCents;
  const p = await startCash(purchases);

  await assert.rejects(purchases.insertCoins(p.id, coin(200)), { code: 'CHANGE_UNAVAILABLE' });

  const after = await purchases.getById(p.id);
  assert.equal(after.status, 'REFUNDED');
  assert.equal(after.refundedCents, 200);
  assert.equal((await cash.getBox()).totalCents, before);
});

test('cancelar: sin dinero queda CANCELLED; con dinero se devuelve y queda REFUNDED', async () => {
  const { purchases, cash, sales } = await setup();
  const before = (await cash.getBox()).totalCents;

  const a = await purchases.create({ productId: 'PROD001' });
  assert.equal((await purchases.cancel(a.id)).status, 'CANCELLED');

  const b = await startCash(purchases);
  await purchases.insertCoins(b.id, coin(100));
  const refunded = await purchases.cancel(b.id);
  assert.equal(refunded.status, 'REFUNDED');
  assert.equal(refunded.refundedCents, 100);
  assert.equal((await cash.getBox()).totalCents, before);
  assert.equal((await sales.list()).length, 0);
});

test('dos dispensaciones simultáneas: solo una se ejecuta', async () => {
  const { purchases, inventory, dispenser } = await setup();
  const p = await startCash(purchases);
  await purchases.insertCoins(p.id, coin(200));

  const results = await Promise.allSettled([purchases.dispense(p.id), purchases.dispense(p.id)]);

  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'INVALID_STATE');
  assert.deepEqual(dispenser.calls, [1]);
  assert.equal((await inventory.getByProductId('PROD001')).quantity, 4);
});

test('dispensar una compra ya completada lanza PURCHASE_ALREADY_COMPLETED', async () => {
  const { purchases } = await setup();
  const p = await payByCard(purchases);
  await purchases.dispense(p.id);
  await assert.rejects(purchases.dispense(p.id), { code: 'PURCHASE_ALREADY_COMPLETED' });
});

test('el dispensador falla: devuelve el dinero, repone stock y no registra venta', async () => {
  const { purchases, cash, inventory, sales } = await setup({ dispenser: fakeDispenser('fail') });
  const before = (await cash.getBox()).totalCents;
  const p = await startCash(purchases);
  await purchases.insertCoins(p.id, coin(200));

  await assert.rejects(purchases.dispense(p.id), { code: 'DISPENSER_ERROR' });

  assert.equal((await purchases.getById(p.id)).status, 'REFUNDED');
  assert.equal((await inventory.getByProductId('PROD001')).quantity, 5);
  assert.equal((await sales.list()).length, 0);
  assert.equal((await cash.getBox()).totalCents, before);
});

test('el dispensador lanza excepción: MANUAL_REVIEW sin reponer stock ni devolver', async () => {
  const { purchases, inventory, sales } = await setup({ dispenser: fakeDispenser('throw') });
  const p = await payByCard(purchases);

  await assert.rejects(purchases.dispense(p.id), { code: 'DISPENSER_ERROR' });

  assert.equal((await purchases.getById(p.id)).status, 'MANUAL_REVIEW');
  assert.equal((await inventory.getByProductId('PROD001')).quantity, 4);
  assert.equal((await sales.list()).length, 0);
});

test('tarjeta aprobada: queda PAID y se puede dispensar', async () => {
  const { purchases } = await setup();
  const paid = await payByCard(purchases);
  assert.equal(paid.status, 'PAID');
  assert.equal(paid.paymentMethod, 'CARD');

  const done = await purchases.dispense(paid.id);
  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual(done.changeCoins, []);
});

test('tarjeta rechazada: queda FAILED y lanza PAYMENT_REJECTED', async () => {
  const { purchases } = await setup();
  const p = await purchases.create({ productId: 'PROD001' });

  await assert.rejects(
    purchases.startPayment(p.id, { method: 'CARD', simulateResult: 'REJECTED' }),
    { code: 'PAYMENT_REJECTED' }
  );
  assert.equal((await purchases.getById(p.id)).status, 'FAILED');
});

test('última unidad: dos compras pagadas, solo una se dispensa y la otra se reembolsa', async () => {
  const { purchases, inventory, sales, dispenser } = await setup({ stock: 1 });
  const a = await payByCard(purchases);
  const b = await payByCard(purchases);

  const results = await Promise.allSettled([purchases.dispense(a.id), purchases.dispense(b.id)]);

  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const loserIndex = results.findIndex((r) => r.status === 'rejected');
  assert.equal(results[loserIndex].reason.code, 'OUT_OF_STOCK');
  const loser = await purchases.getById([a.id, b.id][loserIndex]);
  assert.equal(loser.status, 'REFUNDED');
  assert.equal((await inventory.getByProductId('PROD001')).quantity, 0);
  assert.equal((await sales.list()).length, 1);
  assert.equal(dispenser.calls.length, 1);
});

test('recoverPending: DISPENSING pasa a MANUAL_REVIEW y PENDING se cancela', async () => {
  const { purchases, purchaseRepo } = await setup();
  const a = await purchases.create({ productId: 'PROD001' });
  const b = await startCash(purchases);
  await purchases.insertCoins(b.id, coin(200));
  await purchaseRepo.update(b.id, { status: 'DISPENSING' }); // simula una caída a mitad

  const report = await purchases.recoverPending();

  assert.deepEqual(report, { cancelled: 1, refunded: 0, manualReview: 1 });
  assert.equal((await purchases.getById(a.id)).status, 'CANCELLED');
  assert.equal((await purchases.getById(b.id)).status, 'MANUAL_REVIEW');
});





