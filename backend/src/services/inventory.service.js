const errors = require('../domain/errors/errors');

class InventoryService {
  constructor(inventoryRepository) {
    this.repo = inventoryRepository;
  }

  list() {
    return this.repo.findAll();
  }

  async getByProductId(productId) {
    const item = await this.repo.findById(productId);
    if (!item) throw errors.inventoryNotFound(productId);
    return item;
  }

  async alerts() {
    const items = await this.repo.findAll();
    return items.filter((i) => i.quantity <= i.minQuantity);
  }

  async update(productId, input = {}) {
    const patch = {};
    for (const field of ['quantity', 'minQuantity']) {
      if (input[field] !== undefined) {
        if (!Number.isInteger(input[field]) || input[field] < 0) {
          throw errors.validation(`${field} debe ser un entero >= 0`);
        }
        patch[field] = input[field];
      }
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== 'boolean') {
        throw errors.validation('enabled debe ser true o false');
      }
      patch.enabled = input.enabled;
    }
    const updated = await this.repo.update(productId, patch);
    if (!updated) throw errors.inventoryNotFound(productId);
    return updated;
  }

  // Suma (delta > 0) o resta (delta < 0) existencias de forma atómica.
  // Falla con OUT_OF_STOCK si el resultado sería negativo.
  async adjust(productId, delta) {
    if (!Number.isInteger(delta)) {
      throw errors.validation('delta debe ser un entero');
    }
    return this.repo.transaction((items) => {
      const item = items.find((i) => i.productId === productId);
      if (!item) throw errors.inventoryNotFound(productId);
      if (item.quantity + delta < 0) throw errors.outOfStock(productId);
      item.quantity += delta;
      return { ...item };
    });
  }
}

module.exports = InventoryService;
