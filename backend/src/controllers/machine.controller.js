const { machineService } = require('../container');
const { ok } = require('../utils/response');

exports.status = async (req, res) => ok(res, await machineService.getStatus());

exports.getConfig = async (req, res) => ok(res, await machineService.getConfig());

exports.updateConfig = async (req, res) =>
  ok(res, await machineService.updateConfig(req.body));
