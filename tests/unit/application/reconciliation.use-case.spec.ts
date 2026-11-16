import { describe, expect, it, beforeEach } from 'bun:test';
import { ReconcileWalletUseCase } from '../../../src/application/use-cases/reconcile-wallet.use-case';
import { WalletNotFoundException } from '../../../src/application/exceptions/application-exceptions';
import { WalletEntity } from '../../../src/infrastructure/persistence/entities/wallet.entity';
import { WalletLedgerEntryEntity } from '../../../src/infrastructure/persistence/entities/wallet-ledger-entry.entity';
import { LedgerDirection } from '../../../src/domain/ledger/ledger-direction.enum';

describe('ReconcileWalletUseCase', () => {
  let useCase: ReconcileWalletUseCase;
  let mockEm: any;
  let walletEntity: WalletEntity;
  let ledgerEntries: WalletLedgerEntryEntity[];

  beforeEach(() => {
    walletEntity = new WalletEntity();
    walletEntity.id = 'w-rec-1';
    walletEntity.playerId = 'p-1';
    walletEntity.currency = 'BRL';
    walletEntity.balanceAmount = '975.00';

    ledgerEntries = [];

    mockEm = {
      findOne: async (cls: any, where: any) => {
        if (cls === WalletEntity && where.id === walletEntity.id) {
          return walletEntity;
        }
        return null;
      },
      find: async (cls: any, where: any) => {
        if (cls === WalletLedgerEntryEntity && where.walletId === walletEntity.id) {
          return ledgerEntries;
        }
        return [];
      },
    };

    useCase = new ReconcileWalletUseCase(mockEm);
  });

  it('should return consistent: true when ledger matches stored balance', async () => {
    // Opening credit: 1000.00
    const entry1 = new WalletLedgerEntryEntity();
    entry1.id = 'e-1';
    entry1.walletId = walletEntity.id;
    entry1.direction = LedgerDirection.Credit;
    entry1.amount = '1000.00';
    entry1.currency = 'BRL';

    // Bet debit: 25.00
    const entry2 = new WalletLedgerEntryEntity();
    entry2.id = 'e-2';
    entry2.walletId = walletEntity.id;
    entry2.direction = LedgerDirection.Debit;
    entry2.amount = '25.00';
    entry2.currency = 'BRL';

    ledgerEntries.push(entry1, entry2);

    const result = await useCase.execute(walletEntity.id);

    expect(result.consistent).toBe(true);
    expect(result.storedBalance.amount).toBe('975.00');
    expect(result.calculatedBalance.amount).toBe('975.00');
    expect(result.difference.amount).toBe('0.00');
    expect(result.checkedEntries).toBe(2);
  });

  it('should detect divergence without altering stored balance', async () => {
    // Only 1 entry of 500.00 credit (stored is 975.00 -> divergence!)
    const entry1 = new WalletLedgerEntryEntity();
    entry1.id = 'e-1';
    entry1.walletId = walletEntity.id;
    entry1.direction = LedgerDirection.Credit;
    entry1.amount = '500.00';
    entry1.currency = 'BRL';

    ledgerEntries.push(entry1);

    const result = await useCase.execute(walletEntity.id);

    expect(result.consistent).toBe(false);
    expect(result.storedBalance.amount).toBe('975.00');
    expect(result.calculatedBalance.amount).toBe('500.00');
    expect(result.difference.amount).toBe('475.00');
    expect(result.checkedEntries).toBe(1);
  });

  it('should throw WalletNotFoundException if wallet does not exist', async () => {
    expect(useCase.execute('unknown')).rejects.toThrow(WalletNotFoundException);
  });
});

