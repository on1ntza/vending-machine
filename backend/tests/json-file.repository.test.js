const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JsonFileRepository = require('../src/repositories/json/json-file.repository');

async function tempRepo(initialContent) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vm-'));
  const file = path.join(dir, 'items.json');
  if (initialContent !== undefined) await fs.writeFile(file, initialContent);
  return { file, repo: new JsonFileRepository(file, 'items') };
}

test('crea y lee elementos', async () => {
  const { repo } = await tempRepo();
  await repo.create({ id: 'A', n: 1 });
  assert.deepEqual(await repo.findById('A'), { id: 'A', n: 1 });
});

test('rechaza ids duplicados', async () => {
  const { repo } = await tempRepo();
  await repo.create({ id: 'A' });
  await assert.rejects(repo.create({ id: 'A' }), { code: 'DUPLICATE_ID' });
});

test('25 escrituras simultáneas no pierden datos', async () => {
  const { repo } = await tempRepo();
  await Promise.all(
    Array.from({ length: 25 }, (_, i) => repo.create({ id: `I${i}`, n: i }))
  );
  assert.equal((await repo.findAll()).length, 25);
});

test('si la transacción falla, no se escribe nada', async () => {
  const { repo } = await tempRepo();
  await repo.create({ id: 'A' });
  await assert.rejects(
    repo.transaction((items) => {
      items.push({ id: 'B' });
      throw new Error('boom');
    })
  );
  assert.equal((await repo.findAll()).length, 1);
});

test('se recupera de un archivo corrupto usando la copia .bak', async () => {
  const { repo, file } = await tempRepo();
  await repo.create({ id: 'A' });
  await repo.create({ id: 'B' });
  await fs.writeFile(file, '{ esto no es json');
  const items = await repo.findAll();
  assert.equal(items.length, 1); // la copia guarda el estado anterior
});

test('tolera archivos con BOM (PowerShell 5.1)', async () => {
  const { repo } = await tempRepo('\uFEFF{"items":[{"id":"A"}]}');
  assert.equal((await repo.findAll()).length, 1);
});
