const AppError = require('./app-error');

module.exports = {
  validation: (message) => new AppError('VALIDATION_ERROR', message, 400),
  productNotFound: (id) =>
    new AppError('PRODUCT_NOT_FOUND', `Producto ${id} no encontrado`, 404),
  inventoryNotFound: (productId) =>
    new AppError('INVENTORY_NOT_FOUND', `Sin inventario para ${productId}`, 404),
  invalidCoin: (value) =>
    new AppError('INVALID_COIN', `Moneda no admitida: ${value} céntimos`, 400),
  changeUnavailable: (amountCents) =>
    new AppError(
      'CHANGE_UNAVAILABLE',
      `No se pueden devolver ${amountCents} céntimos con las monedas disponibles`,
      409
    ),
  simulationDisabled: () =>
    new AppError('SIMULATION_DISABLED', 'La simulación no está habilitada en este modo', 403),
};
