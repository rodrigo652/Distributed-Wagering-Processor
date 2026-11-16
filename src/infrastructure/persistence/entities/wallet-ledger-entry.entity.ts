import { Entity, PrimaryKey, Property, Index, Check } from '@mikro-orm/core';
import { WalletLedgerEntry } from '../../../domain/ledger/wallet-ledger-entry';
import { LedgerDirection } from '../../../domain/ledger/ledger-direction.enum';
import { Money } from '../../../domain/money/money';

@Entity({ tableName: 'wallet_ledger_entries' })
@Index({ properties: ['walletId', 'createdAt', 'id'], name: 'idx_ledger_wallet_created' })
@Check({ expression: 'amount > 0' })
@Check({ expression: 'balance_before_amount >= 0' })
@Check({ expression: 'balance_after_amount >= 0' })
export class WalletLedgerEntryEntity {
  @PrimaryKey({ type: 'uuid' })
  id!: string;

  @Property({ type: 'uuid' })
  walletId!: string;

  @Property({ type: 'uuid' })
  transactionId!: string;

  @Property({ type: 'string', length: 10 })
  direction!: LedgerDirection;

  @Property({ type: 'decimal', precision: 18, scale: 2 })
  amount!: string;

  @Property({ type: 'string', length: 3 })
  currency!: string;

  @Property({ type: 'decimal', precision: 18, scale: 2, name: 'balance_before_amount' })
  balanceBeforeAmount!: string;

  @Property({ type: 'decimal', precision: 18, scale: 2, name: 'balance_after_amount' })
  balanceAfterAmount!: string;

  @Property({ type: 'timestamptz' })
  createdAt: Date = new Date();

  toDomain(): WalletLedgerEntry {
    return WalletLedgerEntry.rehydrate({
      id: this.id,
      walletId: this.walletId,
      transactionId: this.transactionId,
      direction: this.direction,
      money: Money.from({ amount: this.amount, currency: this.currency }),
      balanceBefore: Money.from({ amount: this.balanceBeforeAmount, currency: this.currency }),
      balanceAfter: Money.from({ amount: this.balanceAfterAmount, currency: this.currency }),
      createdAt: this.createdAt,
    });
  }

  static fromDomain(entry: WalletLedgerEntry): WalletLedgerEntryEntity {
    const entity = new WalletLedgerEntryEntity();
    entity.id = entry.id;
    entity.walletId = entry.walletId;
    entity.transactionId = entry.transactionId;
    entity.direction = entry.direction;
    entity.amount = entry.money.toString();
    entity.currency = entry.money.currency;
    entity.balanceBeforeAmount = entry.balanceBefore.toString();
    entity.balanceAfterAmount = entry.balanceAfter.toString();
    entity.createdAt = entry.createdAt;
    return entity;
  }
}

