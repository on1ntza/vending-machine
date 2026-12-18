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
const PaymentService = require('../src/services/payment.service');
const MachineService = require('../src/services/machine.service');
const PurchaseService = require('../src/services/purchase.service');
const SimulatedCardProvider = require('../src/services/payment-providers/simulated-card.provider');

function fakeDispenser(behavior = 'ok') {
  return {
    async dispense(position) {
      if (behavior === 'fail') return { success: false, position, message: 'atasco' };
      return { success: true, position, message: 'ok' };
    },
  };
}

const COINS = [10, 20, 50, 100, 200].map((valueCents) => ({ valueCents, quantity: 5 }));

async function setup({ dispenser = fakeDispenser() } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pay-'));
  const write = (name, content) =>
    fs.writeFile(path.join(dir, name), JSON.stringify(content));

  await write('products.json', {
    products: [{ id: 'PROD001', name: 'Agua', priceCents: 120, active: true }],
  });
  await write('inventory.json', {
    inventory: [
      { productId: 'PROD001', quantity: 5, minQuantity: 1, position: 1, enabled: true },
    ],
  });
  await write('cash.json', { coins: COINS });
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
  const machine = new MachineService(repo('machine.json', 'machine', 'id'), {
    machineId: 'VM001',
    hardwareMode: 'SIMULATION',
  });
  const payments = new PaymentService(repo('payments.json', 'payments', 'id'), {
    CARD: new SimulatedCardProvider({ allowForcedResult: true }),
  });
  const purchases = new PurchaseService({
    purchaseRepository: repo('purchases.json', 'purchases', 'id'),
    productService: new ProductService(repo('products.json', 'products', 'id')),
    inventoryService: new InventoryService(repo('inventory.json', 'inventory', 'productId')),
    cashService: new CashService(
      repo('cash.json', 'coins', 'valueCents'),
      repo('cash-movements.json', 'movements', 'id')
    ),
    salesService: new SalesService(repo('sales.json', 'sales', 'id')),
    paymentService: payments,
    machineService: machine,
    dispenser,
  });
  return { purchases, payments, machine };
}

const coin = (valueCents, quantity = 1) => [{ valueCents, quantity }];
const paymentOf = async (payments, purchaseId) => (await payments.list({ purchaseId }))[0];

async function startCash(purchases) {
  const p = await purchases.create({ productId: 'PROD001' });
  return purchases.startPayment(p.id, { method: 'CASH' });
}

async function payByCard(purchases) {
  const p = await purchases.create({ productId: 'PROD001' });
  return purchases.startPayment(p.id, { method: 'CARD' });
}

test('efectivo: el pago pasa de PENDING a CONFIRMED con el importe recibido y las vueltas', async () => {
  const { purchases, payments } = await setup();
  const p = await startCash(purchases);

  let pay = await paymentOf(payments, p.id);
  assert.equal(pay.id, 'PAY001');
  assert.equal(pay.status, 'PENDING');
  assert.equal(pay.method, 'CASH');
  assert.equal(pay.amountRequiredCents, 120);
  assert.equal(pay.amountReceivedCents, 0);

  await purchases.insertCoins(p.id, coin(100));
  pay = await paymentOf(payments, p.id);
  assert.equal(pay.status, 'PENDING');
  assert.equal(pay.amountReceivedCents, 100);

  await purchases.insertCoins(p.id, coin(100));
  pay = await paymentOf(payments, p.id);
  assert.equal(pay.status, 'CONFIRMED');
  assert.equal(pay.amountReceivedCents, 200);
  assert.equal(pay.changeCents, 80);
});

test('tarjeta aprobada: pago CONFIRMED con referencia', async () => {
  const { purchases, payments } = await setup();
  const p = await payByCard(purchases);
  const pay = await paymentOf(payments, p.id);
  assert.equal(pay.status, 'CONFIRMED');
  assert.equal(pay.method, 'CARD');
  assert.equal(pay.amountReceivedCents, 120);
  assert.match(pay.reference, /^SIM-/);
});

test('tarjeta rechazada: pago REJECTED con el motivo', async () => {
  const { purchases, payments } = await setup();
  const p = await purchases.create({ productId: 'PROD001' });
  await assert.rejects(
    purchases.startPayment(p.id, { method: 'CARD', simulateResult: 'REJECTED' }),
    { code: 'PAYMENT_REJECTED' }
  );
  const pay = await paymentOf(payments, p.id);
  assert.equal(pay.status, 'REJECTED');
  assert.equal(pay.reason, 'CARD_DECLINED');
});

test('cancelar: con dinero queda REFUNDED, sin dinero CANCELLED, y sin pago no se crea registro', async () => {
  const { purchases, payments } = await setup();

  const withMoney = await startCash(purchases);
  await purchases.insertCoins(withMoney.id, coin(100));
  await purchases.cancel(withMoney.id);
  const refunded = await paymentOf(payments, withMoney.id);
  assert.equal(refunded.status, 'REFUNDED');
  assert.equal(refunded.refundedCents, 100);

  const noMoney = await startCash(purchases);
  await purchases.cancel(noMoney.id);
  assert.equal((await paymentOf(payments, noMoney.id)).status, 'CANCELLED');

  const noPayment = await purchases.create({ productId: 'PROD001' });
  await purchases.cancel(noPayment.id);
  assert.equal((await payments.list({ purchaseId: noPayment.id })).length, 0);
});

