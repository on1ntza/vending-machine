const router = require('express').Router();
const c = require('../controllers/purchase.controller');

router.get('/', c.list);
router.post('/', c.create);
router.get('/:id', c.getById);
router.post('/:id/payment', c.payment);
router.post('/:id/cancel', c.cancel);
router.post('/:id/dispense', c.dispense);

module.exports = router;
