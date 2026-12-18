const router = require('express').Router();
const c = require('../controllers/product.controller');

router.get('/', c.list);
router.get('/:id', c.getById);
router.post('/', c.create);
router.put('/:id', c.update);
router.delete('/:id', c.deactivate);

module.exports = router;
