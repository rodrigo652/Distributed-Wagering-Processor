import { describe, expect, it, beforeEach } from 'bun:test';
import { Money } from '../../../../src/domain/money/money';
import { Wallet } from '../../../../src/domain/wallet/wallet';
import { LedgerDirection } from '../../../../src/domain/ledger/ledger-direction.enum';
import { WagerTransaction } from '../../../../src/domain/wager-transaction/wager-transaction';
import { WagerTransactionKind } from '../../../../src/domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../../../src/domain/wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../../../../src/domain/wager-transaction/failure-code.enum';
import { WagerProcessorDomainService } from '../../../../src/domain/services/wager-processor.service';

describe('WagerProcessorDomainService', () => {
  let processor: WagerProcessorDomainService;
  let wallet: Wallet;

  beforeEach(() => {
    processor = new WagerProcessorDomainService();
    const { wallet: openedWallet } = Wallet.open({
      id: 'wallet-1',
      playerId: 'player-1',
      initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }),
    });
    wallet = openedWallet;
  });

  describe('BET operations', () => {
    it('should successfully process BET when funds are sufficient', () => {
      const betTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'bet-1',
        idempotencyKey: 'p:bet-1',
        payloadHash: 'hash-1',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Bet,
        money: Money.from({ amount: '30.00', currency: 'BRL' }),
      });

      const result = processor.process({ wallet, transaction: betTx });

      expect(result.status).toBe(WagerTransactionStatus.Processed);
      expect(result.balance.toString()).toBe('70.00');
      expect(wallet.balance.toString()).toBe('70.00');
      expect(result.ledgerEntry).toBeDefined();
      expect(result.ledgerEntry!.direction).toBe(LedgerDirection.Debit);
      expect(result.ledgerEntry!.money.toString()).toBe('30.00');
    });

    it('should reject BET with INSUFFICIENT_FUNDS and not alter wallet balance', () => {
      const betTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'bet-over',
        idempotencyKey: 'p:bet-over',
        payloadHash: 'hash-2',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Bet,
        money: Money.from({ amount: '150.00', currency: 'BRL' }),
      });

      const result = processor.process({ wallet, transaction: betTx });

      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.InsufficientFunds);
      expect(result.balance.toString()).toBe('100.00');
      expect(wallet.balance.toString()).toBe('100.00');
      expect(result.ledgerEntry).toBeUndefined();
    });
  });

  describe('WIN operations', () => {
    it('should successfully credit WIN and record ledger entry', () => {
      const winTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'win-1',
        idempotencyKey: 'p:win-1',
        payloadHash: 'hash-win',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Win,
        money: Money.from({ amount: '50.00', currency: 'BRL' }),
      });

      const result = processor.process({ wallet, transaction: winTx });

      expect(result.status).toBe(WagerTransactionStatus.Processed);
      expect(result.balance.toString()).toBe('150.00');
      expect(wallet.balance.toString()).toBe('150.00');
      expect(result.ledgerEntry).toBeDefined();
      expect(result.ledgerEntry!.direction).toBe(LedgerDirection.Credit);
    });
  });

  describe('LOSS operations', () => {
    it('should mark LOSS as PROCESSED without moving balance or generating ledger entry', () => {
      const lossTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'loss-1',
        idempotencyKey: 'p:loss-1',
        payloadHash: 'hash-loss',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Loss,
        money: Money.zero('BRL'),
      });

      const initialVersion = wallet.version;
      const result = processor.process({ wallet, transaction: lossTx });

      expect(result.status).toBe(WagerTransactionStatus.Processed);
      expect(result.balance.toString()).toBe('100.00');
      expect(wallet.balance.toString()).toBe('100.00');
      expect(wallet.version).toBe(initialVersion);
      expect(result.ledgerEntry).toBeUndefined();
    });
  });

  describe('REFUND operations', () => {
    let betTx: WagerTransaction;

    beforeEach(() => {
      betTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'bet-orig',
        idempotencyKey: 'p:bet-orig',
        payloadHash: 'hash-orig',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Bet,
        money: Money.from({ amount: '40.00', currency: 'BRL' }),
      });
      processor.process({ wallet, transaction: betTx });
      expect(wallet.balance.toString()).toBe('60.00');
    });

    it('should successfully refund a processed BET and restore balance', () => {
      const refundTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'ref-1',
        referenceExternalTransactionId: 'bet-orig',
        idempotencyKey: 'p:ref-1',
        payloadHash: 'hash-ref-1',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Refund,
        money: Money.from({ amount: '40.00', currency: 'BRL' }),
      });

      const result = processor.process({
        wallet,
        transaction: refundTx,
        referenceTransaction: betTx,
      });

      expect(result.status).toBe(WagerTransactionStatus.Processed);
      expect(result.balance.toString()).toBe('100.00');
      expect(wallet.balance.toString()).toBe('100.00');
      expect(result.ledgerEntry).toBeDefined();
      expect(result.ledgerEntry!.direction).toBe(LedgerDirection.Credit);
    });

    it('should set status to PENDING_REFERENCE if reference is absent', () => {
      const refundTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'ref-pending',
        referenceExternalTransactionId: 'bet-orig',
        idempotencyKey: 'p:ref-pending',
        payloadHash: 'hash-pending',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Refund,
        money: Money.from({ amount: '40.00', currency: 'BRL' }),
      });

      const result = processor.process({ wallet, transaction: refundTx });

      expect(result.status).toBe(WagerTransactionStatus.PendingReference);
      expect(result.balance.toString()).toBe('60.00');
    });

    it('should reject REFUND if amount differs from reference amount', () => {
      const refundTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'ref-mismatch',
        referenceExternalTransactionId: 'bet-orig',
        idempotencyKey: 'p:ref-mismatch',
        payloadHash: 'hash-mismatch',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Refund,
        money: Money.from({ amount: '35.00', currency: 'BRL' }), // Different amount!
      });

      const result = processor.process({
        wallet,
        transaction: refundTx,
        referenceTransaction: betTx,
      });

      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.AmountMismatch);
    });

    it('should reject duplicate REFUND on same reference', () => {
      const refundTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'ref-dup',
        referenceExternalTransactionId: 'bet-orig',
        idempotencyKey: 'p:ref-dup',
        payloadHash: 'hash-dup',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Refund,
        money: Money.from({ amount: '40.00', currency: 'BRL' }),
      });

      const result = processor.process({
        wallet,
        transaction: refundTx,
        referenceTransaction: betTx,
        hasPriorRefund: true,
      });

      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.AlreadyRefunded);
    });
  });

  describe('ROLLBACK operations', () => {
    it('should rollback WIN by debiting wallet, but reject with ROLLBACK_WOULD_CAUSE_NEGATIVE_BALANCE if balance is insufficient', () => {
      // 1. Process a WIN of 50.00 BRL (balance becomes 150.00)
      const winTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'win-to-roll',
        idempotencyKey: 'p:win-to-roll',
        payloadHash: 'hash-win-to-roll',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Win,
        money: Money.from({ amount: '50.00', currency: 'BRL' }),
      });
      processor.process({ wallet, transaction: winTx });
      expect(wallet.balance.toString()).toBe('150.00');

      // 2. Spend the money with a BET of 130.00 (balance becomes 20.00)
      const betTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'bet-spend',
        idempotencyKey: 'p:bet-spend',
        payloadHash: 'hash-bet-spend',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Bet,
        money: Money.from({ amount: '130.00', currency: 'BRL' }),
      });
      processor.process({ wallet, transaction: betTx });
      expect(wallet.balance.toString()).toBe('20.00');

      // 3. Rollback of WIN (which requires debiting 50.00, but balance is only 20.00)
      const rollbackTx = WagerTransaction.create({
        providerId: 'provider-a',
        externalTransactionId: 'roll-win',
        referenceExternalTransactionId: 'win-to-roll',
        idempotencyKey: 'p:roll-win',
        payloadHash: 'hash-roll-win',
        walletId: wallet.id,
        playerId: wallet.playerId,
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Rollback,
        money: Money.from({ amount: '50.00', currency: 'BRL' }),
      });

      const result = processor.process({
        wallet,
        transaction: rollbackTx,
        referenceTransaction: winTx,
      });

      expect(result.status).toBe(WagerTransactionStatus.Rejected);
      expect(result.failureCode).toBe(FailureCode.RollbackWouldCauseNegativeBalance);
      expect(wallet.balance.toString()).toBe('20.00'); // Remains untouched!
    });
  });
});

