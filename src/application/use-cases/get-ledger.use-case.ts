import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { LedgerQueryFilter, LedgerQueryResult } from '../dtos/ledger-query.dto';
import { WalletNotFoundException } from '../exceptions/application-exceptions';
import { WalletEntity } from '../../infrastructure/persistence/entities/wallet.entity';
import { WalletLedgerEntryEntity } from '../../infrastructure/persistence/entities/wallet-ledger-entry.entity';

@Injectable()
export class GetLedgerUseCase {
  constructor(private readonly em: EntityManager) {}

  async execute(filter: LedgerQueryFilter): Promise<LedgerQueryResult> {
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 100);

    // 1. Garantir que wallet existe
    const wallet = await this.em.findOne(WalletEntity, { id: filter.walletId });
    if (!wallet) {
      throw new WalletNotFoundException(filter.walletId);
    }

    const qb = this.em.createQueryBuilder(WalletLedgerEntryEntity, 'e');
    qb.where({ walletId: filter.walletId });

    if (filter.cursor) {
      try {
        const decoded = JSON.parse(Buffer.from(filter.cursor, 'base64url').toString('utf8'));
        const cursorDate = new Date(decoded.c);
        const cursorId = decoded.id;

        qb.andWhere('(e.createdAt < ? or (e.createdAt = ? and e.id < ?))', [
          cursorDate,
          cursorDate,
          cursorId,
        ]);
      } catch {
        // Ignora cursor malformado ou trata como início
      }
    }

    qb.orderBy({ createdAt: 'DESC', id: 'DESC' }).limit(limit + 1);

    const entries = await qb.getResultList();
    const hasNext = entries.length > limit;
    const items = hasNext ? entries.slice(0, limit) : entries;

    let nextCursor: string | undefined;
    if (hasNext && items.length > 0) {
      const last = items[items.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({ c: last.createdAt.toISOString(), id: last.id }),
        'utf8'
      ).toString('base64url');
    }

    return {
      items: items.map((e) => ({
        id: e.id,
        walletId: e.walletId,
        transactionId: e.transactionId,
        direction: e.direction,
        money: { amount: e.amount, currency: e.currency },
        balanceBefore: { amount: e.balanceBeforeAmount, currency: e.currency },
        balanceAfter: { amount: e.balanceAfterAmount, currency: e.currency },
        createdAt: e.createdAt.toISOString(),
      })),
      nextCursor,
    };
  }
}

