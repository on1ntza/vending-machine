const express = require('express');
const router = express.Router();

router.get('/health', (req, res) => {
  res.json({ success: true, data: { status: 'ok' } });
});

router.use('/products', require('./product.routes'));
router.use('/inventory', require('./inventory.routes'));
router.use('/cash', require('./cash.routes'));
router.use('/purchases', require('./purchase.routes'));
router.use('/payments', require('./payment.routes'));
router.use('/machine', require('./machine.routes'));
router.use('/sales', require('./sales.routes'));

const listEndpoints = require('express-list-endpoints');

// Después de registrar todas tus rutas:
router.get('/api/v1/routes', (req, res) => {
    res.json({
        total: listEndpoints(router).length,
        routes: listEndpoints(router)
    });
});

module.exports = router;
