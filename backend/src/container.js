const path = require('path');
const { hardwareMode } = require('./config/app-config');
const JsonFileRepository = require('./repositories/json/json-file.repository');
const ProductService = require('./services/product.service');
const InventoryService = require('./services/inventory.service');
const CashService = require('./services/cash.service');
const SalesService = require('./services/sales.service');
const PaymentService = require('./services/payment.service');
const MachineService = require('./services/machine.service');
const PurchaseService = require('./services/purchase.service');
const SimulatedDispenser = require('./hardware/simulators/simulated-dispenser');
const SimulatedCardProvider = require('./services/payment-providers/simulated-card.provider');

const dataDir = path.join(__dirname, '..', 'data');
const repo = (file, rootKey, idField) =>
  new JsonFileRepository(path.join(dataDir, file), rootKey, idField);

const productService = new ProductService(repo('products.json', 'products', 'id'));
const inventoryService = new InventoryService(
  repo('inventory.json', 'inventory', 'productId')
);
const cashService = new CashService(
  repo('cash.json', 'coins', 'valueCents'),
  repo('cash-movements.json', 'movements', 'id')
);
const salesService = new SalesService(repo('sales.json', 'sales', 'id'));
const machineService = new MachineService(repo('machine.json', 'machine', 'id'), {
  machineId: 'VM001',
  hardwareMode,
});

// Entrega 7: aquí se elegirá RaspberryDispenser según hardwareMode.
const dispenser = new SimulatedDispenser();
const paymentService = new PaymentService(repo('payments.json', 'payments', 'id'), {
  CARD: new SimulatedCardProvider({ allowForcedResult: hardwareMode !== 'REAL' }),
});

const purchaseService = new PurchaseService({
  purchaseRepository: repo('purchases.json', 'purchases', 'id'),
  productService,
  inventoryService,
  cashService,
  salesService,
  paymentService,
  machineService,
  dispenser,
});

module.exports = {
  productService,
  inventoryService,
  cashService,
  salesService,
  paymentService,
  machineService,
  purchaseService,
};
