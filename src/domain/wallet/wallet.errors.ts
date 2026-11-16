import { DomainError } from '../common/domain-error.base';

export class InsufficientBalanceError extends DomainError {
  constructor(walletId: string, currentBalance: string, requestedAmount: string) {
    super(
      `Insufficient balance in wallet '${walletId}': current balance '${currentBalance}', requested '${requestedAmount}'`
    );
  }
}

export class InvalidWalletStateError extends DomainError {
  constructor(message: string) {
    super(`Invalid wallet state: ${message}`);
  }
}

