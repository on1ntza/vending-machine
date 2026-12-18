// Contrato común de los dispensadores (simulado y Raspberry).
class Dispenser {
  async dispense(position) {
    throw new Error('Not implemented');
  }
  async getStatus() {
    throw new Error('Not implemented');
  }
  async stop() {
    throw new Error('Not implemented');
  }
}

module.exports = Dispenser;
