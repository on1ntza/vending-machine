const errors = require('../domain/errors/errors');
const { PurchaseStatus: S, canTransition } = require('../domain/enums/purchase-status');

const mergeCoins = (current, added) => {
  const map = new Map(current.map((c) => [c.valueCents, c.quantity]));
  for (const c of added) {
    map.set(c.valueCents, (map.get(c.valueCents) || 0) + c.quantity);
  }
  return [...map].map(([valueCents, quantity]) => ({ valueCents, quantity }));
};

class PurchaseService {
  constructor({
    purchaseRepository,
    productService,
    inventoryService,
    cashService,
    salesService,
    paymentService,
    machineService,
    dispenser,
  }) {
    this.repo = purchaseRepository;
    this.products = productService;
    this.inventory = inventoryService;
    this.cash = cashService;
    this.sales = salesService;
    this.payments = paymentService;
    this.machine = machineService;
    this.dispenser = dispenser;
  }

  // ---------- Consultas ----------

  async getById(id) {
    const purchase = await this.repo.findById(id);
    if (!purchase) throw errors.purchaseNotFound(id);
    return purchase;
  }

  async list({ status } = {}) {
    const purchases = await this.repo.findAll();
    return status ? purchases.filter((p) => p.status === status) : purchases;
  }

  // ---------- Crear ----------

  async create(input = {}) {
    const quantity = input.quantity ?? 1;
    if (quantity !== 1) {
      throw errors.validation('Por ahora solo se puede comprar 1 unidad por compra');
    }
    const source = input.source ?? 'WEB';
    if (!['WEB', 'PHYSICAL'].includes(source)) {
      throw errors.validation('source debe ser WEB o PHYSICAL');
    }
    if (typeof input.productId !== 'string') {
      throw errors.validation('productId es obligatorio');
    }

    await this.machine.assertOperational();

    const product = await this.products.getById(input.productId);
    if (!product.active) throw errors.productNotFound(product.id);

    const item = await this.inventory.getByProductId(product.id);
    if (!item.enabled || item.quantity < quantity) throw errors.outOfStock(product.id);

    await this.machine.assertAmountAllowed(product.priceCents * quantity);

    return this.repo.transaction((items) => {
      const last = items.reduce(
        (max, p) => Math.max(max, parseInt(p.id.replace('PUR', ''), 10) || 0),
        0
      );
      const now = new Date().toISOString();
      const purchase = {
        id: `PUR${String(last + 1).padStart(3, '0')}`,
        productId: product.id,
        productName: product.name,
        quantity,
        unitPriceCents: product.priceCents, // se congela el precio de este momento
        totalCents: product.priceCents * quantity,
        source,
        status: S.PENDING,
        paymentMethod: null,
        insertedCents: 0,
        insertedCoins: [],
        changeCents: 0,
        changeCoins: [],
        refundedCents: 0,
        saleId: null,
        reason: null,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        history: [{ from: null, to: S.PENDING, at: now }],
      };
      items.push(purchase);
      return purchase;
    });
  }

  // ---------- Pago ----------

  async startPayment(id, input = {}) {
    const method = input.method;
    if (!['CASH', 'CARD'].includes(method)) {
      throw errors.validation('method debe ser CASH o CARD');
    }
    await this.machine.assertOperational();
    await this.machine.assertPaymentMethodEnabled(method);

    const { purchase } = await this._mutate(id, (p) =>
      this._apply(p, S.PAYMENT_IN_PROGRESS, { paymentMethod: method })
    );
    await this._ledger(() => this.payments.open(purchase));
    if (method === 'CASH') return purchase;

    // Tarjeta simulada: autorización inmediata
    let auth;
    try {
      auth = await this.payments.authorize(method, purchase.totalCents, {
        simulateResult: input.simulateResult,
      });
    } catch (err) {
      await this._transition(id, S.FAILED, { reason: 'CARD_PROVIDER_ERROR' });
      await this._ledger(() => this.payments.reject(id, 'CARD_PROVIDER_ERROR'));
      throw err;
    }
    if (!auth.approved) {
      const reason = auth.reason || 'PAYMENT_REJECTED';
      await this._transition(id, S.FAILED, { reason });
      await this._ledger(() => this.payments.reject(id, reason));
      throw errors.paymentRejected();
    }

    const paid = await this._transition(id, S.PAID, { cardReference: auth.reference });
    await this._ledger(() =>
      this.payments.confirm(id, {
        amountReceivedCents: paid.totalCents,
        reference: auth.reference,
      })
    );
    return paid;
  }

