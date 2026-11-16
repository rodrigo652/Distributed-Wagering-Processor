export enum FailureCode {
  InsufficientFunds = "INSUFFICIENT_FUNDS",
  ReferenceNotFound = "REFERENCE_NOT_FOUND",
  InvalidReference = "INVALID_REFERENCE",
  AlreadyRefunded = "ALREADY_REFUNDED",
  AlreadyRolledBack = "ALREADY_ROLLED_BACK",
  AmountMismatch = "AMOUNT_MISMATCH",
  CurrencyMismatch = "CURRENCY_MISMATCH",
  RollbackWouldCauseNegativeBalance = "ROLLBACK_WOULD_CAUSE_NEGATIVE_BALANCE",
  IdempotencyConflict = "IDEMPOTENCY_CONFLICT",
  InvalidPayload = "INVALID_PAYLOAD",
  InternalError = "INTERNAL_ERROR",
}

