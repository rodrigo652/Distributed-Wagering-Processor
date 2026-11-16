import { MoneyProps } from '../../domain/money/money.props';
import { WagerTransactionKind } from '../../domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../domain/wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../../domain/wager-transaction/failure-code.enum';

export interface ProcessWagerCommand {
  providerId: string;
  externalTransactionId: string;
  idempotencyKey: string;
  playerId: string;
  walletId: string;
  roundId: string;
  gameId: string;
  kind: WagerTransactionKind;
  money: MoneyProps;
  referenceExternalTransactionId?: string;
  correlationId?: string;
  causationId?: string;
  inboxMessage?: {
    messageId: string;
    consumerName: string;
  };
}

export interface ProcessWagerResultDto {
  transactionId: string;
  status: WagerTransactionStatus;
  balance: MoneyProps;
  idempotentReplay: boolean;
  failureCode?: FailureCode;
}