  async insertCoins(id, coinsInput) {
    this._assertAcceptingCash(await this.getById(id));

    // 1) Las monedas entran en la caja
    const inserted = await this.cash.insertCoins(id, coinsInput);

    // 2) Se anotan en la compra; si en ese instante ya no admite efectivo
    //    (cancelada, pagada...), se devuelven las monedas.
    let updated;
    try {
      const mutation = await this._mutate(id, (p) => {
        this._assertAcceptingCash(p);
        p.insertedCoins = mergeCoins(p.insertedCoins, inserted.coins);
        p.insertedCents += inserted.amountCents;
      });
      updated = mutation.purchase;
    } catch (err) {
      await this.cash.refundCoins(id, inserted.coins, 'REJECTED_COIN_RETURN');
      throw err;
    }
    await this._ledger(() => this.payments.recordReceived(id, updated.insertedCents));

    // 3) ¿Ya está pagada? ¿Se pueden dar las vueltas?
    return this._settleCashPayment(id);
  }

  // ---------- Dispensación ----------

  async dispense(id) {
    // Atómico: solo una llamada consigue pasar de PAID a DISPENSING.
    // El estado se valida primero; si la máquina no está operativa la transacción
    // se aborta sin escribir nada y la compra sigue en PAID.
    const { purchase } = await this._mutate(id, async (p) => {
      this._apply(p, S.DISPENSING);
      await this.machine.assertOperational();
    });
    const { productId, quantity } = purchase;

    // Reserva de stock
    let item;
    try {
      item = await this.inventory.getByProductId(productId);
      if (!item.enabled) throw errors.outOfStock(productId);
      await this.inventory.adjust(productId, -quantity);
    } catch (err) {
      return this._abortDispensing(id, err);
    }

    // Hardware
    let result;
    try {
      result = await this.dispenser.dispense(item.position);
    } catch (err) {
      // Ambiguo: el producto pudo haberse entregado. No se devuelve ni se repone nada.
      await this._transition(id, S.MANUAL_REVIEW, {
        reason: `DISPENSER_EXCEPTION: ${err.message}`,
      });
      throw errors.dispenserError(
        'Estado del dispensador incierto: la compra pasa a revisión manual'
      );
    }

    if (!result || !result.success) {
      await this.inventory.adjust(productId, quantity); // se repone la reserva
      return this._abortDispensing(
        id,
        errors.dispenserError((result && result.message) || 'El dispensador no ha entregado el producto')
      );
    }

    // Producto entregado: venta, vueltas y cierre
    try {
      const sale = await this.sales.record(purchase);
      const change =
        purchase.changeCents > 0
          ? await this.cash.dispenseChange(id, purchase.changeCents)
          : { coins: [] };
      return await this._transition(id, S.COMPLETED, {
        saleId: sale.id,
        changeCoins: change.coins,
        completedAt: new Date().toISOString(),
      });
    } catch (err) {
      await this._transition(id, S.MANUAL_REVIEW, {
        reason: `POST_DELIVERY: ${err.code || err.message}`,
      }).catch(() => {});
      throw err;
    }
  }

  // ---------- Cancelar ----------

  async cancel(id, reason = 'CANCELLED_BY_USER') {
    // Solo las cancelaciones pedidas por el usuario dependen de la configuración
    if (reason === 'CANCELLED_BY_USER') await this.machine.assertCancellationAllowed();

    const { result: needsRefund, purchase } = await this._mutate(id, (p) => {
      if (![S.PENDING, S.PAYMENT_IN_PROGRESS, S.PAID].includes(p.status)) {
        throw p.status === S.COMPLETED
          ? errors.purchaseAlreadyCompleted(id)
          : errors.invalidState(`No se puede cancelar una compra en estado ${p.status}`);
      }
      const refund = p.status === S.PAID || p.insertedCents > 0;
      this._apply(p, refund ? S.REFUND_PENDING : S.CANCELLED, { reason });
      return refund;
    });

    if (needsRefund) return this._finishRefund(id);
    await this._ledger(() => this.payments.cancel(id, reason));
    return purchase;
  }

  // ---------- Recuperación al arrancar ----------

  async recoverPending() {
    const report = { cancelled: 0, refunded: 0, manualReview: 0 };
    const purchases = await this.repo.findAll();

    for (const p of purchases) {
      try {
        if (p.status === S.DISPENSING || p.status === S.DISPENSATION_FAILED) {
          // Nunca se vuelve a dispensar: podría duplicarse la entrega
          await this._transition(p.id, S.MANUAL_REVIEW, {
            reason: 'RESTART_DURING_DISPENSING',
          });
          report.manualReview++;
        } else if (p.status === S.REFUND_PENDING) {
          await this._finishRefund(p.id);
          report.refunded++;
        } else if (p.status === S.PENDING || p.status === S.PAYMENT_IN_PROGRESS) {
          const result = await this.cancel(p.id, 'RESTART');
          if (result.status === S.CANCELLED) report.cancelled++;
          else report.refunded++;
        }
      } catch (err) {
        console.error(`No se pudo recuperar la compra ${p.id}:`, err.message);
      }
    }
    return report;
  }

