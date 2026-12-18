require('dotenv').config();

module.exports = {
  port: process.env.PORT || 3000,
  env: process.env.NODE_ENV || 'development',
  hardwareMode: (process.env.HARDWARE_MODE || 'SIMULATION').toUpperCase(),
};
