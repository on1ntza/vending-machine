const errors = require('../domain/errors/errors');
const { PaymentStatus: P, canTransition } = require('../domain/enums/payment-status');

class PaymentService {
  // providers: { CARD: proveedor con authorize(amountCents, options) }
  constructor(paymentRepository, providers = {}) {
    this.repo = paymentRepository;
    this.providers = providers;
  }

  // El efectivo no tiene proveedor: el dinero se valida moneda a moneda en CashService.
  async authorize(method, amountCents, options = {}) {
    const provider = this.providers[method];
    if (!provider) {
      throw errors.validation(`El método ${method} no usa autorización externa`);
    }
    return provider.authorize(amountCents, options);
  }

  async list({ purchaseId, status } = {}) {
    const payments = await this.repo.findAll();
    return payments.filter(
      (p) => (!purchaseId || p.purchaseId === purchaseId) && (!status || p.status === status)
    );
  }

  // Un pago por compra. Idempotente: si ya existe, devuelve el existente.
  open(purchase) {
    return this.repo.transaction((items) => {
      const existing = items.find((p) => p.purchaseId === purchase.id);
      if (existing) return existing;

      const last = items.reduce(
        (max, p) => Math.max(max, parseInt(p.id.replace('PAY', ''), 10) || 0),
        0
      );
      const now = new Date().toISOString();
      const payment = {
        id: `PAY${String(last + 1).padStart(3, '0')}`,
        purchaseId: purchase.id,
        method: purchase.paymentMethod,
        amountRequiredCents: purchase.totalCents,
        amountReceivedCents: 0,
        changeCents: 0,
        refundedCents: 0,
        reference: null,
        reason: null,
        status: P.PENDING,
        createdAt: now,
        updatedAt: now,
      };
      items.push(payment);
      return payment;
    });
  }

  recordReceived(purchaseId, amountReceivedCents) {
    return this._update(purchaseId, null, (payment) => {
      if (payment.status !== P.PENDING) {
        throw errors.invalidState(
          `El pago ${payment.id} ya no admite más importe (${payment.status})`
        );
      }
      payment.amountReceivedCents = amountReceivedCents;
    });
  }

  confirm(purchaseId, { amountReceivedCents, changeCents = 0, reference = null }) {
    return this._update(purchaseId, P.CONFIRMED, (payment) => {
      payment.amountReceivedCents = amountReceivedCents;
      payment.changeCents = changeCents;
      payment.reference = reference;
    });
  }

  reject(purchaseId, reason) {
    return this._update(purchaseId, P.REJECTED, (payment) => {
      payment.reason = reason;
    });
  }

  cancel(purchaseId, reason) {
    return this._update(purchaseId, P.CANCELLED, (payment) => {
      payment.reason = reason;
    });
  }

  markRefunded(purchaseId, refundedCents) {
    return this._update(purchaseId, P.REFUNDED, (payment) => {
      payment.refundedCents = refundedCents;
    });
  }

  // Si la compra no tiene pago (p. ej. cancelada antes de elegir método), no hace nada.
  _update(purchaseId, to, mutate) {
    return this.repo.transaction((items) => {
      const payment = items.find((p) => p.purchaseId === purchaseId);
      if (!payment) return null;

      if (to) {
        if (payment.status === to) return { ...payment }; // ya estaba así
        if (!canTransition(payment.status, to)) {
          throw errors.invalidState(
            `Pago ${payment.id}: no se puede pasar de ${payment.status} a ${to}`
          );
        }
        payment.status = to;
      }
      mutate(payment);
      payment.updatedAt = new Date().toISOString();
      return { ...payment };
    });
  }
}

module.exports = PaymentService;
