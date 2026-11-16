import { Injectable } from '@nestjs/common';
import { EntityManager, LockMode } from '@mikro-orm/postgresql';
import { ProcessWagerCommand, ProcessWagerResultDto } from '../dtos/process-wager.dto';
import { IdempotencyConflictException, WalletNotFoundException } from '../exceptions/application-exceptions';
import { CanonicalJsonHasher } from '../../domain/services/payload-hasher';
import { Money } from '../../domain/money/money';
import { WagerTransaction } from '../../domain/wager-transaction/wager-transaction';
import { WagerTransactionKind } from '../../domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../domain/wager-transaction/wager-transaction-status.enum';
import { WagerProcessorDomainService } from '../../domain/services/wager-processor.service';
import { WalletEntity } from '../../infrastructure/persistence/entities/wallet.entity';
import { WagerTransactionEntity } from '../../infrastructure/persistence/entities/wager-transaction.entity';
import { WalletLedgerEntryEntity } from '../../infrastructure/persistence/entities/wallet-ledger-entry.entity';
import { InboxMessageEntity } from '../../infrastructure/persistence/entities/inbox-message.entity';
import { OutboxMessageEntity } from '../../infrastructure/persistence/entities/outbox-message.entity';
import { IntegrationEvent } from '../../domain/events/integration-event.base';
import { OutboxMessage } from '../../domain/messaging/outbox-message';
import { WalletBalanceChanged } from '../../domain/events/wallet-balance-changed.event';
import { WagerTransactionProcessed } from '../../domain/events/wager-transaction-processed.event';
import { WagerTransactionRejected } from '../../domain/events/wager-transaction-rejected.event';
import { WagerTransactionPendingReference } from '../../domain/events/wager-transaction-pending-reference.event';

@Injectable()
export class ProcessWagerUseCase {
  private readonly domainProcessor = new WagerProcessorDomainService();

  constructor(private readonly em: EntityManager) {}

