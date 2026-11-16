import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { OpenWalletCommand, OpenWalletResult } from '../dtos/open-wallet.dto';
import { WalletAlreadyExistsException } from '../exceptions/application-exceptions';
import { Wallet } from '../../domain/wallet/wallet';
import { Money } from '../../domain/money/money';
import { WalletEntity } from '../../infrastructure/persistence/entities/wallet.entity';
import { WalletLedgerEntryEntity } from '../../infrastructure/persistence/entities/wallet-ledger-entry.entity';
import { WagerTransactionEntity } from '../../infrastructure/persistence/entities/wager-transaction.entity';
import { OutboxMessageEntity } from '../../infrastructure/persistence/entities/outbox-message.entity';
import { WagerTransaction } from '../../domain/wager-transaction/wager-transaction';
import { WagerTransactionKind } from '../../domain/wager-transaction/wager-transaction-kind.enum';
import { OutboxMessage } from '../../domain/messaging/outbox-message';
import { WalletBalanceChanged } from '../../domain/events/wallet-balance-changed.event';

@Injectable()
export class OpenWalletUseCase {
  constructor(private readonly em: EntityManager) {}

  async execute(command: OpenWalletCommand): Promise<OpenWalletResult> {
    const money = Money.from(command.initialBalance);

    return await this.em.transactional(async (em) => {
      // 1. Verificar unicidade de (playerId, currency)
      const existing = await em.findOne(WalletEntity, {
        playerId: command.playerId,
        currency: money.currency,
      });

      if (existing) {
        throw new WalletAlreadyExistsException(command.playerId, money.currency);
      }

      // 2. Abrir a wallet no domínio
      const { wallet, ledgerEntry } = Wallet.open({
        playerId: command.playerId,
        initialBalance: money,
      });

      const walletEntity = WalletEntity.fromDomain(wallet);
      em.persist(walletEntity);

      // 3. Se saldo inicial for maior que zero, registrar transação interna OPENING e ledger
      if (ledgerEntry) {
        const openingTx = WagerTransaction.create({
          id: ledgerEntry.transactionId,
          providerId: 'INTERNAL',
          externalTransactionId: `opening-${wallet.id}`,
          idempotencyKey: `internal:opening:${wallet.id}`,
          payloadHash: 'INTERNAL_OPENING',
          walletId: wallet.id,
          playerId: wallet.playerId,
          roundId: 'INTERNAL_OPENING',
          gameId: 'INTERNAL_OPENING',
          kind: WagerTransactionKind.Opening,
          money: money,
        });
        openingTx.markProcessed(undefined, wallet.createdAt);

        const txEntity = WagerTransactionEntity.fromDomain(openingTx);
        const ledgerEntityRecord = WalletLedgerEntryEntity.fromDomain(ledgerEntry);

        em.persist(txEntity);
        em.persist(ledgerEntityRecord);

        // Publicar evento WalletBalanceChanged na outbox
        const event = WalletBalanceChanged.from(wallet, ledgerEntry, {
          correlationId: `opening-${wallet.id}`,
        });
        const outbox = OutboxMessage.enqueue(event);
        const outboxEntity = new OutboxMessageEntity();
        outboxEntity.id = outbox.id;
        outboxEntity.aggregateId = outbox.aggregateId;
        outboxEntity.eventType = outbox.eventType;
        outboxEntity.payload = outbox.payload as Record<string, unknown>;
        outboxEntity.occurredAt = outbox.occurredAt;
        outboxEntity.attempts = 0;
        outboxEntity.nextAttemptAt = outbox.nextAttemptAt;
        em.persist(outboxEntity);
      }

      await em.flush();

      return {
        id: wallet.id,
        playerId: wallet.playerId,
        balance: wallet.balance.toJSON(),
        version: wallet.version,
      };
    });
  }
}

