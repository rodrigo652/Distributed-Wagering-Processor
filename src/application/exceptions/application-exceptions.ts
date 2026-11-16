export class ApplicationException extends Error {
  constructor(message: string, public readonly code: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class WalletNotFoundException extends ApplicationException {
  constructor(walletId: string) {
    super(`Wallet with id '${walletId}' not found`, 'WALLET_NOT_FOUND', 404);
  }
}

export class WalletAlreadyExistsException extends ApplicationException {
  constructor(playerId: string, currency: string) {
    super(
      `Wallet already exists for player '${playerId}' and currency '${currency}'`,
      'WALLET_ALREADY_EXISTS',
      409
    );
  }
}

export class IdempotencyConflictException extends ApplicationException {
  constructor(key: string) {
    super(
      `Idempotency key '${key}' has already been used with a different payload`,
      'IDEMPOTENCY_CONFLICT',
      409
    );
  }
}

export class TransactionNotFoundException extends ApplicationException {
  constructor(id: string) {
    super(`Transaction '${id}' not found`, 'TRANSACTION_NOT_FOUND', 404);
  }
}

