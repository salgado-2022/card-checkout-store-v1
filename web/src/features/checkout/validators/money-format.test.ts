import fc from 'fast-check';
import { formatCop } from './money-format';

describe('formatCop', () => {
  it('formats zero as "$ 0"', () => {
    expect(formatCop(0)).toBe('$ 0');
  });

  it('formats 12000000 cents as "$ 120.000" with ASCII space and dot', () => {
    expect(formatCop(12000000)).toBe('$ 120.000');
  });

  it('keeps values below one thousand pesos without a separator', () => {
    expect(formatCop(100)).toBe('$ 1');
    expect(formatCop(99900)).toBe('$ 999');
  });

  it('groups at the thousand and million boundaries', () => {
    expect(formatCop(100000)).toBe('$ 1.000');
    expect(formatCop(99999900)).toBe('$ 999.999');
    expect(formatCop(100000000)).toBe('$ 1.000.000');
  });

  it('rounds cents half up to whole pesos', () => {
    expect(formatCop(149)).toBe('$ 1');
    expect(formatCop(150)).toBe('$ 2');
    expect(formatCop(12000099)).toBe('$ 120.001');
  });

  it('rejects negative, fractional, non-finite and unsafe amounts', () => {
    expect(() => formatCop(-1)).toThrow(RangeError);
    expect(() => formatCop(1.5)).toThrow(RangeError);
    expect(() => formatCop(Number.NaN)).toThrow(RangeError);
    expect(() => formatCop(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});

// Property 9 (design): the digits of the output rebuild the rounded peso amount.
// Multiples of 100 cents also round-trip to the exact input cents.
describe('Feature: checkout-web, Property 9: Money formatting round-trips to the same integer cents', () => {
  const amountInCents = fc.integer({ min: 0, max: 1e13 });

  it('parses back to the whole-peso amount with only "$", "." and spaces as decoration', () => {
    fc.assert(
      fc.property(amountInCents, (cents) => {
        const formatted = formatCop(cents);
        const digits = formatted.replace(/[$. ]/g, '');

        expect(formatted).toMatch(/^\$ \d{1,3}(\.\d{3})*$/);
        expect(Number(digits)).toBe(Math.floor((cents + 50) / 100));
      }),
      { numRuns: 100 },
    );
  });

  it('round-trips exactly to the input cents when the amount is a whole number of pesos', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1e11 }).map((pesos) => pesos * 100),
        (cents) => {
          const digits = formatCop(cents).replace(/[$. ]/g, '');

          expect(Number(digits) * 100).toBe(cents);
        },
      ),
      { numRuns: 100 },
    );
  });
});