test('si el dispensador falla, el pago queda REFUNDED', async () => {
  const { purchases, payments } = await setup({ dispenser: fakeDispenser('fail') });
  const p = await payByCard(purchases);

  await assert.rejects(purchases.dispense(p.id), { code: 'DISPENSER_ERROR' });

  assert.equal((await purchases.getById(p.id)).status, 'REFUNDED');
  const pay = await paymentOf(payments, p.id);
  assert.equal(pay.status, 'REFUNDED');
  assert.equal(pay.refundedCents, 120);
});

test('mantenimiento: no se crean compras ni se dispensa, pero se puede cancelar y reembolsar', async () => {
  const { purchases, machine } = await setup();
  const paid = await payByCard(purchases);
  await machine.updateConfig({ maintenanceMode: true });

  await assert.rejects(purchases.create({ productId: 'PROD001' }), { code: 'MACHINE_UNAVAILABLE' });
  await assert.rejects(purchases.dispense(paid.id), { code: 'MACHINE_UNAVAILABLE' });
  assert.equal((await purchases.getById(paid.id)).status, 'PAID');

  assert.equal((await purchases.cancel(paid.id)).status, 'REFUNDED');

  await machine.updateConfig({ maintenanceMode: false });
  assert.equal((await purchases.create({ productId: 'PROD001' })).status, 'PENDING');
});

test('método de pago deshabilitado: se rechaza y la compra sigue PENDING', async () => {
  const { purchases, machine } = await setup();
  await machine.updateConfig({ paymentMethods: { card: false } });
  const p = await purchases.create({ productId: 'PROD001' });

  await assert.rejects(purchases.startPayment(p.id, { method: 'CARD' }), {
    code: 'PAYMENT_METHOD_DISABLED',
  });
  assert.equal((await purchases.getById(p.id)).status, 'PENDING');
  assert.equal((await purchases.startPayment(p.id, { method: 'CASH' })).status, 'PAYMENT_IN_PROGRESS');
});

test('importe máximo: una compra que lo supera se rechaza', async () => {
  const { purchases, machine } = await setup();
  await machine.updateConfig({ configuration: { maxPurchaseAmountCents: 100 } });
  await assert.rejects(purchases.create({ productId: 'PROD001' }), {
    code: 'AMOUNT_LIMIT_EXCEEDED',
  });
});

test('allowChange=false: el exceso se devuelve entero y con importe exacto se paga bien', async () => {
  const { purchases, payments, machine } = await setup();
  await machine.updateConfig({ configuration: { allowChange: false } });

  const over = await startCash(purchases);
  await assert.rejects(purchases.insertCoins(over.id, coin(200)), { code: 'CHANGE_NOT_ALLOWED' });
  assert.equal((await purchases.getById(over.id)).status, 'REFUNDED');
  const pay = await paymentOf(payments, over.id);
  assert.equal(pay.status, 'REFUNDED');
  assert.equal(pay.refundedCents, 200);

  const exact = await startCash(purchases);
  await purchases.insertCoins(exact.id, coin(100));
  const paid = await purchases.insertCoins(exact.id, coin(20));
  assert.equal(paid.status, 'PAID');
  assert.equal(paid.changeCents, 0);
});

test('allowCancellation=false: el usuario no puede cancelar y la compra no cambia', async () => {
  const { purchases, machine } = await setup();
  await machine.updateConfig({ configuration: { allowCancellation: false } });
  const p = await purchases.create({ productId: 'PROD001' });

  await assert.rejects(purchases.cancel(p.id), { code: 'CANCELLATION_NOT_ALLOWED' });
  assert.equal((await purchases.getById(p.id)).status, 'PENDING');
});

test('updateConfig valida los datos y no escribe nada si falla', async () => {
  const { machine } = await setup();

  await assert.rejects(machine.updateConfig({ id: 'OTRA' }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(machine.updateConfig({ status: 'ROTA' }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(
    machine.updateConfig({ configuration: { maxPurchaseAmountCents: 1.5 } }),
    { code: 'VALIDATION_ERROR' }
  );
  await assert.rejects(
    machine.updateConfig({ paymentMethods: { cash: false, card: false } }),
    { code: 'VALIDATION_ERROR' }
  );
  assert.deepEqual((await machine.getConfig()).paymentMethods, { cash: true, card: true });

  // Un cambio parcial se fusiona con lo que ya había
  await machine.updateConfig({ paymentMethods: { card: false } });
  assert.deepEqual((await machine.getConfig()).paymentMethods, { cash: true, card: false });
});

test('getStatus informa de si la máquina está operativa y del modo de hardware', async () => {
  const { purchases, machine } = await setup();
  let status = await machine.getStatus();
  assert.equal(status.operational, true);
  assert.equal(status.hardwareMode, 'SIMULATION');

  await machine.updateConfig({ status: 'OUT_OF_SERVICE' });
  status = await machine.getStatus();
  assert.equal(status.operational, false);
  await assert.rejects(purchases.create({ productId: 'PROD001' }), { code: 'MACHINE_UNAVAILABLE' });
});
