const { cashService, purchaseService } = require('../container');
const { ok } = require('../utils/response');
const errors = require('../domain/errors/errors');

exports.getBox = async (req, res) => ok(res, await cashService.getBox());

exports.movements = async (req, res) =>
  ok(res, await cashService.listMovements({ purchaseId: req.query.purchaseId }));

// El dinero entra siempre asociado a una compra
exports.simulateInput = async (req, res) => {
  const { purchaseId, coins } = req.body ?? {};
  if (typeof purchaseId !== 'string') throw errors.validation('purchaseId es obligatorio');
  ok(res, await purchaseService.insertCoins(purchaseId, coins), 201);
};

// Herramienta de bajo nivel: para devolver el dinero de una compra usa /purchases/:id/cancel
exports.simulateRefund = async (req, res) => {
  const { purchaseId, coins } = req.body ?? {};
  ok(res, await cashService.refundCoins(purchaseId ?? null, coins), 201);
};
