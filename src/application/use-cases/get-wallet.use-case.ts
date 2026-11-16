import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { WalletNotFoundException } from '../exceptions/application-exceptions';
import { WalletEntity } from '../../infrastructure/persistence/entities/wallet.entity';
import { MoneyProps } from '../../domain/money/money.props';

export interface GetWalletResult {
  id: string;
  playerId: string;
  balance: MoneyProps;
  version: number;
}

@Injectable()
export class GetWalletUseCase {
  constructor(private readonly em: EntityManager) {}

  async execute(walletId: string): Promise<GetWalletResult> {
    const wallet = await this.em.findOne(WalletEntity, { id: walletId });
    if (!wallet) {
      throw new WalletNotFoundException(walletId);
    }

    return {
      id: wallet.id,
      playerId: wallet.playerId,
      balance: {
        amount: wallet.balanceAmount,
        currency: wallet.currency,
      },
      version: wallet.version,
    };
  }
}

