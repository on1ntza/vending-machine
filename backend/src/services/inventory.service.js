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
}

module.exports = InventoryService;
