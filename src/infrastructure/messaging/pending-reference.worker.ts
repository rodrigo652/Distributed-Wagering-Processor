import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { EntityManager, LockMode } from '@mikro-orm/postgresql';
import { WagerTransactionEntity } from '../persistence/entities/wager-transaction.entity';
import { WalletEntity } from '../persistence/entities/wallet.entity';
import { WalletLedgerEntryEntity } from '../persistence/entities/wallet-ledger-entry.entity';
import { OutboxMessageEntity } from '../persistence/entities/outbox-message.entity';
import { WagerTransactionStatus } from '../../domain/wager-transaction/wager-transaction-status.enum';
import { WagerTransactionKind } from '../../domain/wager-transaction/wager-transaction-kind.enum';
import { FailureCode } from '../../domain/wager-transaction/failure-code.enum';
import { WagerProcessorDomainService } from '../../domain/services/wager-processor.service';
import { WalletBalanceChanged } from '../../domain/events/wallet-balance-changed.event';
import { WagerTransactionProcessed } from '../../domain/events/wager-transaction-processed.event';
import { WagerTransactionRejected } from '../../domain/events/wager-transaction-rejected.event';
import { OutboxMessage } from '../../domain/messaging/outbox-message';
import { IntegrationEvent } from '../../domain/events/integration-event.base';

@Injectable()
export class PendingReferenceWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PendingReferenceWorker.name);
  private isRunning = false;
  private intervalHandle?: NodeJS.Timeout;
  private readonly domainProcessor = new WagerProcessorDomainService();
  private readonly ttlMs = 5 * 60 * 1000; // 5 minutos de TTL para aguardar a referência

  constructor(private readonly em: EntityManager) {}

  onModuleInit() {
    this.isRunning = true;
    this.intervalHandle = setInterval(async () => {
      if (!this.isRunning) return;
      await this.reprocessPendingReferences();
    }, 3000);
  }

  onModuleDestroy() {
    this.isRunning = false;
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
    }
  }

  async reprocessPendingReferences(): Promise<number> {
    const forkEm = this.em.fork();
    let processedCount = 0;

    try {
      const pendingTxs = await forkEm.find(
        WagerTransactionEntity,
        { status: WagerTransactionStatus.PendingReference },
        { limit: 20 }
      );

      for (const txEntity of pendingTxs) {
        await forkEm.transactional(async (em) => {
          const now = Date.now();
          const ageMs = now - txEntity.createdAt.getTime();

          // 1. Tentar encontrar a transação referenciada
          const refEntity = await em.findOne(WagerTransactionEntity, {
            providerId: txEntity.providerId,
            externalTransactionId: txEntity.referenceExternalTransactionId,
          });

          if (!refEntity) {
            // Referência ainda ausente
            if (ageMs > this.ttlMs) {
              // TTL esgotado: REJECT com REFERENCE_NOT_FOUND
              const domainTx = txEntity.toDomain();
              domainTx.reject(FailureCode.ReferenceNotFound);

              txEntity.status = domainTx.status;
              txEntity.failureCode = domainTx.failureCode;
              txEntity.processedAt = domainTx.processedAt;

              const rejectEvent = WagerTransactionRejected.from(domainTx, {
                correlationId: `retry-ttl-${domainTx.id}`,
              });
              em.persist(this.toOutboxEntity(rejectEvent));

              this.logger.warn(
                `[PENDING_REF_TTL_EXPIRED] Transaction ${txEntity.id} rejected due to missing reference ${txEntity.referenceExternalTransactionId}`
              );
              processedCount++;
            }
            return;
          }

          // 2. Referência encontrada! Bloquear carteira e reprocessar
          const walletEntity = await em.findOne(
            WalletEntity,
            { id: txEntity.walletId },
            { lockMode: LockMode.PESSIMISTIC_WRITE }
          );

          if (!walletEntity) return;

          const wallet = walletEntity.toDomain();
          const domainTx = txEntity.toDomain();
          const refDomain = refEntity.toDomain();

          const priorRefundCount = await em.count(WagerTransactionEntity, {
            referenceTransactionId: refEntity.id,
            kind: WagerTransactionKind.Refund,
            status: WagerTransactionStatus.Processed,
          });

          const priorRollbackCount = await em.count(WagerTransactionEntity, {
            referenceTransactionId: refEntity.id,
            kind: WagerTransactionKind.Rollback,
            status: WagerTransactionStatus.Processed,
          });

          const result = this.domainProcessor.process({
            wallet,
            transaction: domainTx,
            referenceTransaction: refDomain,
            hasPriorRefund: priorRefundCount > 0,
            hasPriorRollback: priorRollbackCount > 0,
          });

          if (result.ledgerEntry) {
            walletEntity.balanceAmount = wallet.balance.toString();
            walletEntity.version = wallet.version;
            walletEntity.updatedAt = wallet.updatedAt;

            const ledgerEntity = WalletLedgerEntryEntity.fromDomain(result.ledgerEntry);
            em.persist(ledgerEntity);

            const balanceEvent = WalletBalanceChanged.from(wallet, result.ledgerEntry, {
              correlationId: `reprocessed-${domainTx.id}`,
            });
            em.persist(this.toOutboxEntity(balanceEvent));
          }

          txEntity.status = domainTx.status;
          txEntity.failureCode = domainTx.failureCode;
          txEntity.processedAt = domainTx.processedAt;
          txEntity.referenceTransactionId = domainTx.referenceTransactionId;

          let outcomeEvent: IntegrationEvent<unknown>;
          const ctx = { correlationId: `reprocessed-${domainTx.id}` };

          if (domainTx.status === WagerTransactionStatus.Processed) {
            outcomeEvent = WagerTransactionProcessed.from(domainTx, wallet.balance.toJSON(), ctx);
          } else {
            outcomeEvent = WagerTransactionRejected.from(domainTx, ctx);
          }
          em.persist(this.toOutboxEntity(outcomeEvent));

          this.logger.log(
            `[PENDING_REF_RESOLVED] Transaction ${txEntity.id} resolved with status ${domainTx.status}`
          );
          processedCount++;
        });
      }
    } catch {
      // Ignora erro transitório no loop
    }

    return processedCount;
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

