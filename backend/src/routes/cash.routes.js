const router = require('express').Router();
const c = require('../controllers/cash.controller');
const requireSimulation = require('../middleware/require-simulation');

router.get('/', c.getBox);
router.get('/movements', c.movements);
router.post('/simulate-input', requireSimulation, c.simulateInput);
router.post('/simulate-refund', requireSimulation, c.simulateRefund);

module.exports = router;
