const app = require('./app');
const { port } = require('./config/app-config');
const { purchaseService } = require('./container');

async function main() {
  try {
    const report = await purchaseService.recoverPending();
    console.log('Compras pendientes recuperadas:', report);
  } catch (err) {
    console.error('Error recuperando compras pendientes:', err);
  }
  app.listen(port, () => {
    console.log(`Servidor escuchando en http://localhost:${port}`);
  });
}

main();
