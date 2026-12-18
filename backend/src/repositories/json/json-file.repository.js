const fs = require('fs/promises');
const AppError = require('../../domain/errors/app-error');

const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class JsonFileRepository {
  constructor(filePath, rootKey, idField = 'id') {
    this.filePath = filePath;
    this.tmpPath = `${filePath}.tmp`;
    this.backupPath = `${filePath}.bak`;
    this.rootKey = rootKey;
    this.idField = idField;
    this.queue = Promise.resolve();
  }

  _parse(raw) {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!data || !Array.isArray(data[this.rootKey])) {
      throw new Error(`Falta el array "${this.rootKey}"`);
    }
    return data;
  }

  async _load() {
    let mainError;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return { data: this._parse(raw), healthy: true };
    } catch (err) {
      mainError = err;
    }
    try {
      const raw = await fs.readFile(this.backupPath, 'utf8');
      return { data: this._parse(raw), healthy: false };
    } catch {
      // no hay copia utilizable
    }
    if (mainError.code === 'ENOENT') {
      return { data: { [this.rootKey]: [] }, healthy: false };
    }
    throw new AppError('DATA_CORRUPTED', `No se puede leer ${this.filePath}`, 500);
  }

  async _renameWithRetry(from, to) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fs.rename(from, to);
      } catch (err) {
        if (!RETRYABLE.has(err.code) || attempt >= 5) throw err;
        await sleep(25 * attempt);
      }
    }
  }

  async _write(data, backupCurrent) {
    const json = JSON.stringify(data, null, 2);
    const handle = await fs.open(this.tmpPath, 'w');
    try {
      await handle.writeFile(json, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Solo se copia a .bak si el archivo actual era válido
    if (backupCurrent) await fs.copyFile(this.filePath, this.backupPath);
    await this._renameWithRetry(this.tmpPath, this.filePath);
  }

  _enqueue(task) {
    const run = this.queue.then(task);
    this.queue = run.catch(() => {});
    return run;
  }

  async findAll() {
    const { data } = await this._load();
    return data[this.rootKey];
  }

  async findById(id) {
    const items = await this.findAll();
    return items.find((item) => item[this.idField] === id) || null;
  }

  // Lee, aplica la función y guarda. Si la función lanza error, no se escribe nada.
  transaction(mutator) {
    return this._enqueue(async () => {
      const { data, healthy } = await this._load();
      const result = await mutator(data[this.rootKey]);
      await this._write(data, healthy);
      return result;
    });
  }

  create(item) {
    return this.transaction((items) => {
      if (items.some((i) => i[this.idField] === item[this.idField])) {
        throw new AppError('DUPLICATE_ID', `Ya existe ${item[this.idField]}`, 409);
      }
      items.push(item);
      return item;
    });
  }

  update(id, patch) {
    return this.transaction((items) => {
      const index = items.findIndex((i) => i[this.idField] === id);
      if (index === -1) return null;
      items[index] = { ...items[index], ...patch, [this.idField]: id };
      return items[index];
    });
  }
}

module.exports = JsonFileRepository;