  async execute(cmd: ProcessWagerCommand): Promise<ProcessWagerResultDto> {
    // 1. Calcular hash canônico do subconjunto de negócio
    const canonicalBusinessPayload = {
      providerId: cmd.providerId,
      externalTransactionId: cmd.externalTransactionId,
      playerId: cmd.playerId,
      walletId: cmd.walletId,
      roundId: cmd.roundId,
      gameId: cmd.gameId,
      kind: cmd.kind,
      money: {
        amount: cmd.money.amount,
        currency: cmd.money.currency,
      },
      referenceExternalTransactionId: cmd.referenceExternalTransactionId ?? null,
    };
    const payloadHash = CanonicalJsonHasher.hash(canonicalBusinessPayload);

    // 2. Verificar idempotência persistente pré-transação
    const existingTx = await this.em.findOne(WagerTransactionEntity, {
      idempotencyKey: cmd.idempotencyKey,
    });

    if (existingTx) {
      if (existingTx.payloadHash === payloadHash) {
        // Replay idempotente legítimo
        const wallet = await this.em.findOne(WalletEntity, { id: cmd.walletId });
        return {
          transactionId: existingTx.id,
          status: existingTx.status,
          balance: {
            amount: wallet ? wallet.balanceAmount : existingTx.amount,
            currency: existingTx.currency,
          },
          idempotentReplay: true,
          failureCode: existingTx.failureCode,
        };
      } else {
        // Mesma idempotency key com payload divergente é conflito
        throw new IdempotencyConflictException(cmd.idempotencyKey);
      }
    }

    // 3. Execução transacional atômica com Lock pessimista por walletId
    return await this.em.transactional(async (em) => {
      // Re-verificar concorrência de idempotência sob transação
      const raceTx = await em.findOne(WagerTransactionEntity, {
        idempotencyKey: cmd.idempotencyKey,
      });
      if (raceTx) {
        if (raceTx.payloadHash === payloadHash) {
          const wallet = await em.findOne(WalletEntity, { id: cmd.walletId });
          return {
            transactionId: raceTx.id,
            status: raceTx.status,
            balance: {
              amount: wallet ? wallet.balanceAmount : raceTx.amount,
              currency: raceTx.currency,
            },
            idempotentReplay: true,
            failureCode: raceTx.failureCode,
          };
        }
        throw new IdempotencyConflictException(cmd.idempotencyKey);
      }

      // Se originado de SQS, controlar idempotência de Inbox
      let inboxEntity: InboxMessageEntity | null = null;
      if (cmd.inboxMessage) {
        const existingInbox = await em.findOne(InboxMessageEntity, {
          consumerName: cmd.inboxMessage.consumerName,
          messageId: cmd.inboxMessage.messageId,
        });

        if (existingInbox && existingInbox.processedAt) {
          // Já processada pelo consumidor
          const wallet = await em.findOne(WalletEntity, { id: cmd.walletId });
          return {
            transactionId: 'ALREADY_PROCESSED',
            status: WagerTransactionStatus.Processed,
            balance: {
              amount: wallet ? wallet.balanceAmount : '0.00',
              currency: cmd.money.currency,
            },
            idempotentReplay: true,
          };
        }

        if (!existingInbox) {
          inboxEntity = new InboxMessageEntity();
          inboxEntity.consumerName = cmd.inboxMessage.consumerName;
          inboxEntity.messageId = cmd.inboxMessage.messageId;
          inboxEntity.payloadHash = payloadHash;
          inboxEntity.receivedAt = new Date();
          em.persist(inboxEntity);
        } else {
          inboxEntity = existingInbox;
        }
      }

      // PESSIMISTIC WRITE LOCK NA CARTEIRA: garante isolamento absoluto entre instâncias concorrentes
      const walletEntity = await em.findOne(
        WalletEntity,
        { id: cmd.walletId },
        { lockMode: LockMode.PESSIMISTIC_WRITE }
      );

      if (!walletEntity) {
        throw new WalletNotFoundException(cmd.walletId);
      }

      const wallet = walletEntity.toDomain();
      const money = Money.from(cmd.money);

      // Criar transação de domínio
      const tx = WagerTransaction.create({
        providerId: cmd.providerId,
        externalTransactionId: cmd.externalTransactionId,
        idempotencyKey: cmd.idempotencyKey,
        payloadHash,
        walletId: cmd.walletId,
        playerId: cmd.playerId,
        roundId: cmd.roundId,
        gameId: cmd.gameId,
        kind: cmd.kind,
        money,
        referenceExternalTransactionId: cmd.referenceExternalTransactionId,
      });

      // Resolver referência quando aplicável
      let refDomain: WagerTransaction | undefined;
      let priorRefundCount = 0;
      let priorRollbackCount = 0;

      if (cmd.referenceExternalTransactionId) {
        const refEntity = await em.findOne(WagerTransactionEntity, {
          providerId: cmd.providerId,
          externalTransactionId: cmd.referenceExternalTransactionId,
        });

        if (refEntity) {
          refDomain = refEntity.toDomain();

          priorRefundCount = await em.count(WagerTransactionEntity, {
            referenceTransactionId: refEntity.id,
            kind: WagerTransactionKind.Refund,
            status: WagerTransactionStatus.Processed,
          });

          priorRollbackCount = await em.count(WagerTransactionEntity, {
            referenceTransactionId: refEntity.id,
            kind: WagerTransactionKind.Rollback,
            status: WagerTransactionStatus.Processed,
          });
        }
      }

      // Processar regra de negócio no domínio
      const result = this.domainProcessor.process({
        wallet,
        transaction: tx,
        referenceTransaction: refDomain,
        hasPriorRefund: priorRefundCount > 0,
        hasPriorRollback: priorRollbackCount > 0,
      });

      // Persistir alteração de saldo e ledger se gerado
      if (result.ledgerEntry) {
        walletEntity.balanceAmount = wallet.balance.toString();
        walletEntity.version = wallet.version;
        walletEntity.updatedAt = wallet.updatedAt;

        const ledgerEntity = WalletLedgerEntryEntity.fromDomain(result.ledgerEntry);
        em.persist(ledgerEntity);

        const balanceChangedEvent = WalletBalanceChanged.from(wallet, result.ledgerEntry, {
          correlationId: cmd.correlationId ?? tx.id,
          causationId: cmd.causationId,
        });
        em.persist(this.toOutboxEntity(balanceChangedEvent));
      }

      // Persistir transação financeira
      const txEntity = WagerTransactionEntity.fromDomain(tx);
      em.persist(txEntity);

      // Evento de integração da transação para Outbox
      let outcomeEvent: IntegrationEvent<unknown>;
      const ctx = {
        correlationId: cmd.correlationId ?? tx.id,
        causationId: cmd.causationId,
      };

      if (tx.status === WagerTransactionStatus.Processed) {
        outcomeEvent = WagerTransactionProcessed.from(tx, wallet.balance.toJSON(), ctx);
      } else if (tx.status === WagerTransactionStatus.Rejected) {
        outcomeEvent = WagerTransactionRejected.from(tx, ctx);
      } else {
        outcomeEvent = WagerTransactionPendingReference.from(tx, ctx);
      }
      em.persist(this.toOutboxEntity(outcomeEvent));

      // Se tiver inbox, marcar como concluído
      if (inboxEntity) {
        inboxEntity.processedAt = new Date();
      }

      await em.flush();

      return {
        transactionId: tx.id,
        status: tx.status,
        balance: wallet.balance.toJSON(),
        idempotentReplay: false,
        failureCode: tx.failureCode,
      };
    });
  }

  private toOutboxEntity(event: IntegrationEvent<unknown>): OutboxMessageEntity {
    const outbox = OutboxMessage.enqueue(event);
    const entity = new OutboxMessageEntity();
    entity.id = outbox.id;
    entity.aggregateId = outbox.aggregateId;
    entity.eventType = outbox.eventType;
    entity.payload = outbox.payload as Record<string, unknown>;
    entity.occurredAt = outbox.occurredAt;
    entity.attempts = outbox.attempts;
    entity.nextAttemptAt = outbox.nextAttemptAt;
    return entity;
  }
}

