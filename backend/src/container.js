const path = require('path');
const JsonFileRepository = require('./repositories/json/json-file.repository');
const ProductService = require('./services/product.service');
const InventoryService = require('./services/inventory.service');
const CashService = require('./services/cash.service');

const dataDir = path.join(__dirname, '..', 'data');

const productRepository = new JsonFileRepository(
  path.join(dataDir, 'products.json'), 'products', 'id'
);
const inventoryRepository = new JsonFileRepository(
  path.join(dataDir, 'inventory.json'), 'inventory', 'productId'
);
const coinRepository = new JsonFileRepository(
  path.join(dataDir, 'cash.json'), 'coins', 'valueCents'
);
const cashMovementRepository = new JsonFileRepository(
  path.join(dataDir, 'cash-movements.json'), 'movements', 'id'
);

module.exports = {
  productService: new ProductService(productRepository),
  inventoryService: new InventoryService(inventoryRepository),
  cashService: new CashService(coinRepository, cashMovementRepository),
};
