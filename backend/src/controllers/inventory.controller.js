const { inventoryService } = require('../container');
const { ok } = require('../utils/response');

exports.list = async (req, res) => ok(res, await inventoryService.list());

exports.alerts = async (req, res) => ok(res, await inventoryService.alerts());

exports.getByProductId = async (req, res) =>
  ok(res, await inventoryService.getByProductId(req.params.productId));

exports.update = async (req, res) =>
  ok(res, await inventoryService.update(req.params.productId, req.body));
