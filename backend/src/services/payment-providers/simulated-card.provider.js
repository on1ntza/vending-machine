// Autorización de tarjeta simulada. No recibe ni guarda ningún dato de tarjeta.
// En el futuro se sustituirá por NfcCardProvider con la misma interfaz.
class SimulatedCardProvider {
  constructor({ allowForcedResult = false } = {}) {
    this.allowForcedResult = allowForcedResult;
  }

  async authorize(amountCents, { simulateResult } = {}) {
    if (this.allowForcedResult && simulateResult === 'REJECTED') {
      return { approved: false, reason: 'CARD_DECLINED' };
    }
    return { approved: true, reference: `SIM-${Date.now()}` };
  }
}

module.exports = SimulatedCardProvider;
