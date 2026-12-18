const app = require('./app');
const { port } = require('./config/app-config');

app.listen(port, () => {
  console.log(`Servidor escuchando en http://localhost:${port}`);
});
