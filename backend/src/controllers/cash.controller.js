const { cashService } = require('../container');
const { ok } = require('../utils/response');

exports.getBox = async (req, res) => ok(res, await cashService.getBox());

exports.movements = async (req, res) =>
  ok(res, await cashService.listMovements({ purchaseId: req.query.purchaseId }));

exports.simulateInput = async (req, res) =>
  ok(res, await cashService.insertCoins(req.body.purchaseId ?? null, req.body.coins), 201);

exports.simulateRefund = async (req, res) =>
  ok(res, await cashService.refundCoins(req.body.purchaseId ?? null, req.body.coins), 201);
