// Upper bound of the quantity control: the stock, capped at 5 units per order.
export function maxQuantity(stock: number): number {
  const perOrderLimit = 5;

  return Math.min(stock, perOrderLimit);
}

// Keeps a requested quantity inside [1, maxQuantity(stock)]. With stock 0 the product cannot
// be selected, so the result is 1 and the UI disables the control.
export function clampQuantity(requested: number, stock: number): number {
  const upper = Math.max(maxQuantity(stock), 1);

  return Math.min(Math.max(requested, 1), upper);
}
