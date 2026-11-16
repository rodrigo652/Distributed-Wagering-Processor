import { Money } from '../money/money';
import { Wallet } from '../wallet/wallet';
import { WalletLedgerEntry } from '../ledger/wallet-ledger-entry';
import { LedgerDirection } from '../ledger/ledger-direction.enum';
import { WagerTransaction } from '../wager-transaction/wager-transaction';
import { WagerTransactionKind } from '../wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../wager-transaction/failure-code.enum';

export interface ProcessWagerContext {
  wallet: Wallet;
  transaction: WagerTransaction;
  referenceTransaction?: WagerTransaction;
  hasPriorRefund?: boolean;
  hasPriorRollback?: boolean;
}

export interface ProcessWagerResult {
  status: WagerTransactionStatus;
  balance: Money;
  ledgerEntry?: WalletLedgerEntry;
  failureCode?: FailureCode;
}

export class WagerProcessorDomainService {
  process(ctx: ProcessWagerContext): ProcessWagerResult {
    const { wallet, transaction: tx, referenceTransaction: ref } = ctx;

    // 1. Validar compatibilidade de moeda com a wallet
    if (tx.money.currency !== wallet.currency) {
      tx.reject(FailureCode.CurrencyMismatch);
      return {
        status: WagerTransactionStatus.Rejected,
        failureCode: FailureCode.CurrencyMismatch,
        balance: wallet.balance,
      };
    }

    // 2. Operações que exigem referência (REFUND e ROLLBACK)
    if (tx.requiresReference()) {
      if (!ref) {
        tx.markPendingReference();
        return {
          status: WagerTransactionStatus.PendingReference,
          balance: wallet.balance,
        };
      }

      // Referência deve estar PROCESSED
      if (ref.status !== WagerTransactionStatus.Processed) {
        tx.reject(FailureCode.InvalidReference);
        return {
          status: WagerTransactionStatus.Rejected,
          failureCode: FailureCode.InvalidReference,
          balance: wallet.balance,
        };
      }

      // Regra 2: Deve pertencer ao mesmo provider, player, wallet, moeda e rodada
      const matchesScope =
        ref.providerId === tx.providerId &&
        ref.playerId === tx.playerId &&
        ref.walletId === tx.walletId &&
        ref.money.currency === tx.money.currency &&
        ref.roundId === tx.roundId;

      if (!matchesScope) {
        tx.reject(FailureCode.InvalidReference);
        return {
          status: WagerTransactionStatus.Rejected,
          failureCode: FailureCode.InvalidReference,
          balance: wallet.balance,
        };
      }

      // Regra 5: O valor deve ser igual ao valor da referência
      if (!ref.money.equals(tx.money)) {
        tx.reject(FailureCode.AmountMismatch);
        return {
          status: WagerTransactionStatus.Rejected,
          failureCode: FailureCode.AmountMismatch,
          balance: wallet.balance,
        };
      }

      // Regra 3 & 4 para REFUND: Só referencia BET e não pode ser revertida duas vezes
      if (tx.kind === WagerTransactionKind.Refund) {
        if (ref.kind !== WagerTransactionKind.Bet) {
          tx.reject(FailureCode.InvalidReference);
          return {
            status: WagerTransactionStatus.Rejected,
            failureCode: FailureCode.InvalidReference,
            balance: wallet.balance,
          };
        }

        if (ctx.hasPriorRefund) {
          tx.reject(FailureCode.AlreadyRefunded);
          return {
            status: WagerTransactionStatus.Rejected,
            failureCode: FailureCode.AlreadyRefunded,
            balance: wallet.balance,
          };
        }
      }

      // Regra 3 & 4 para ROLLBACK: Referencia BET, WIN ou REFUND e não pode ser revertida duas vezes
      if (tx.kind === WagerTransactionKind.Rollback) {
        const allowedKinds = [
          WagerTransactionKind.Bet,
          WagerTransactionKind.Win,
          WagerTransactionKind.Refund,
        ];
        if (!allowedKinds.includes(ref.kind)) {
          tx.reject(FailureCode.InvalidReference);
          return {
            status: WagerTransactionStatus.Rejected,
            failureCode: FailureCode.InvalidReference,
            balance: wallet.balance,
          };
        }

        if (ctx.hasPriorRollback) {
          tx.reject(FailureCode.AlreadyRolledBack);
          return {
            status: WagerTransactionStatus.Rejected,
            failureCode: FailureCode.AlreadyRolledBack,
            balance: wallet.balance,
          };
        }
      }
    }

    // 3. Execução financeira de acordo com o kind
    switch (tx.kind) {
      case WagerTransactionKind.Bet: {
        if (wallet.balance.isLessThan(tx.money)) {
          tx.reject(FailureCode.InsufficientFunds);
          return {
            status: WagerTransactionStatus.Rejected,
            failureCode: FailureCode.InsufficientFunds,
            balance: wallet.balance,
          };
        }

        const { newBalance, ledgerEntry } = wallet.debit(tx.money, tx.id);
        tx.markProcessed();
        return {
          status: WagerTransactionStatus.Processed,
          balance: newBalance,
          ledgerEntry,
        };
      }

      case WagerTransactionKind.Win: {
        const { newBalance, ledgerEntry } = wallet.credit(tx.money, tx.id);
        tx.markProcessed(ref?.id);
        return {
          status: WagerTransactionStatus.Processed,
          balance: newBalance,
          ledgerEntry,
        };
      }

      case WagerTransactionKind.Loss: {
        // Regra: LOSS não altera saldo e não gera ledger
        tx.markProcessed(ref?.id);
        return {
          status: WagerTransactionStatus.Processed,
          balance: wallet.balance,
        };
      }

      case WagerTransactionKind.Refund: {
        // REFUND credita de volta o valor da BET
        const { newBalance, ledgerEntry } = wallet.credit(tx.money, tx.id);
        tx.markProcessed(ref!.id);
        return {
          status: WagerTransactionStatus.Processed,
          balance: newBalance,
          ledgerEntry,
        };
      }

      case WagerTransactionKind.Rollback: {
        const direction = tx.ledgerDirectionFor(ref);
        if (direction === LedgerDirection.Credit) {
          // Revertendo um débito (ex: BET)
          const { newBalance, ledgerEntry } = wallet.credit(tx.money, tx.id);
          tx.markProcessed(ref!.id);
          return {
            status: WagerTransactionStatus.Processed,
            balance: newBalance,
            ledgerEntry,
          };
        } else {
          // Revertendo um crédito (ex: WIN ou REFUND), necessita debitar
          // Regra 9: se causaria saldo negativo, rejeitar com RollbackWouldCauseNegativeBalance
          if (wallet.balance.isLessThan(tx.money)) {
            tx.reject(FailureCode.RollbackWouldCauseNegativeBalance);
            return {
              status: WagerTransactionStatus.Rejected,
              failureCode: FailureCode.RollbackWouldCauseNegativeBalance,
              balance: wallet.balance,
            };
          }

          const { newBalance, ledgerEntry } = wallet.debit(tx.money, tx.id);
          tx.markProcessed(ref!.id);
          return {
            status: WagerTransactionStatus.Processed,
            balance: newBalance,
            ledgerEntry,
          };
        }
      }

      default:
        tx.reject(FailureCode.InvalidPayload);
        return {
          status: WagerTransactionStatus.Rejected,
          failureCode: FailureCode.InvalidPayload,
          balance: wallet.balance,
        };
    }
  }
}

