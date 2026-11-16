import { DomainError } from '../common/domain-error.base';

export class InvalidMoneyAmountError extends DomainError {
  constructor(message: string) {
    super(`Invalid money amount: ${message}`);
  }
}

export class CurrencyMismatchError extends DomainError {
  constructor(expected: string, received: string) {
    super(`Currency mismatch: expected '${expected}', got '${received}'`);
  }
}

