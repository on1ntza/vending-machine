const { hardwareMode } = require('../config/app-config');
const errors = require('../domain/errors/errors');

module.exports = (req, res, next) => {
  if (hardwareMode === 'SIMULATION' || hardwareMode === 'HYBRID') return next();
  next(errors.simulationDisabled());
};
