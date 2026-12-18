const errors = require('../domain/errors/errors');

const MachineStatus = Object.freeze({
  ACTIVE: 'ACTIVE',
  OUT_OF_SERVICE: 'OUT_OF_SERVICE',
});

const PAYMENT_METHOD_FIELDS = { cash: 'boolean', card: 'boolean' };
const CONFIGURATION_FIELDS = {
  maxPurchaseAmountCents: 'positiveInt',
  allowCancellation: 'boolean',
  allowChange: 'boolean',
};
const EDITABLE = ['name', 'status', 'maintenanceMode', 'paymentMethods', 'configuration'];

class MachineService {
  constructor(machineRepository, { machineId = 'VM001', hardwareMode = 'SIMULATION' } = {}) {
    this.repo = machineRepository;
    this.machineId = machineId;
    this.hardwareMode = hardwareMode;
  }

  async getConfig() {
    const machine = await this.repo.findById(this.machineId);
    if (!machine) throw errors.machineNotConfigured();
    return machine;
  }

  async getStatus() {
    const m = await this.getConfig();
    return {
      id: m.id,
      name: m.name,
      status: m.status,
      maintenanceMode: m.maintenanceMode,
      operational: this._isOperational(m),
      hardwareMode: this.hardwareMode,
      currency: m.currency,
      paymentMethods: m.paymentMethods,
    };
  }

  async updateConfig(input = {}) {
    const patch = this._validate(input);
    return this.repo.transaction((items) => {
      const machine = items.find((m) => m.id === this.machineId);
      if (!machine) throw errors.machineNotConfigured();

      const { paymentMethods, configuration, ...simple } = patch;
      Object.assign(machine, simple);
      if (paymentMethods) Object.assign(machine.paymentMethods, paymentMethods);
      if (configuration) Object.assign(machine.configuration, configuration);

      if (!machine.paymentMethods.cash && !machine.paymentMethods.card) {
        throw errors.validation('Debe haber al menos un método de pago habilitado');
      }
      return machine;
    });
  }

  // ---------- Reglas que consulta PurchaseService ----------

  async assertOperational() {
    const m = await this.getConfig();
    if (this._isOperational(m)) return;
    throw errors.machineUnavailable(
      m.maintenanceMode ? 'La máquina está en mantenimiento' : 'La máquina está fuera de servicio'
    );
  }

  async assertAmountAllowed(totalCents) {
    const { configuration } = await this.getConfig();
    if (totalCents > configuration.maxPurchaseAmountCents) {
      throw errors.amountLimitExceeded(configuration.maxPurchaseAmountCents);
    }
  }

  async assertPaymentMethodEnabled(method) {
    const { paymentMethods } = await this.getConfig();
    if (!paymentMethods[method.toLowerCase()]) {
      throw errors.paymentMethodDisabled(method);
    }
  }

  async assertCancellationAllowed() {
    const { configuration } = await this.getConfig();
    if (configuration.allowCancellation === false) throw errors.cancellationNotAllowed();
  }

  async allowsChange() {
    const { configuration } = await this.getConfig();
    return configuration.allowChange !== false;
  }

  // ---------- Internos ----------

  _isOperational(m) {
    return m.status === MachineStatus.ACTIVE && !m.maintenanceMode;
  }

  _validate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw errors.validation('El cuerpo debe ser un objeto JSON');
    }
    const unknown = Object.keys(input).filter((k) => !EDITABLE.includes(k));
    if (unknown.length > 0) {
      throw errors.validation(`Campos no editables: ${unknown.join(', ')}`);
    }

    const patch = {};
    if (input.name !== undefined) {
      if (typeof input.name !== 'string' || !input.name.trim()) {
        throw errors.validation('name debe ser un texto no vacío');
      }
      patch.name = input.name.trim();
    }
    if (input.status !== undefined) {
      if (!Object.values(MachineStatus).includes(input.status)) {
        throw errors.validation(`status debe ser ${Object.values(MachineStatus).join(' o ')}`);
      }
      patch.status = input.status;
    }
    if (input.maintenanceMode !== undefined) {
      if (typeof input.maintenanceMode !== 'boolean') {
        throw errors.validation('maintenanceMode debe ser true o false');
      }
      patch.maintenanceMode = input.maintenanceMode;
    }

    const methods = this._group(input.paymentMethods, PAYMENT_METHOD_FIELDS, 'paymentMethods');
    if (methods) patch.paymentMethods = methods;
    const config = this._group(input.configuration, CONFIGURATION_FIELDS, 'configuration');
    if (config) patch.configuration = config;
    return patch;
  }

  _group(value, spec, label) {
    if (value === undefined) return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw errors.validation(`${label} debe ser un objeto`);
    }
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      const type = spec[key];
      if (!type) throw errors.validation(`${label}.${key} no es un campo editable`);
      const valid = type === 'boolean' ? typeof val === 'boolean' : Number.isInteger(val) && val > 0;
      if (!valid) {
        throw errors.validation(
          `${label}.${key} ${type === 'boolean' ? 'debe ser true o false' : 'debe ser un entero positivo (céntimos)'}`
        );
      }
      out[key] = val;
    }
    return out;
  }
}

module.exports = MachineService;
module.exports.MachineStatus = MachineStatus;
