const errors = require('../domain/errors/errors');
const { calculateChange } = require('../domain/cash/change-calculator');

class CashService {
  constructor(coinRepository, movementRepository) {
    this.coinRepo = coinRepository;
    this.movementRepo = movementRepository;
  }

  static total(coins) {
    return coins.reduce((sum, c) => sum + c.valueCents * c.quantity, 0);
  }

  async getBox() {
    const coins = await this.coinRepo.findAll();
    return { totalCents: CashService.total(coins), coins };
  }

  // No modifica nada: solo responde si se podrían dar las vueltas.
  async canGiveChange(amountCents, incomingCoins = []) {
    this._checkAmount(amountCents);
    const box = await this.coinRepo.findAll();
    const incoming = this._validateCoins(incomingCoins, box, true);
    const merged = box.map((c) => {
      const extra = incoming.find((i) => i.valueCents === c.valueCents);
      return { ...c, quantity: c.quantity + (extra ? extra.quantity : 0) };
    });
    return calculateChange(amountCents, merged) !== null;
  }

  async insertCoins(purchaseId, coinsInput) {
    this._checkPurchaseId(purchaseId);
    const coins = await this.coinRepo.transaction((items) => {
      const valid = this._validateCoins(coinsInput, items);
      for (const c of valid) {
        items.find((i) => i.valueCents === c.valueCents).quantity += c.quantity;
      }
      return valid;
    });
    const movement = await this._log('INSERT', purchaseId, coins);
    return { amountCents: movement.amountCents, coins };
  }

  async dispenseChange(purchaseId, amountCents) {
    this._checkPurchaseId(purchaseId);
    this._checkAmount(amountCents);
    if (amountCents === 0) return { amountCents: 0, coins: [] };

    const coins = await this.coinRepo.transaction((items) => {
      const change = calculateChange(amountCents, items);
      if (!change) throw errors.changeUnavailable(amountCents);
      for (const c of change) {
        items.find((i) => i.valueCents === c.valueCents).quantity -= c.quantity;
      }
      return change;
    });
    await this._log('CHANGE', purchaseId, coins);
    return { amountCents, coins };
  }

  // Devuelve al cliente las monedas que introdujo (cancelación).
  async refundCoins(purchaseId, coinsInput, type = 'REFUND') {
    this._checkPurchaseId(purchaseId);
    const coins = await this.coinRepo.transaction((items) => {
      const valid = this._validateCoins(coinsInput, items);
      for (const c of valid) {
        const slot = items.find((i) => i.valueCents === c.valueCents);
        if (slot.quantity < c.quantity) {
          throw errors.validation(
            `No hay suficientes monedas de ${c.valueCents} céntimos en caja`
          );
        }
        slot.quantity -= c.quantity;
      }
      return valid;
    });
    const movement = await this._log(type, purchaseId, coins);
    return { amountCents: movement.amountCents, coins };
  }

  async listMovements({ purchaseId } = {}) {
    const movements = await this.movementRepo.findAll();
    return purchaseId ? movements.filter((m) => m.purchaseId === purchaseId) : movements;
  }

  _log(type, purchaseId, coins) {
    const amountCents = CashService.total(coins);
    return this.movementRepo.transaction((items) => {
      const last = items.reduce(
        (max, m) => Math.max(max, parseInt(m.id.replace('MOV', ''), 10) || 0),
        0
      );
      const movement = {
        id: `MOV${String(last + 1).padStart(5, '0')}`,
        type,
        purchaseId: purchaseId ?? null,
        amountCents,
        coins,
        createdAt: new Date().toISOString(),
      };
      items.push(movement);
      return movement;
    });
  }

  _validateCoins(input, boxCoins, allowEmpty = false) {
    if (!Array.isArray(input) || (!allowEmpty && input.length === 0)) {
      throw errors.validation('coins debe ser una lista de { valueCents, quantity }');
    }
    const merged = new Map();
    for (const c of input) {
      const known =
        c && Number.isInteger(c.valueCents) &&
        boxCoins.some((b) => b.valueCents === c.valueCents);
      if (!known) throw errors.invalidCoin(c && c.valueCents);
      if (!Number.isInteger(c.quantity) || c.quantity <= 0) {
        throw errors.validation('quantity debe ser un entero positivo');
      }
      merged.set(c.valueCents, (merged.get(c.valueCents) || 0) + c.quantity);
    }
    return [...merged].map(([valueCents, quantity]) => ({ valueCents, quantity }));
  }

  _checkAmount(amountCents) {
    if (!Number.isInteger(amountCents) || amountCents < 0) {
      throw errors.validation('El importe debe ser un entero >= 0 (céntimos)');
    }
  }

  _checkPurchaseId(purchaseId) {
    if (purchaseId != null && typeof purchaseId !== 'string') {
      throw errors.validation('purchaseId debe ser texto o null');
    }
  }
}

module.exports = CashService;

