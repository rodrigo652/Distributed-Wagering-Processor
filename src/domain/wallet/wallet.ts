import { randomUUID } from 'crypto';
import { Money } from '../money/money';
import { CurrencyMismatchError } from '../money/money.errors';
import { LedgerDirection } from '../ledger/ledger-direction.enum';
import { WalletLedgerEntry } from '../ledger/wallet-ledger-entry';
import { WalletState } from './wallet.state';
import { InsufficientBalanceError, InvalidWalletStateError } from './wallet.errors';

export interface OpenWalletProps {
  id?: string;
  playerId: string;
  initialBalance: Money;
  openingTransactionId?: string;
}

export interface WalletOperationResult {
  newBalance: Money;
  ledgerEntry: WalletLedgerEntry;
}

export class Wallet {
  private constructor(
    public readonly id: string,
    public readonly playerId: string,
    public readonly currency: string,
    private _balance: Money,
    private _version: number,
    public readonly createdAt: Date,
    private _updatedAt: Date,
  ) {}

  static open(props: OpenWalletProps): { wallet: Wallet; ledgerEntry?: WalletLedgerEntry } {
    if (!props.playerId || props.playerId.trim().length === 0) {
      throw new InvalidWalletStateError('PlayerId is required');
    }

    if (!props.initialBalance) {
      throw new InvalidWalletStateError('Initial balance is required');
    }

    const id = props.id ?? randomUUID();
    const now = new Date();
    const currency = props.initialBalance.currency;
    const version = 1;

    const wallet = new Wallet(
      id,
      props.playerId,
      currency,
      props.initialBalance,
      version,
      now,
      now,
    );

    let ledgerEntry: WalletLedgerEntry | undefined;
    if (props.initialBalance.isPositive()) {
      const openingTxId = props.openingTransactionId ?? randomUUID();
      ledgerEntry = WalletLedgerEntry.create({
        walletId: id,
        transactionId: openingTxId,
        direction: LedgerDirection.Credit,
        money: props.initialBalance,
        balanceBefore: Money.zero(currency),
        balanceAfter: props.initialBalance,
        createdAt: now,
      });
    }

    return { wallet, ledgerEntry };
  }

  static rehydrate(state: WalletState): Wallet {
    return new Wallet(
      state.id,
      state.playerId,
      state.currency,
      state.balance,
      state.version,
      state.createdAt,
      state.updatedAt,
    );
  }

  get balance(): Money {
    return this._balance;
  }

  get version(): number {
    return this._version;
  }

  get updatedAt(): Date {
    return this._updatedAt;
  }

  debit(money: Money, transactionId: string): WalletOperationResult {
    this.assertSameCurrency(money);

    if (money.isZero() || money.isNegative()) {
      throw new InvalidWalletStateError('Debit amount must be strictly positive');
    }

    if (this._balance.isLessThan(money)) {
      throw new InsufficientBalanceError(this.id, this._balance.toString(), money.toString());
    }

    const balanceBefore = this._balance;
    const balanceAfter = balanceBefore.subtract(money);

    const ledgerEntry = WalletLedgerEntry.create({
      walletId: this.id,
      transactionId,
      direction: LedgerDirection.Debit,
      money,
      balanceBefore,
      balanceAfter,
    });

    this._balance = balanceAfter;
    this._version++;
    this._updatedAt = new Date();

    return {
      newBalance: this._balance,
      ledgerEntry,
    };
  }

  credit(money: Money, transactionId: string): WalletOperationResult {
    this.assertSameCurrency(money);

    if (money.isZero() || money.isNegative()) {
      throw new InvalidWalletStateError('Credit amount must be strictly positive');
    }

    const balanceBefore = this._balance;
    const balanceAfter = balanceBefore.add(money);

    const ledgerEntry = WalletLedgerEntry.create({
      walletId: this.id,
      transactionId,
      direction: LedgerDirection.Credit,
      money,
      balanceBefore,
      balanceAfter,
    });

    this._balance = balanceAfter;
    this._version++;
    this._updatedAt = new Date();

    return {
      newBalance: this._balance,
      ledgerEntry,
    };
  }

  private assertSameCurrency(money: Money): void {
    if (!money || this.currency !== money.currency) {
      throw new CurrencyMismatchError(this.currency, money?.currency ?? 'undefined');
    }
  }
}

