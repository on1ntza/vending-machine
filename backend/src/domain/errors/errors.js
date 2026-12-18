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
  outOfStock: (productId) =>
    new AppError('OUT_OF_STOCK', `Producto ${productId} agotado`, 409),
  purchaseNotFound: (id) =>
    new AppError('PURCHASE_NOT_FOUND', `Compra ${id} no encontrada`, 404),
  invalidState: (message) => new AppError('INVALID_STATE', message, 409),
  purchaseAlreadyCompleted: (id) =>
    new AppError('PURCHASE_ALREADY_COMPLETED', `La compra ${id} ya está completada`, 409),
  paymentRejected: () => new AppError('PAYMENT_REJECTED', 'Pago rechazado', 402),
  dispenserError: (message) => new AppError('DISPENSER_ERROR', message, 500),
};
