const router = require('express').Router();
const c = require('../controllers/machine.controller');

router.get('/status', c.status);
router.get('/config', c.getConfig);
router.put('/config', c.updateConfig);

module.exports = router;