  // ---------- Internos ----------

  _assertAcceptingCash(p) {
    if (p.status !== S.PAYMENT_IN_PROGRESS || p.paymentMethod !== 'CASH') {
      throw errors.invalidState(
        `La compra no está esperando efectivo (estado ${p.status})`
      );
    }
  }

  // Ejecuta fn sobre la compra dentro de una transacción. Si fn lanza, no se escribe nada.
  _mutate(id, fn) {
    return this.repo.transaction(async (items) => {
      const purchase = items.find((p) => p.id === id);
      if (!purchase) throw errors.purchaseNotFound(id);
      const result = await fn(purchase);
      purchase.updatedAt = new Date().toISOString();
      return { purchase: structuredClone(purchase), result };
    });
  }

  // Única vía para cambiar el estado: valida contra la máquina de estados.
  _apply(purchase, to, patch = {}) {
    if (!canTransition(purchase.status, to)) {
      throw purchase.status === S.COMPLETED
        ? errors.purchaseAlreadyCompleted(purchase.id)
        : errors.invalidState(`No se puede pasar de ${purchase.status} a ${to}`);
    }
    purchase.history.push({ from: purchase.status, to, at: new Date().toISOString() });
    purchase.status = to;
    Object.assign(purchase, patch);
  }

  async _transition(id, to, patch = {}) {
    const { purchase } = await this._mutate(id, (p) => this._apply(p, to, patch));
    return purchase;
  }

  // El libro de pagos es secundario: un fallo al escribirlo no debe romper la compra.
  // Nunca se llama desde dentro de _mutate.
  async _ledger(fn) {
    try {
      await fn();
    } catch (err) {
      console.error('No se pudo registrar el pago:', err.message);
    }
  }

  // Decide en una sola transacción: ¿falta dinero?, ¿hay vueltas?, ¿pagada?
  async _settleCashPayment(id) {
    const { purchase, result } = await this._mutate(id, async (p) => {
      if (p.status !== S.PAYMENT_IN_PROGRESS || p.insertedCents < p.totalCents) {
        return 'WAITING';
      }
      const change = p.insertedCents - p.totalCents;
      if (change > 0) {
        const allowed = await this.machine.allowsChange();
        if (!allowed || !(await this.cash.canGiveChange(change))) {
          this._apply(p, S.REFUND_PENDING, {
            reason: allowed ? 'CHANGE_UNAVAILABLE' : 'CHANGE_NOT_ALLOWED',
          });
          return 'NO_CHANGE';
        }
      }
      this._apply(p, S.PAID, { changeCents: change });
      return 'PAID';
    });

    if (result === 'NO_CHANGE') {
      await this._finishRefund(id);
      const surplus = purchase.insertedCents - purchase.totalCents;
      throw purchase.reason === 'CHANGE_NOT_ALLOWED'
        ? errors.changeNotAllowed(surplus)
        : errors.changeUnavailable(surplus);
    }
    if (result === 'PAID') {
      await this._ledger(() =>
        this.payments.confirm(id, {
          amountReceivedCents: purchase.insertedCents,
          changeCents: purchase.changeCents,
        })
      );
    }
    return purchase;
  }

  // Devuelve el dinero de una compra en REFUND_PENDING y la marca REFUNDED.
  // Idempotente: si ya existe el movimiento REFUND, no devuelve dos veces.
  async _finishRefund(id) {
    const p = await this.getById(id);
    if (p.status !== S.REFUND_PENDING) {
      throw errors.invalidState(
        `La compra no tiene una devolución pendiente (estado ${p.status})`
      );
    }
    const isCash = p.paymentMethod === 'CASH';
    if (isCash && p.insertedCoins.length > 0) {
      const movements = await this.cash.listMovements({ purchaseId: id });
      if (!movements.some((m) => m.type === 'REFUND')) {
        await this.cash.refundCoins(id, p.insertedCoins);
      }
    }
    const refundedCents = isCash ? p.insertedCents : p.totalCents;
    const refunded = await this._transition(id, S.REFUNDED, { refundedCents });
    await this._ledger(() => this.payments.markRefunded(id, refundedCents));
    return refunded;
  }

  // La dispensación no pudo hacerse: se devuelve el dinero y se informa del error.
  async _abortDispensing(id, error) {
    await this._transition(id, S.DISPENSATION_FAILED, {
      reason: error.code || 'DISPENSER_ERROR',
    });
    await this._transition(id, S.REFUND_PENDING);
    await this._finishRefund(id);
    throw error;
  }
}

module.exports = PurchaseService;
