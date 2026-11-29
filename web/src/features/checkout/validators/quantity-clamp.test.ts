import fc from 'fast-check';
import { clampQuantity, maxQuantity } from './quantity-clamp';

describe('maxQuantity', () => {
  it('returns the stock when it is below the order limit', () => {
    expect(maxQuantity(0)).toBe(0);
    expect(maxQuantity(3)).toBe(3);
  });

  it('caps the stock at 5 units per order', () => {
    expect(maxQuantity(5)).toBe(5);
    expect(maxQuantity(9)).toBe(5);
  });
});

describe('clampQuantity', () => {
  it('keeps values inside [1, min(stock, 5)] unchanged', () => {
    expect(clampQuantity(1, 9)).toBe(1);
    expect(clampQuantity(5, 9)).toBe(5);
    expect(clampQuantity(3, 3)).toBe(3);
  });

  it('lowers values above the limit to min(stock, 5)', () => {
    expect(clampQuantity(6, 9)).toBe(5);
    expect(clampQuantity(4, 3)).toBe(3);
  });

  it('raises values below 1 to 1', () => {
    expect(clampQuantity(0, 9)).toBe(1);
    expect(clampQuantity(-4, 9)).toBe(1);
  });

  it('returns 1 when the stock is 0, so the UI can keep the control disabled', () => {
    expect(clampQuantity(2, 0)).toBe(1);
    expect(clampQuantity(7, 0)).toBe(1);
  });
});

// Property 1 (design): the quantity is always inside [1, min(stock, 5)] when stock >= 1.
describe('Feature: checkout-web, Property 1: Quantity is always clamped to [1, min(stock, 5)]', () => {
  const requested = fc.integer({ min: -50, max: 50 });
  const stock = fc.nat({ max: 1000 });

  it('returns a quantity between 1 and min(stock, 5) for any requested value', () => {
    fc.assert(
      fc.property(requested, stock, (value, available) => {
        const quantity = clampQuantity(value, available);
        const upper = Math.min(available, 5);

        expect(quantity).toBeGreaterThanOrEqual(1);
        expect(quantity).toBeLessThanOrEqual(Math.max(upper, 1));
        if (available >= 1) {
          expect(quantity).toBeLessThanOrEqual(upper);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('keeps values that are already valid unchanged', () => {
    fc.assert(
      fc.property(
        fc
          .integer({ min: 1, max: 1000 })
          .chain((available) =>
            fc.tuple(fc.integer({ min: 1, max: Math.min(available, 5) }), fc.constant(available)),
          ),
        ([value, available]) => {
          expect(clampQuantity(value, available)).toBe(value);
        },
      ),
      { numRuns: 100 },
    );
  });
});
