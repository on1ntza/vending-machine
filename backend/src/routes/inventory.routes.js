const router = require('express').Router();
const c = require('../controllers/inventory.controller');

router.get('/', c.list);
router.get('/alerts', c.alerts); // antes de '/:productId'
router.get('/:productId', c.getByProductId);
router.put('/:productId', c.update);

module.exports = router;
