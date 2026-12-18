const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateChange } = require('../src/domain/cash/change-calculator');

const box = (...pairs) => pairs.map(([valueCents, quantity]) => ({ valueCents, quantity }));

test('importe 0 no necesita monedas', () => {
  assert.deepEqual(calculateChange(0, box([10, 5])), []);
});

test('80 céntimos con caja completa: 50 + 20 + 10', () => {
  const result = calculateChange(80, box([10, 20], [20, 30], [50, 20], [100, 10], [200, 5]));
  assert.deepEqual(result, box([50, 1], [20, 1], [10, 1]));
});

test('retrocede cuando el voraz fallaría (60 con un 50 y tres 20)', () => {
  assert.deepEqual(calculateChange(60, box([50, 1], [20, 3])), box([20, 3]));
});

test('devuelve null si no hay combinación posible', () => {
  assert.equal(calculateChange(30, box([20, 5])), null);
});

test('devuelve null si no hay monedas suficientes', () => {
  assert.equal(calculateChange(100, box([50, 1])), null);
});

test('no usa más monedas de las disponibles', () => {
  assert.deepEqual(calculateChange(40, box([20, 1], [10, 2])), box([20, 1], [10, 2]));
});
