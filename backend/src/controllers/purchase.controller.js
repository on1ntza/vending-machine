const { purchaseService } = require('../container');
const { ok } = require('../utils/response');

exports.create = async (req, res) => ok(res, await purchaseService.create(req.body), 201);

exports.list = async (req, res) =>
  ok(res, await purchaseService.list({ status: req.query.status }));

exports.getById = async (req, res) => ok(res, await purchaseService.getById(req.params.id));

exports.payment = async (req, res) =>
  ok(res, await purchaseService.startPayment(req.params.id, req.body));

exports.cancel = async (req, res) => ok(res, await purchaseService.cancel(req.params.id));

exports.dispense = async (req, res) => ok(res, await purchaseService.dispense(req.params.id));
