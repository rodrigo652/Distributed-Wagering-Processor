import { MoneyProps } from '../../domain/money/money.props';
import { LedgerDirection } from '../../domain/ledger/ledger-direction.enum';

export interface LedgerQueryFilter {
  walletId: string;
  cursor?: string;
  limit?: number;
}

export interface LedgerEntryDto {
  id: string;
  walletId: string;
  transactionId: string;
  direction: LedgerDirection;
  money: MoneyProps;
  balanceBefore: MoneyProps;
  balanceAfter: MoneyProps;
  createdAt: string;
}

export interface LedgerQueryResult {
  items: LedgerEntryDto[];
  nextCursor?: string;
}

