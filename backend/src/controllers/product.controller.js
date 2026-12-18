const { productService } = require('../container');
const { ok } = require('../utils/response');

exports.list = async (req, res) =>
  ok(res, await productService.list({ includeInactive: req.query.includeInactive === 'true' }));

exports.getById = async (req, res) =>
  ok(res, await productService.getById(req.params.id));

exports.create = async (req, res) =>
  ok(res, await productService.create(req.body), 201);

exports.update = async (req, res) =>
  ok(res, await productService.update(req.params.id, req.body));

exports.deactivate = async (req, res) =>
  ok(res, await productService.deactivate(req.params.id));
