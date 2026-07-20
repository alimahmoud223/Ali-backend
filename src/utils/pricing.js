export const DELIVERY_FEE = 2.5;
export const TAX_RATE = 0.125;

export function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function calculateOrderTotals(items) {
  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  );
  const deliveryFee = items.length > 0 ? DELIVERY_FEE : 0;
  const tax = roundMoney(subtotal * TAX_RATE);
  const total = roundMoney(subtotal + deliveryFee + tax);

  return { subtotal, deliveryFee, tax, total };
}
