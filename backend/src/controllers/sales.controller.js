const { salesService } = require('../container');
const { ok } = require('../utils/response');

exports.list = async (req, res) => ok(res, await salesService.list());
