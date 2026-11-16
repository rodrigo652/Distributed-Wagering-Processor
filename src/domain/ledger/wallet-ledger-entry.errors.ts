import { DomainError } from '../common/domain-error.base';

export class UnbalancedLedgerEntryError extends DomainError {
  constructor(message: string) {
    super(`Unbalanced ledger entry: ${message}`);
  }
}

