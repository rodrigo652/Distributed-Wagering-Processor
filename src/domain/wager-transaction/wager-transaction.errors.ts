import { DomainError } from '../common/domain-error.base';

export class InvalidTransactionStateError extends DomainError {
  constructor(message: string) {
    super(`Invalid transaction state transition: ${message}`);
  }
}

export class InvalidTransactionPayloadError extends DomainError {
  constructor(message: string) {
    super(`Invalid transaction payload: ${message}`);
  }
}

