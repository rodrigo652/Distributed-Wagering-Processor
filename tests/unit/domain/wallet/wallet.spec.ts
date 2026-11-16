import { describe, expect, it } from 'bun:test';
import { Money } from '../../../../src/domain/money/money';
import { CurrencyMismatchError } from '../../../../src/domain/money/money.errors';
import { Wallet } from '../../../../src/domain/wallet/wallet';
import { InsufficientBalanceError, InvalidWalletStateError } from '../../../../src/domain/wallet/wallet.errors';
import { LedgerDirection } from '../../../../src/domain/ledger/ledger-direction.enum';

describe('Wallet Aggregate Root', () => {
  it('should open a wallet with initial balance and create an opening ledger entry', () => {
    const initialBalance = Money.from({ amount: '100.00', currency: 'BRL' });
    const { wallet, ledgerEntry } = Wallet.open({
      playerId: 'player-1',
      initialBalance,
    });

    expect(wallet.id).toBeDefined();
    expect(wallet.playerId).toBe('player-1');
    expect(wallet.currency).toBe('BRL');
    expect(wallet.balance.toString()).toBe('100.00');
    expect(wallet.version).toBe(1);

    expect(ledgerEntry).toBeDefined();
    expect(ledgerEntry!.direction).toBe(LedgerDirection.Credit);
    expect(ledgerEntry!.balanceBefore.toString()).toBe('0.00');
    expect(ledgerEntry!.balanceAfter.toString()).toBe('100.00');
    expect(ledgerEntry!.isBalanced()).toBe(true);
  });

  it('should open a wallet with zero balance without ledger entry', () => {
    const zero = Money.zero('BRL');
    const { wallet, ledgerEntry } = Wallet.open({
      playerId: 'player-1',
      initialBalance: zero,
    });

    expect(wallet.balance.isZero()).toBe(true);
    expect(wallet.version).toBe(1);
    expect(ledgerEntry).toBeUndefined();
  });

  it('should debit funds and increment version', () => {
    const { wallet } = Wallet.open({
      playerId: 'player-1',
      initialBalance: Money.from({ amount: '100.00', currency: 'BRL' }),
    });

    const debitAmount = Money.from({ amount: '30.00', currency: 'BRL' });
    const { newBalance, ledgerEntry } = wallet.debit(debitAmount, 'tx-1');

    expect(newBalance.toString()).toBe('70.00');
    expect(wallet.balance.toString()).toBe('70.00');
    expect(wallet.version).toBe(2);

    expect(ledgerEntry.direction).toBe(LedgerDirection.Debit);
    expect(ledgerEntry.balanceBefore.toString()).toBe('100.00');
    expect(ledgerEntry.balanceAfter.toString()).toBe('70.00');
    expect(ledgerEntry.isBalanced()).toBe(true);
  });

  it('should throw InsufficientBalanceError and not change balance or version when debit exceeds balance', () => {
    const { wallet } = Wallet.open({
      playerId: 'player-1',
      initialBalance: Money.from({ amount: '50.00', currency: 'BRL' }),
    });

    const debitAmount = Money.from({ amount: '80.00', currency: 'BRL' });
    expect(() => wallet.debit(debitAmount, 'tx-fail')).toThrow(InsufficientBalanceError);

    expect(wallet.balance.toString()).toBe('50.00');
    expect(wallet.version).toBe(1);
  });

  it('should credit funds and increment version', () => {
    const { wallet } = Wallet.open({
      playerId: 'player-1',
      initialBalance: Money.from({ amount: '50.00', currency: 'BRL' }),
    });

    const creditAmount = Money.from({ amount: '25.50', currency: 'BRL' });
    const { newBalance, ledgerEntry } = wallet.credit(creditAmount, 'tx-win');

    expect(newBalance.toString()).toBe('75.50');
    expect(wallet.balance.toString()).toBe('75.50');
    expect(wallet.version).toBe(2);

    expect(ledgerEntry.direction).toBe(LedgerDirection.Credit);
    expect(ledgerEntry.balanceBefore.toString()).toBe('50.00');
    expect(ledgerEntry.balanceAfter.toString()).toBe('75.50');
    expect(ledgerEntry.isBalanced()).toBe(true);
  });

  it('should throw CurrencyMismatchError if debit or credit uses a different currency', () => {
    const { wallet } = Wallet.open({
      playerId: 'player-1',
      initialBalance: Money.from({ amount: '50.00', currency: 'BRL' }),
    });

    const usd = Money.from({ amount: '10.00', currency: 'USD' });
    expect(() => wallet.debit(usd, 'tx-curr')).toThrow(CurrencyMismatchError);
    expect(() => wallet.credit(usd, 'tx-curr')).toThrow(CurrencyMismatchError);
  });

  it('should reject zero or negative amounts in debit and credit', () => {
    const { wallet } = Wallet.open({
      playerId: 'player-1',
      initialBalance: Money.from({ amount: '50.00', currency: 'BRL' }),
    });

    expect(() => wallet.debit(Money.zero('BRL'), 'tx-z')).toThrow(InvalidWalletStateError);
    expect(() => wallet.credit(Money.zero('BRL'), 'tx-z')).toThrow(InvalidWalletStateError);
  });

  it('should rehydrate wallet without altering state', () => {
    const originalDate = new Date('2026-01-01T12:00:00Z');
    const rehydrated = Wallet.rehydrate({
      id: 'w-1',
      playerId: 'p-1',
      currency: 'BRL',
      balance: Money.from({ amount: '999.00', currency: 'BRL' }),
      version: 42,
      createdAt: originalDate,
      updatedAt: originalDate,
    });

    expect(rehydrated.id).toBe('w-1');
    expect(rehydrated.balance.toString()).toBe('999.00');
    expect(rehydrated.version).toBe(42);
    expect(rehydrated.createdAt).toEqual(originalDate);
  });
});

