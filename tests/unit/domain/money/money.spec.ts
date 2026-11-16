import { describe, expect, it } from 'bun:test';
import { Money } from '../../../../src/domain/money/money';
import { CurrencyMismatchError, InvalidMoneyAmountError } from '../../../../src/domain/money/money.errors';

describe('Money Value Object', () => {
  it('should create valid Money with 2 decimal places', () => {
    const money = Money.from({ amount: '25.00', currency: 'BRL' });
    expect(money.toString()).toBe('25.00');
    expect(money.currency).toBe('BRL');
    expect(money.toJSON()).toEqual({ amount: '25.00', currency: 'BRL' });
  });

  it('should format 1 decimal place or whole number to 2 decimal places', () => {
    const m1 = Money.from({ amount: '25.5', currency: 'BRL' });
    expect(m1.toString()).toBe('25.50');

    const m2 = Money.from({ amount: '100', currency: 'BRL' });
    expect(m2.toString()).toBe('100.00');
  });

  it('should reject more than 2 decimal places', () => {
    expect(() => Money.from({ amount: '25.001', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
  });

  it('should reject scientific notation, empty strings, and non-numeric strings', () => {
    expect(() => Money.from({ amount: '1e5', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
    expect(() => Money.from({ amount: '', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
    expect(() => Money.from({ amount: 'abc', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
    expect(() => Money.from({ amount: 'NaN', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
    expect(() => Money.from({ amount: 'Infinity', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
  });

  it('should reject negative amounts in input contracts', () => {
    expect(() => Money.from({ amount: '-10.00', currency: 'BRL' })).toThrow(InvalidMoneyAmountError);
  });

  it('should reject invalid or empty currency', () => {
    expect(() => Money.from({ amount: '10.00', currency: '' })).toThrow(InvalidMoneyAmountError);
    expect(() => Money.zero('')).toThrow(InvalidMoneyAmountError);
  });

  it('should create zero money', () => {
    const zero = Money.zero('BRL');
    expect(zero.isZero()).toBe(true);
    expect(zero.toString()).toBe('0.00');
    expect(zero.currency).toBe('BRL');
  });

  it('should add money without float rounding errors', () => {
    const a = Money.from({ amount: '0.10', currency: 'BRL' });
    const b = Money.from({ amount: '0.20', currency: 'BRL' });
    const sum = a.add(b);

    expect(sum.toString()).toBe('0.30');
    expect(a.toString()).toBe('0.10'); // Immutability
    expect(b.toString()).toBe('0.20');
  });

  it('should subtract money accurately', () => {
    const a = Money.from({ amount: '100.00', currency: 'BRL' });
    const b = Money.from({ amount: '25.50', currency: 'BRL' });
    const result = a.subtract(b);

    expect(result.toString()).toBe('74.50');
  });

  it('should negate money accurately', () => {
    const a = Money.from({ amount: '50.00', currency: 'BRL' });
    const negated = a.negate();

    expect(negated.toString()).toBe('-50.00');
    expect(negated.isNegative()).toBe(true);
    expect(a.isPositive()).toBe(true);
  });

  it('should support comparison operations correctly', () => {
    const low = Money.from({ amount: '10.00', currency: 'BRL' });
    const high = Money.from({ amount: '20.00', currency: 'BRL' });
    const equalToLow = Money.from({ amount: '10.00', currency: 'BRL' });

    expect(low.isLessThan(high)).toBe(true);
    expect(high.isLessThan(low)).toBe(false);
    expect(low.equals(equalToLow)).toBe(true);
    expect(low.equals(high)).toBe(false);
  });

  it('should throw CurrencyMismatchError when operating on different currencies', () => {
    const brl = Money.from({ amount: '10.00', currency: 'BRL' });
    const usd = Money.from({ amount: '10.00', currency: 'USD' });

    expect(() => brl.add(usd)).toThrow(CurrencyMismatchError);
    expect(() => brl.subtract(usd)).toThrow(CurrencyMismatchError);
    expect(() => brl.isLessThan(usd)).toThrow(CurrencyMismatchError);
    expect(brl.equals(usd)).toBe(false);
  });
});

