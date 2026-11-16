import { describe, expect, it, beforeEach } from 'bun:test';
import { ProcessWagerUseCase } from '../../../src/application/use-cases/process-wager.use-case';
import { IdempotencyConflictException, WalletNotFoundException } from '../../../src/application/exceptions/application-exceptions';
import { WagerTransactionKind } from '../../../src/domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../../src/domain/wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../../../src/domain/wager-transaction/failure-code.enum';
import { WalletEntity } from '../../../src/infrastructure/persistence/entities/wallet.entity';
import { WagerTransactionEntity } from '../../../src/infrastructure/persistence/entities/wager-transaction.entity';
import { WalletLedgerEntryEntity } from '../../../src/infrastructure/persistence/entities/wallet-ledger-entry.entity';
import { OutboxMessageEntity } from '../../../src/infrastructure/persistence/entities/outbox-message.entity';
import { InboxMessageEntity } from '../../../src/infrastructure/persistence/entities/inbox-message.entity';

describe('ProcessWagerUseCase (Application & Concurrency Unit)', () => {
  let useCase: ProcessWagerUseCase;
  let mockEm: any;
  let walletEntity: WalletEntity;
  let persistedEntities: any[];

  beforeEach(() => {
    persistedEntities = [];

    walletEntity = new WalletEntity();
    walletEntity.id = 'wallet-1';
    walletEntity.playerId = 'player-1';
    walletEntity.currency = 'BRL';
    walletEntity.balanceAmount = '100.00';
    walletEntity.version = 1;
    walletEntity.createdAt = new Date();
    walletEntity.updatedAt = new Date();

    const transactionsStore = new Map<string, WagerTransactionEntity>();

    mockEm = {
      findOne: async (entityClass: any, where: any) => {
        if (entityClass === WagerTransactionEntity) {
          if (where.idempotencyKey) {
            return transactionsStore.get(where.idempotencyKey) || null;
          }
          if (where.providerId && where.externalTransactionId) {
            for (const tx of transactionsStore.values()) {
              if (tx.providerId === where.providerId && tx.externalTransactionId === where.externalTransactionId) {
                return tx;
              }
            }
          }
          return null;
        }
        if (entityClass === WalletEntity) {
          return where.id === walletEntity.id ? walletEntity : null;
        }
        if (entityClass === InboxMessageEntity) {
          return null;
        }
        return null;
      },
      count: async () => 0,
      persist: (e: any) => {
        persistedEntities.push(e);
        if (e instanceof WagerTransactionEntity) {
          transactionsStore.set(e.idempotencyKey, e);
        }
      },
      flush: async () => {},
      transactional: async (fn: any) => fn(mockEm),
    };

    useCase = new ProcessWagerUseCase(mockEm);
  });

  it('should process a BET transaction atomically and enqueue outbox events', async () => {
    const result = await useCase.execute({
      providerId: 'prov-a',
      externalTransactionId: 'tx-1',
      idempotencyKey: 'prov-a:tx-1',
      playerId: 'player-1',
      walletId: 'wallet-1',
      roundId: 'round-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: { amount: '25.00', currency: 'BRL' },
    });

    expect(result.status).toBe(WagerTransactionStatus.Processed);
    expect(result.balance.amount).toBe('75.00');
    expect(result.idempotentReplay).toBe(false);
    expect(walletEntity.balanceAmount).toBe('75.00');
    expect(walletEntity.version).toBe(2);

    // Verify outbox messages were produced
    const outboxEvents = persistedEntities.filter((e) => e instanceof OutboxMessageEntity);
    expect(outboxEvents.length).toBe(2); // WalletBalanceChanged & WagerTransactionProcessed
  });

  it('should return identical response with idempotentReplay: true on replay', async () => {
    const cmd = {
      providerId: 'prov-a',
      externalTransactionId: 'tx-replay',
      idempotencyKey: 'prov-a:tx-replay',
      playerId: 'player-1',
      walletId: 'wallet-1',
      roundId: 'round-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: { amount: '20.00', currency: 'BRL' },
    };

    const first = await useCase.execute(cmd);
    expect(first.idempotentReplay).toBe(false);
    expect(first.balance.amount).toBe('80.00');

    // Replay exact same request
    const second = await useCase.execute(cmd);
    expect(second.idempotentReplay).toBe(true);
    expect(second.transactionId).toBe(first.transactionId);
    expect(second.status).toBe(WagerTransactionStatus.Processed);
    expect(walletEntity.version).toBe(2); // Did NOT increment again!
  });

  it('should throw IdempotencyConflictException when same key is sent with different payload', async () => {
    await useCase.execute({
      providerId: 'prov-a',
      externalTransactionId: 'tx-conflict',
      idempotencyKey: 'same-key',
      playerId: 'player-1',
      walletId: 'wallet-1',
      roundId: 'round-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: { amount: '10.00', currency: 'BRL' },
    });

    // Send same key with different amount (conflito!)
    expect(
      useCase.execute({
        providerId: 'prov-a',
        externalTransactionId: 'tx-conflict',
        idempotencyKey: 'same-key',
        playerId: 'player-1',
        walletId: 'wallet-1',
        roundId: 'round-1',
        gameId: 'game-1',
        kind: WagerTransactionKind.Bet,
        money: { amount: '99.00', currency: 'BRL' }, // Changed!
      })
    ).rejects.toThrow(IdempotencyConflictException);
  });

  it('should reject BET and persist failure when balance is insufficient', async () => {
    const result = await useCase.execute({
      providerId: 'prov-a',
      externalTransactionId: 'tx-over',
      idempotencyKey: 'prov-a:tx-over',
      playerId: 'player-1',
      walletId: 'wallet-1',
      roundId: 'round-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: { amount: '500.00', currency: 'BRL' },
    });

    expect(result.status).toBe(WagerTransactionStatus.Rejected);
    expect(result.failureCode).toBe(FailureCode.InsufficientFunds);
    expect(walletEntity.balanceAmount).toBe('100.00'); // untouched
    expect(walletEntity.version).toBe(1);

    const outboxEvents = persistedEntities.filter((e) => e instanceof OutboxMessageEntity);
    expect(outboxEvents.length).toBe(1); // WagerTransactionRejected
  });

  it('should throw WalletNotFoundException if wallet does not exist', async () => {
    expect(
      useCase.execute({
        providerId: 'prov-a',
        externalTransactionId: 'tx-none',
        idempotencyKey: 'k-none',
        playerId: 'player-1',
        walletId: 'unknown-wallet',
        roundId: 'r-1',
        gameId: 'g-1',
        kind: WagerTransactionKind.Bet,
        money: { amount: '10.00', currency: 'BRL' },
      })
    ).rejects.toThrow(WalletNotFoundException);
  });
});

