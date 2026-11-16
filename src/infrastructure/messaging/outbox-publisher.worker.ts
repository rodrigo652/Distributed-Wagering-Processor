import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { OutboxMessageEntity } from '../persistence/entities/outbox-message.entity';

@Injectable()
export class OutboxPublisherWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxPublisherWorker.name);
  private isRunning = false;
  private intervalHandle?: NodeJS.Timeout;

  constructor(private readonly em: EntityManager) {}

  onModuleInit() {
    this.isRunning = true;
    this.startLoop();
  }

  onModuleDestroy() {
    this.isRunning = false;
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
    }
  }

  private startLoop() {
    this.intervalHandle = setInterval(async () => {
      if (!this.isRunning) return;
      await this.publishPendingMessages();
    }, 1000);
  }

  async publishPendingMessages(): Promise<number> {
    const forkEm = this.em.fork();
    let publishedCount = 0;

    try {
      await forkEm.transactional(async (em) => {
        const now = new Date();

        // FOR UPDATE SKIP LOCKED: seguro com múltiplos workers/instâncias sem colisão nem deadlock!
        const qb = em.createQueryBuilder(OutboxMessageEntity, 'o');
        qb.where({ publishedAt: null })
          .andWhere('(o.next_attempt_at is null or o.next_attempt_at <= ?)', [now])
          .orderBy({ occurredAt: 'ASC' })
          .limit(20);

        // Executar com trava segura
        const knex = em.getKnex();
        const rawSql = qb.getKnexQuery().forUpdate().skipLocked().toString();
        const pending = await em.getConnection().execute<OutboxMessageEntity[]>(rawSql);

        for (const item of pending) {
          const raw = item as any;
          try {
            // Emissão de evento para logs estruturados / broker
            this.logger.log(
              `[OUTBOX_DISPATCH] Event '${raw.event_type || raw.eventType}' (id: ${raw.id}, aggregate: ${raw.aggregate_id || raw.aggregateId}) published.`
            );

            await em.nativeUpdate(
              OutboxMessageEntity,
              { id: raw.id },
              { publishedAt: new Date() }
            );

            publishedCount++;
          } catch (pubErr: any) {
            this.logger.warn(`Failed to dispatch event ${raw.id}: ${pubErr.message}`);
            const attempts = (raw.attempts || 0) + 1;
            const backoffSeconds = Math.min(60, 2 * Math.pow(2, attempts - 1));
            const nextAttempt = new Date(Date.now() + backoffSeconds * 1000);

            await em.nativeUpdate(
              OutboxMessageEntity,
              { id: raw.id },
              { attempts, nextAttemptAt: nextAttempt }
            );
          }
        }
      });
    } catch {
      // Ignora falhas de conexão temporárias no loop
    }

    return publishedCount;
  }
}
