import { describe, expect, it } from 'bun:test';
import { Money } from '../../../../src/domain/money/money';
import { CanonicalJsonHasher } from '../../../../src/domain/services/payload-hasher';
import { FailureCode } from '../../../../src/domain/wager-transaction/failure-code.enum';
import { WagerTransactionKind } from '../../../../src/domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../../../src/domain/wager-transaction/wager-transaction-status.enum';
import { WagerTransaction } from '../../../../src/domain/wager-transaction/wager-transaction';
import { InvalidTransactionPayloadError, InvalidTransactionStateError } from '../../../../src/domain/wager-transaction/wager-transaction.errors';
import { LedgerDirection } from '../../../../src/domain/ledger/ledger-direction.enum';

describe('CanonicalJsonHasher', () => {
  it('should produce identical hash regardless of key insertion order', () => {
    const objA = { z: 'last', a: 'first', nested: { b: 2, a: 1 } };
    const objB = { nested: { a: 1, b: 2 }, a: 'first', z: 'last' };

    const hashA = CanonicalJsonHasher.hash(objA);
    const hashB = CanonicalJsonHasher.hash(objB);

    expect(hashA).toBe(hashB);
  });
});

describe('WagerTransaction Aggregate', () => {
  const defaultMoney = Money.from({ amount: '25.00', currency: 'BRL' });

  it('should create a valid BET transaction in PENDING status', () => {
    const tx = WagerTransaction.create({
      providerId: 'provider-a',
      externalTransactionId: 'tx-100',
      idempotencyKey: 'provider-a:tx-100',
      payloadHash: 'hash-abc',
      walletId: 'w-1',
      playerId: 'p-1',
      roundId: 'r-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: defaultMoney,
    });

    expect(tx.status).toBe(WagerTransactionStatus.Pending);
    expect(tx.isTerminal()).toBe(false);
    expect(tx.affectsBalance()).toBe(true);
    expect(tx.requiresReference()).toBe(false);
    expect(tx.ledgerDirectionFor()).toBe(LedgerDirection.Debit);
  });

  it('should require referenceExternalTransactionId for REFUND and ROLLBACK', () => {
    expect(() =>
      WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'ref-1',
        idempotencyKey: 'k-1',
        payloadHash: 'h-1',
        walletId: 'w-1',
        playerId: 'p-1',
        roundId: 'r-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Refund,
        money: defaultMoney,
      })
    ).toThrow(InvalidTransactionPayloadError);

    expect(() =>
      WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'roll-1',
        idempotencyKey: 'k-2',
        payloadHash: 'h-2',
        walletId: 'w-1',
        playerId: 'p-1',
        roundId: 'r-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Rollback,
        money: defaultMoney,
      })
    ).toThrow(InvalidTransactionPayloadError);
  });

  it('should transition to PROCESSED and prevent further state changes', () => {
    const tx = WagerTransaction.create({
      providerId: 'provider-a',
      externalTransactionId: 'tx-200',
      idempotencyKey: 'k-200',
      payloadHash: 'h-200',
      walletId: 'w-1',
      playerId: 'p-1',
      roundId: 'r-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Win,
      money: defaultMoney,
    });

    tx.markProcessed('ref-id');
    expect(tx.status).toBe(WagerTransactionStatus.Processed);
    expect(tx.referenceTransactionId).toBe('ref-id');
    expect(tx.isTerminal()).toBe(true);

    expect(() => tx.reject(FailureCode.InsufficientFunds)).toThrow(InvalidTransactionStateError);
    expect(() => tx.markProcessed()).toThrow(InvalidTransactionStateError);
    expect(() => tx.markPendingReference()).toThrow(InvalidTransactionStateError);
  });

  it('should transition to REJECTED with a machine-readable FailureCode', () => {
    const tx = WagerTransaction.create({
      providerId: 'provider-a',
      externalTransactionId: 'tx-300',
      idempotencyKey: 'k-300',
      payloadHash: 'h-300',
      walletId: 'w-1',
      playerId: 'p-1',
      roundId: 'r-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: defaultMoney,
    });

    tx.reject(FailureCode.InsufficientFunds);
    expect(tx.status).toBe(WagerTransactionStatus.Rejected);
    expect(tx.failureCode).toBe(FailureCode.InsufficientFunds);
    expect(tx.isTerminal()).toBe(true);
  });

  it('should invert reference direction for ROLLBACK', () => {
    const betTx = WagerTransaction.create({
      providerId: 'provider-a',
      externalTransactionId: 'bet-1',
      idempotencyKey: 'k-bet',
      payloadHash: 'h-bet',
      walletId: 'w-1',
      playerId: 'p-1',
      roundId: 'r-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: defaultMoney,
    });

    const rollbackBet = WagerTransaction.create({
      providerId: 'provider-a',
      externalTransactionId: 'roll-bet',
      referenceExternalTransactionId: 'bet-1',
      idempotencyKey: 'k-roll',
      payloadHash: 'h-roll',
      walletId: 'w-1',
      playerId: 'p-1',
      roundId: 'r-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Rollback,
      money: defaultMoney,
    });

    // Rollback of BET (Debit) produces CREDIT
    expect(rollbackBet.ledgerDirectionFor(betTx)).toBe(LedgerDirection.Credit);

    const winTx = WagerTransaction.create({
      providerId: 'provider-a',
      externalTransactionId: 'win-1',
      idempotencyKey: 'k-win',
      payloadHash: 'h-win',
      walletId: 'w-1',
      playerId: 'p-1',
      roundId: 'r-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Win,
      money: defaultMoney,
    });

    // Rollback of WIN (Credit) produces DEBIT
    expect(rollbackBet.ledgerDirectionFor(winTx)).toBe(LedgerDirection.Debit);
  });
});

