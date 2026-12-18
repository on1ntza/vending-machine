const router = require('express').Router();
const c = require('../controllers/payment.controller');

router.get('/', c.list);

module.exports = router;
