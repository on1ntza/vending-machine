class SalesService {
  constructor(salesRepository) {
    this.repo = salesRepository;
  }

  record(purchase) {
    return this.repo.transaction((items) => {
      const existing = items.find((s) => s.purchaseId === purchase.id);
      if (existing) return existing;

      const last = items.reduce(
        (max, s) => Math.max(max, parseInt(s.id.replace('SALE', ''), 10) || 0),
        0
      );
      const sale = {
        id: `SALE${String(last + 1).padStart(3, '0')}`,
        purchaseId: purchase.id,
        productId: purchase.productId,
        quantity: purchase.quantity,
        unitPriceCents: purchase.unitPriceCents,
        totalCents: purchase.totalCents,
        paymentMethod: purchase.paymentMethod,
        createdAt: new Date().toISOString(),
      };
      items.push(sale);
      return sale;
    });
  }

  list() {
    return this.repo.findAll();
  }
}

module.exports = SalesService;
