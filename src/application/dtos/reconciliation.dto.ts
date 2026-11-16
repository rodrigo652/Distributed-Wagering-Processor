import { MoneyProps } from '../../domain/money/money.props';

export interface ReconciliationResultDto {
  walletId: string;
  storedBalance: MoneyProps;
  calculatedBalance: MoneyProps;
  difference: MoneyProps;
  consistent: boolean;
  checkedEntries: number;
}

