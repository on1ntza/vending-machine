// Calcula con qué monedas devolver `amountCents` usando solo las disponibles.
// - Prefiere monedas grandes.
// - Retrocede si esa elección no permite completar el importe.
// - Devuelve [] si el importe es 0 y null si no hay combinación posible.
// `available`: [{ valueCents, quantity }]
function calculateChange(amountCents, available) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error('amountCents debe ser un entero >= 0');
  }
  const coins = available
    .filter((c) => c.quantity > 0)
    .sort((a, b) => b.valueCents - a.valueCents);
  const failed = new Set();

  function solve(index, remaining) {
    if (remaining === 0) return [];
    if (index >= coins.length) return null;

    const key = `${index}:${remaining}`;
    if (failed.has(key)) return null;

    const { valueCents, quantity } = coins[index];
    const maxUse = Math.min(quantity, Math.floor(remaining / valueCents));

    for (let use = maxUse; use >= 0; use--) {
      const rest = solve(index + 1, remaining - use * valueCents);
      if (rest) return use > 0 ? [{ valueCents, quantity: use }, ...rest] : rest;
    }
    failed.add(key);
    return null;
  }

  return solve(0, amountCents);
}

module.exports = { calculateChange };
