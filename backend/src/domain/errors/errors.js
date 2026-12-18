const AppError = require('./app-error');

module.exports = {
  validation: (message) => new AppError('VALIDATION_ERROR', message, 400),
  productNotFound: (id) =>
    new AppError('PRODUCT_NOT_FOUND', `Producto ${id} no encontrado`, 404),
  inventoryNotFound: (productId) =>
    new AppError('INVENTORY_NOT_FOUND', `Sin inventario para ${productId}`, 404),
};
