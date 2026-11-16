import { randomUUID } from 'crypto';
import { Money } from '../money/money';
import { LedgerDirection } from './ledger-direction.enum';
import { CreateLedgerEntryProps, LedgerEntryState } from './wallet-ledger-entry.props';
import { UnbalancedLedgerEntryError } from './wallet-ledger-entry.errors';

export class WalletLedgerEntry {
  private constructor(
    public readonly id: string,
    public readonly walletId: string,
    public readonly transactionId: string,
    public readonly direction: LedgerDirection,
    public readonly money: Money,
    public readonly balanceBefore: Money,
    public readonly balanceAfter: Money,
    public readonly createdAt: Date,
  ) {}

  static create(props: CreateLedgerEntryProps): WalletLedgerEntry {
    if (!props.walletId || !props.transactionId || !props.direction || !props.money) {
      throw new UnbalancedLedgerEntryError('Missing required ledger fields');
    }

    if (props.money.isZero() || props.money.isNegative()) {
      throw new UnbalancedLedgerEntryError('Ledger entry amount must be strictly positive');
    }

    const entry = new WalletLedgerEntry(
      props.id ?? randomUUID(),
      props.walletId,
      props.transactionId,
      props.direction,
      props.money,
      props.balanceBefore,
      props.balanceAfter,
      props.createdAt ?? new Date(),
    );

    if (!entry.isBalanced()) {
      throw new UnbalancedLedgerEntryError(
        `Aritmetic mismatch: balanceBefore (${props.balanceBefore.toString()}) ` +
        `${props.direction === LedgerDirection.Credit ? '+' : '-'} ` +
        `money (${props.money.toString()}) !== balanceAfter (${props.balanceAfter.toString()})`
      );
    }

    return entry;
  }

  static rehydrate(state: LedgerEntryState): WalletLedgerEntry {
    return new WalletLedgerEntry(
      state.id,
      state.walletId,
      state.transactionId,
      state.direction,
      state.money,
      state.balanceBefore,
      state.balanceAfter,
      state.createdAt,
    );
  }

  isBalanced(): boolean {
    if (this.direction === LedgerDirection.Credit) {
      return this.balanceBefore.add(this.money).equals(this.balanceAfter);
    } else {
      return this.balanceBefore.subtract(this.money).equals(this.balanceAfter);
    }
  }
}

