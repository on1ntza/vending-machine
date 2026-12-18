const errors = require('../domain/errors/errors');

class ProductService {
  constructor(productRepository) {
    this.repo = productRepository;
  }

  async list({ includeInactive = false } = {}) {
    const products = await this.repo.findAll();
    return includeInactive ? products : products.filter((p) => p.active);
  }

  async getById(id) {
    const product = await this.repo.findById(id);
    if (!product) throw errors.productNotFound(id);
    return product;
  }

  async create(input) {
    const data = this._validate(input, true);
    return this.repo.transaction((items) => {
      const last = items.reduce(
        (max, p) => Math.max(max, parseInt(p.id.replace('PROD', ''), 10) || 0),
        0
      );
      const product = {
        id: `PROD${String(last + 1).padStart(3, '0')}`,
        description: '',
        category: 'General',
        image: null,
        active: true,
        ...data,
      };
      items.push(product);
      return product;
    });
  }

  async update(id, input) {
    const patch = this._validate(input, false);
    const updated = await this.repo.update(id, patch);
    if (!updated) throw errors.productNotFound(id);
    return updated;
  }

  async deactivate(id) {
    const updated = await this.repo.update(id, { active: false });
    if (!updated) throw errors.productNotFound(id);
    return updated;
  }

  _validate(input = {}, requireAll) {
    const out = {};
    if (requireAll || input.name !== undefined) {
      if (typeof input.name !== 'string' || !input.name.trim()) {
        throw errors.validation('name es obligatorio');
      }
      out.name = input.name.trim();
    }
    if (requireAll || input.priceCents !== undefined) {
      if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
        throw errors.validation('priceCents debe ser un entero positivo (céntimos)');
      }
      out.priceCents = input.priceCents;
    }
    for (const field of ['description', 'category', 'image']) {
      if (input[field] !== undefined) {
        if (typeof input[field] !== 'string') {
          throw errors.validation(`${field} debe ser texto`);
        }
        out[field] = input[field];
      }
    }
    if (input.active !== undefined) {
      if (typeof input.active !== 'boolean') {
        throw errors.validation('active debe ser true o false');
      }
      out.active = input.active;
    }
    return out;
  }
}

module.exports = ProductService;
