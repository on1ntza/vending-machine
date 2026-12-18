const Dispenser = require('../devices/dispenser');

class SimulatedDispenser extends Dispenser {
  constructor({ delayMs = 300 } = {}) {
    super();
    this.delayMs = delayMs;
    this.busy = false;
  }

  async dispense(position) {
    this.busy = true;
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    this.busy = false;
    return { success: true, position, message: 'Producto dispensado' };
  }

  async getStatus() {
    return { mode: 'SIMULATION', busy: this.busy };
  }

  async stop() {
    this.busy = false;
  }
}

module.exports = SimulatedDispenser;
