import { describe, expect, it } from 'bun:test';
import { Money } from '../../../../src/domain/money/money';
import { Wallet } from '../../../../src/domain/wallet/wallet';
import { WalletLedgerEntry } from '../../../../src/domain/ledger/wallet-ledger-entry';
import { LedgerDirection } from '../../../../src/domain/ledger/ledger-direction.enum';
import { UnbalancedLedgerEntryError } from '../../../../src/domain/ledger/wallet-ledger-entry.errors';
import { WagerTransaction } from '../../../../src/domain/wager-transaction/wager-transaction';
import { WagerTransactionKind } from '../../../../src/domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../../../src/domain/wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../../../../src/domain/wager-transaction/failure-code.enum';
import { WagerProcessorDomainService } from '../../../../src/domain/services/wager-processor.service';
import { InvalidTransactionStateError } from '../../../../src/domain/wager-transaction/wager-transaction.errors';

describe('Domain Edge Cases & Full Coverage', () => {
  const processor = new WagerProcessorDomainService();
  const moneyBRL = Money.from({ amount: '50.00', currency: 'BRL' });

  describe('WalletLedgerEntry', () => {
    it('should throw when ledger entry is unbalanced', () => {
      expect(() =>
        WalletLedgerEntry.create({
          walletId: 'w-1',
          transactionId: 'tx-1',
          direction: LedgerDirection.Credit,
          money: moneyBRL,
          balanceBefore: Money.zero('BRL'),
          balanceAfter: Money.from({ amount: '40.00', currency: 'BRL' }), // wrong after amount
        })
      ).toThrow(UnbalancedLedgerEntryError);
    });

    it('should throw when amount is zero or negative', () => {
      expect(() =>
        WalletLedgerEntry.create({
          walletId: 'w-1',
          transactionId: 'tx-1',
          direction: LedgerDirection.Credit,
          money: Money.zero('BRL'),
          balanceBefore: Money.zero('BRL'),
          balanceAfter: Money.zero('BRL'),
        })
      ).toThrow(UnbalancedLedgerEntryError);
    });

    it('should rehydrate correctly', () => {
      const now = new Date();
      const entry = WalletLedgerEntry.rehydrate({
        id: 'e-1',
        walletId: 'w-1',
        transactionId: 'tx-1',
        direction: LedgerDirection.Debit,
        money: moneyBRL,
        balanceBefore: Money.from({ amount: '100.00', currency: 'BRL' }),
        balanceAfter: Money.from({ amount: '50.00', currency: 'BRL' }),
        createdAt: now,
      });

      expect(entry.id).toBe('e-1');
      expect(entry.isBalanced()).toBe(true);
      expect(entry.createdAt).toEqual(now);
    });
  });

  describe('WagerTransaction', () => {
    it('should support fail() transition', () => {
      const tx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'ext-1',
        idempotencyKey: 'idemp-1',
        payloadHash: 'hash-1',
        walletId: 'w-1',
        playerId: 'pl-1',
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Bet,
        money: moneyBRL,
      });

      tx.fail(FailureCode.InternalError);
      expect(tx.status).toBe(WagerTransactionStatus.Failed);
      expect(tx.failureCode).toBe(FailureCode.InternalError);
      expect(tx.isTerminal()).toBe(true);
    });

    it('should rehydrate transaction properly', () => {
      const now = new Date();
      const tx = WagerTransaction.rehydrate({
        id: 'tx-123',
        providerId: 'p-1',
        externalTransactionId: 'ext-1',
        idempotencyKey: 'idemp-1',
        payloadHash: 'hash-1',
        walletId: 'w-1',
        playerId: 'pl-1',
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Bet,
        money: moneyBRL,
        createdAt: now,
        status: WagerTransactionStatus.Processed,
        processedAt: now,
      });

      expect(tx.id).toBe('tx-123');
      expect(tx.status).toBe(WagerTransactionStatus.Processed);
      expect(tx.matchesPayload('hash-1')).toBe(true);
      expect(tx.matchesPayload('wrong')).toBe(false);
    });

    it('should throw when trying to get ledgerDirection for LOSS or ROLLBACK without reference', () => {
      const lossTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'ext-loss',
        idempotencyKey: 'idemp-loss',
        payloadHash: 'hash-loss',
        walletId: 'w-1',
        playerId: 'pl-1',
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Loss,
        money: Money.zero('BRL'),
      });

      expect(() => lossTx.ledgerDirectionFor()).toThrow(InvalidTransactionStateError);

      const rollbackTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'ext-roll',
        referenceExternalTransactionId: 'ext-bet',
        idempotencyKey: 'idemp-roll',
        payloadHash: 'hash-roll',
        walletId: 'w-1',
        playerId: 'pl-1',
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Rollback,
        money: moneyBRL,
      });

      expect(() => rollbackTx.ledgerDirectionFor()).toThrow(InvalidTransactionStateError);
    });
  });

  describe('WagerProcessorDomainService Edge Cases', () => {
    it('should reject transaction when reference is not in PROCESSED status', () => {
      const { wallet } = Wallet.open({ playerId: 'pl-1', initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }) });
      const pendingBet = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'bet-pending',
        idempotencyKey: 'idemp-p',
        payloadHash: 'hash-p',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Bet,
        money: moneyBRL,
      });

      const refundTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'ref-1',
        referenceExternalTransactionId: 'bet-pending',
        idempotencyKey: 'idemp-ref',
        payloadHash: 'hash-ref',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Refund,
        money: moneyBRL,
      });

      const result = processor.process({ wallet, transaction: refundTx, referenceTransaction: pendingBet });
      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.InvalidReference);
    });

    it('should reject transaction when reference has scope mismatch (e.g. different roundId)', () => {
      const { wallet } = Wallet.open({ playerId: 'pl-1', initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }) });
      const processedBet = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'bet-r1',
        idempotencyKey: 'idemp-r1',
        payloadHash: 'hash-r1',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-A',
        gameId: 'g-1',
        kind: WagerTransactionKind.Bet,
        money: moneyBRL,
      });
      processedBet.markProcessed();

      const refundTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'ref-r2',
        referenceExternalTransactionId: 'bet-r1',
        idempotencyKey: 'idemp-r2',
        payloadHash: 'hash-r2',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-B', // Different round!
        gameId: 'g-1',
        kind: WagerTransactionKind.Refund,
        money: moneyBRL,
      });

      const result = processor.process({ wallet, transaction: refundTx, referenceTransaction: processedBet });
      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.InvalidReference);
    });

    it('should reject REFUND if referencing a WIN transaction', () => {
      const { wallet } = Wallet.open({ playerId: 'pl-1', initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }) });
      const processedWin = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'win-tx',
        idempotencyKey: 'idemp-w',
        payloadHash: 'hash-w',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Win,
        money: moneyBRL,
      });
      processedWin.markProcessed();

      const refundTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'ref-bad',
        referenceExternalTransactionId: 'win-tx',
        idempotencyKey: 'idemp-ref-bad',
        payloadHash: 'hash-ref-bad',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Refund,
        money: moneyBRL,
      });

      const result = processor.process({ wallet, transaction: refundTx, referenceTransaction: processedWin });
      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.InvalidReference);
    });

    it('should reject ROLLBACK if referencing an invalid kind (like LOSS)', () => {
      const { wallet } = Wallet.open({ playerId: 'pl-1', initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }) });
      const processedLoss = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'loss-tx',
        idempotencyKey: 'idemp-l',
        payloadHash: 'hash-l',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Loss,
        money: Money.zero('BRL'),
      });
      processedLoss.markProcessed();

      const rollbackTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'roll-bad',
        referenceExternalTransactionId: 'loss-tx',
        idempotencyKey: 'idemp-roll-bad',
        payloadHash: 'hash-roll-bad',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Rollback,
        money: Money.zero('BRL'),
      });

      const result = processor.process({ wallet, transaction: rollbackTx, referenceTransaction: processedLoss });
      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.InvalidReference);
    });

    it('should reject duplicate ROLLBACK on same reference', () => {
      const { wallet } = Wallet.open({ playerId: 'pl-1', initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }) });
      const processedBet = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'bet-ok',
        idempotencyKey: 'idemp-b',
        payloadHash: 'hash-b',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Bet,
        money: moneyBRL,
      });
      processedBet.markProcessed();

      const rollbackTx = WagerTransaction.create({
        providerId: 'p-1',
        externalTransactionId: 'roll-dup',
        referenceExternalTransactionId: 'bet-ok',
        idempotencyKey: 'idemp-dup',
        payloadHash: 'hash-dup',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Rollback,
        money: moneyBRL,
      });

      const result = processor.process({
        wallet,
        transaction: rollbackTx,
        referenceTransaction: processedBet,
        hasPriorRollback: true,
      });

      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.AlreadyRolledBack);
    });
  });
});

