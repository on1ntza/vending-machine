const { paymentService } = require('../container');
const { ok } = require('../utils/response');

exports.list = async (req, res) =>
  ok(
    res,
    await paymentService.list({ purchaseId: req.query.purchaseId, status: req.query.status })
  );
