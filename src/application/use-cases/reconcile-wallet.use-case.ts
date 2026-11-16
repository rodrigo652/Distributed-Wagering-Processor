import { Injectable, Logger } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { ReconciliationResultDto } from '../dtos/reconciliation.dto';
import { WalletNotFoundException } from '../exceptions/application-exceptions';
import { WalletEntity } from '../../infrastructure/persistence/entities/wallet.entity';
import { WalletLedgerEntryEntity } from '../../infrastructure/persistence/entities/wallet-ledger-entry.entity';
import { LedgerDirection } from '../../domain/ledger/ledger-direction.enum';
import { Money } from '../../domain/money/money';

@Injectable()
export class ReconcileWalletUseCase {
  private readonly logger = new Logger(ReconcileWalletUseCase.name);

  constructor(private readonly em: EntityManager) {}

  async execute(walletId: string): Promise<ReconciliationResultDto> {
    const wallet = await this.em.findOne(WalletEntity, { id: walletId });
    if (!wallet) {
      throw new WalletNotFoundException(walletId);
    }

    const currency = wallet.currency;
    const storedMoney = Money.from({ amount: wallet.balanceAmount, currency });

    // Buscar todos os lançamentos do ledger para a carteira
    const entries = await this.em.find(
      WalletLedgerEntryEntity,
      { walletId },
      { orderBy: { createdAt: 'ASC', id: 'ASC' } }
    );

    let calculatedMoney = Money.zero(currency);
    for (const entry of entries) {
      const entryMoney = Money.from({ amount: entry.amount, currency: entry.currency });
      if (entry.direction === LedgerDirection.Credit) {
        calculatedMoney = calculatedMoney.add(entryMoney);
      } else {
        calculatedMoney = calculatedMoney.subtract(entryMoney);
      }
    }

    const difference = storedMoney.subtract(calculatedMoney);
    const consistent = difference.isZero();

    if (!consistent) {
      this.logger.error(
        JSON.stringify({
          event: 'WALLET_RECONCILIATION_DIVERGENCE',
          walletId,
          storedBalance: storedMoney.toString(),
          calculatedBalance: calculatedMoney.toString(),
          difference: difference.toString(),
          checkedEntries: entries.length,
          timestamp: new Date().toISOString(),
        })
      );
    } else {
      this.logger.log(
        JSON.stringify({
          event: 'WALLET_RECONCILIATION_CONSISTENT',
          walletId,
          balance: storedMoney.toString(),
          checkedEntries: entries.length,
          timestamp: new Date().toISOString(),
        })
      );
    }

    return {
      walletId,
      storedBalance: storedMoney.toJSON(),
      calculatedBalance: calculatedMoney.toJSON(),
      difference: difference.toJSON(),
      consistent,
      checkedEntries: entries.length,
    };
  }
}

