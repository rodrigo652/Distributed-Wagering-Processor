import Decimal from 'decimal.js';
import { MoneyProps } from './money.props';
import { InvalidMoneyAmountError, CurrencyMismatchError } from './money.errors';

export class Money {
  private constructor(
    private readonly value: Decimal,
    public readonly currency: string,
  ) {}

  static from(props: MoneyProps): Money {
    if (!props) {
      throw new InvalidMoneyAmountError('MoneyProps is required');
    }

    const { amount, currency } = props;

    if (!currency || typeof currency !== 'string' || currency.trim().length === 0) {
      throw new InvalidMoneyAmountError('Currency must be a non-empty string');
    }

    if (typeof amount !== 'string') {
      throw new InvalidMoneyAmountError('Amount must be a string');
    }

    const trimmed = amount.trim();
    if (trimmed.length === 0) {
      throw new InvalidMoneyAmountError('Amount cannot be empty');
    }

    // Proibir notação científica, NaN, Infinity
    if (/[eE]/.test(trimmed)) {
      throw new InvalidMoneyAmountError('Scientific notation is not allowed');
    }

    // Deve ser um número decimal com no máximo 2 casas decimais e não-negativo na entrada
    const decimalRegex = /^\d+(\.\d{1,2})?$/;
    if (!decimalRegex.test(trimmed)) {
      throw new InvalidMoneyAmountError(
        `Amount '${trimmed}' must be a non-negative decimal string with at most 2 decimal places (e.g. '25.00')`
      );
    }

    let dec: Decimal;
    try {
      dec = new Decimal(trimmed);
    } catch {
      throw new InvalidMoneyAmountError(`Failed to parse decimal value '${trimmed}'`);
    }

    if (dec.isNaN() || !dec.isFinite()) {
      throw new InvalidMoneyAmountError('Amount cannot be NaN or Infinity');
    }

    if (dec.isNegative()) {
      throw new InvalidMoneyAmountError('Amount cannot be negative in input contracts');
    }

    const normalized = new Decimal(dec.toFixed(2));
    return new Money(normalized, currency.toUpperCase().trim());
  }

  static zero(currency: string): Money {
    if (!currency || typeof currency !== 'string' || currency.trim().length === 0) {
      throw new InvalidMoneyAmountError('Currency must be provided for zero Money');
    }
    return new Money(new Decimal(0), currency.toUpperCase().trim());
  }

  private static createInternal(value: Decimal, currency: string): Money {
    return new Money(new Decimal(value.toFixed(2)), currency);
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.createInternal(this.value.plus(other.value), this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.createInternal(this.value.minus(other.value), this.currency);
  }

  negate(): Money {
    return Money.createInternal(this.value.negated(), this.currency);
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  isPositive(): boolean {
    return this.value.isPositive() && !this.value.isZero();
  }

  isNegative(): boolean {
    return this.value.isNegative();
  }

  isLessThan(other: Money): boolean {
    this.assertSameCurrency(other);
    return this.value.lessThan(other.value);
  }

  equals(other: Money): boolean {
    if (!other || this.currency !== other.currency) {
      return false;
    }
    return this.value.equals(other.value);
  }

  toJSON(): MoneyProps {
    return {
      amount: this.toString(),
      currency: this.currency,
    };
  }

  toString(): string {
    return this.value.toFixed(2);
  }

  private assertSameCurrency(other: Money): void {
    if (!other || this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other?.currency ?? 'undefined');
    }
  }
}

