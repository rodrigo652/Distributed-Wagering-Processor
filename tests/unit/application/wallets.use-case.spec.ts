import { describe, expect, it, beforeEach } from 'bun:test';
import { OpenWalletUseCase } from '../../../src/application/use-cases/open-wallet.use-case';
import { GetWalletUseCase } from '../../../src/application/use-cases/get-wallet.use-case';
import { GetLedgerUseCase } from '../../../src/application/use-cases/get-ledger.use-case';
import { WalletAlreadyExistsException, WalletNotFoundException } from '../../../src/application/exceptions/application-exceptions';
import { WalletEntity } from '../../../src/infrastructure/persistence/entities/wallet.entity';
import { WalletLedgerEntryEntity } from '../../../src/infrastructure/persistence/entities/wallet-ledger-entry.entity';
import { LedgerDirection } from '../../../src/domain/ledger/ledger-direction.enum';

describe('Wallets & Ledger Use Cases', () => {
  let openWalletUseCase: OpenWalletUseCase;
  let getWalletUseCase: GetWalletUseCase;
  let getLedgerUseCase: GetLedgerUseCase;
  let mockEm: any;
  let walletsStore: Map<string, WalletEntity>;

  beforeEach(() => {
    walletsStore = new Map();

    mockEm = {
      findOne: async (cls: any, where: any) => {
        if (cls === WalletEntity) {
          if (where.id) return walletsStore.get(where.id) || null;
          if (where.playerId && where.currency) {
            for (const w of walletsStore.values()) {
              if (w.playerId === where.playerId && w.currency === where.currency) return w;
            }
          }
        }
        return null;
      },
      persist: (e: any) => {
        if (e instanceof WalletEntity) {
          walletsStore.set(e.id, e);
        }
      },
      flush: async () => {},
      transactional: async (fn: any) => fn(mockEm),
      createQueryBuilder: () => {
        const qb: any = {
          where: () => qb,
          andWhere: () => qb,
          orderBy: () => qb,
          limit: () => qb,
          getResultList: async () => [
            {
              id: 'l-1',
              walletId: 'w-1',
              transactionId: 't-1',
              direction: LedgerDirection.Credit,
              amount: '100.00',
              currency: 'BRL',
              balanceBeforeAmount: '0.00',
              balanceAfterAmount: '100.00',
              createdAt: new Date(),
            },
          ],
        };
        return qb;
      },
    };

    openWalletUseCase = new OpenWalletUseCase(mockEm);
    getWalletUseCase = new GetWalletUseCase(mockEm);
    getLedgerUseCase = new GetLedgerUseCase(mockEm);
  });

  it('should open a wallet and allow querying it', async () => {
    const created = await openWalletUseCase.execute({
      playerId: 'player-xyz',
      initialBalance: { amount: '250.00', currency: 'BRL' },
    });

    expect(created.id).toBeDefined();
    expect(created.playerId).toBe('player-xyz');
    expect(created.balance.amount).toBe('250.00');

    const fetched = await getWalletUseCase.execute(created.id);
    expect(fetched.id).toBe(created.id);
    expect(fetched.balance.amount).toBe('250.00');
  });

  it('should throw WalletAlreadyExistsException on duplicate player + currency', async () => {
    await openWalletUseCase.execute({
      playerId: 'player-dup',
      initialBalance: { amount: '10.00', currency: 'BRL' },
    });

    expect(
      openWalletUseCase.execute({
        playerId: 'player-dup',
        initialBalance: { amount: '50.00', currency: 'BRL' },
      })
    ).rejects.toThrow(WalletAlreadyExistsException);
  });

  it('should query ledger entries with pagination', async () => {
    const wallet = await openWalletUseCase.execute({
      playerId: 'player-ledger',
      initialBalance: { amount: '100.00', currency: 'BRL' },
    });

    const ledger = await getLedgerUseCase.execute({ walletId: wallet.id });
    expect(ledger.items.length).toBe(1);
    expect(ledger.items[0].direction).toBe(LedgerDirection.Credit);
    expect(ledger.items[0].money.amount).toBe('100.00');
  });

  it('should throw WalletNotFoundException when querying non-existent wallet', async () => {
    expect(getWalletUseCase.execute('not-found')).rejects.toThrow(WalletNotFoundException);
    expect(getLedgerUseCase.execute({ walletId: 'not-found' })).rejects.toThrow(WalletNotFoundException);
  });
});
