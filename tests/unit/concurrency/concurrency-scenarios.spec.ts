import { describe, expect, it, beforeEach } from 'bun:test';
import { ProcessWagerUseCase } from '../../../src/application/use-cases/process-wager.use-case';
import { WagerTransactionKind } from '../../../src/domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../../src/domain/wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../../../src/domain/wager-transaction/failure-code.enum';
import { WalletEntity } from '../../../src/infrastructure/persistence/entities/wallet.entity';
import { WagerTransactionEntity } from '../../../src/infrastructure/persistence/entities/wager-transaction.entity';
import { WalletLedgerEntryEntity } from '../../../src/infrastructure/persistence/entities/wallet-ledger-entry.entity';

describe('Concurrency & Race Condition Scenarios (Section 8 & 13)', () => {
  let useCase: ProcessWagerUseCase;
  let walletEntity: WalletEntity;
  let transactionsStore: Map<string, WagerTransactionEntity>;
  let ledgerEntries: WalletLedgerEntryEntity[];

  // Mutex que simula o SELECT ... FOR UPDATE de linha única no PostgreSQL por walletId
  let walletLock = Promise.resolve();

  beforeEach(() => {
    transactionsStore = new Map();
    ledgerEntries = [];

    walletEntity = new WalletEntity();
    walletEntity.id = 'w-concurrent-1';
    walletEntity.playerId = 'p-1';
    walletEntity.currency = 'BRL';
    walletEntity.balanceAmount = '100.00';
    walletEntity.version = 1;
    walletEntity.createdAt = new Date();
    walletEntity.updatedAt = new Date();

    const mockEm: any = {
      findOne: async (cls: any, where: any) => {
        if (cls === WagerTransactionEntity) {
          if (where.idempotencyKey) return transactionsStore.get(where.idempotencyKey) || null;
        }
        if (cls === WalletEntity) {
          return where.id === walletEntity.id ? walletEntity : null;
        }
        return null;
      },
      count: async () => 0,
      persist: (e: any) => {
        if (e instanceof WagerTransactionEntity) {
          transactionsStore.set(e.idempotencyKey, e);
        }
        if (e instanceof WalletLedgerEntryEntity) {
          ledgerEntries.push(e);
        }
      },
      flush: async () => {},
      // Simula lock pessimista transacional serializando o acesso à wallet
      transactional: async (fn: any) => {
        const currentLock = walletLock;
        let releaseLock: () => void = () => {};
        walletLock = new Promise<void>((resolve) => {
          releaseLock = resolve;
        });

        await currentLock;
        try {
          return await fn(mockEm);
        } finally {
          releaseLock();
        }
      },
    };

    useCase = new ProcessWagerUseCase(mockEm);
  });

  it('Section 8 Mandatory Scenario: Two simultaneous 80.00 BRL bets on 100.00 BRL wallet', async () => {
    // Duas requisições enviadas ao mesmo tempo
    const bet1Promise = useCase.execute({
      providerId: 'prov-a',
      externalTransactionId: 'bet-sim-1',
      idempotencyKey: 'prov-a:bet-sim-1',
      playerId: walletEntity.playerId,
      walletId: walletEntity.id,
      roundId: 'round-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: { amount: '80.00', currency: 'BRL' },
    });

    const bet2Promise = useCase.execute({
      providerId: 'prov-a',
      externalTransactionId: 'bet-sim-2',
      idempotencyKey: 'prov-a:bet-sim-2',
      playerId: walletEntity.playerId,
      walletId: walletEntity.id,
      roundId: 'round-1',
      gameId: 'game-1',
      kind: WagerTransactionKind.Bet,
      money: { amount: '80.00', currency: 'BRL' },
    });

    const [res1, res2] = await Promise.all([bet1Promise, bet2Promise]);

    const results = [res1, res2];
    const processed = results.find((r) => r.status === WagerTransactionStatus.Processed);
    const rejected = results.find((r) => r.status === WagerTransactionStatus.Rejected);

    // 1. Exatamente uma aposta PROCESSED
    expect(processed).toBeDefined();

    // 2. A outra REJECTED por saldo insuficiente
    expect(rejected).toBeDefined();
    expect(rejected!.failureCode).toBe(FailureCode.InsufficientFunds);

    // 3. Saldo final exato de 20.00 BRL
    expect(walletEntity.balanceAmount).toBe('20.00');

    // 4. Exatamente um lançamento de débito no ledger
    expect(ledgerEntries.length).toBe(1);
    expect(ledgerEntries[0].amount).toBe('80.00');
  });

  it('Section 13 Scenario: Exactly 50 parallel requests with the same idempotency key', async () => {
    const cmd = {
      providerId: 'prov-a',
      externalTransactionId: 'bet-storm-1',
      idempotencyKey: 'storm-key-50',
      playerId: walletEntity.playerId,
      walletId: walletEntity.id,
      roundId: 'round-storm',
      gameId: 'game-storm',
      kind: WagerTransactionKind.Bet,
      money: { amount: '10.00', currency: 'BRL' },
    };

    // Dispara 50 chamadas em paralelo
    const promises = Array.from({ length: 50 }, () => useCase.execute(cmd));
    const results = await Promise.all(promises);

    // Todos retornam sucesso
    expect(results.length).toBe(50);
    results.forEach((r) => expect(r.status).toBe(WagerTransactionStatus.Processed));

    // Exatamente uma é a execução real (idempotentReplay: false)
    const initialExecs = results.filter((r) => !r.idempotentReplay);
    expect(initialExecs.length).toBe(1);

    // As outras 49 são replays idempotentes
    const replays = results.filter((r) => r.idempotentReplay);
    expect(replays.length).toBe(49);

    // Débito debitou apenas 10.00 BRL (saldo final 90.00 BRL)
    expect(walletEntity.balanceAmount).toBe('90.00');
    expect(ledgerEntries.length).toBe(1);
  });
});

