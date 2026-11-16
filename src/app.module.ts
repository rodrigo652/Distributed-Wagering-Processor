import { Module } from '@nestjs/common';
import { DatabaseModule } from './infrastructure/database/database.module';
import { WalletsController } from './presentation/controllers/wallets.controller';
import { WageringController } from './presentation/controllers/wagering.controller';
import { HealthController } from './presentation/controllers/health.controller';
import { OpenWalletUseCase } from './application/use-cases/open-wallet.use-case';
import { GetWalletUseCase } from './application/use-cases/get-wallet.use-case';
import { GetLedgerUseCase } from './application/use-cases/get-ledger.use-case';
import { ReconcileWalletUseCase } from './application/use-cases/reconcile-wallet.use-case';
import { ProcessWagerUseCase } from './application/use-cases/process-wager.use-case';
import { SqsConsumerService } from './infrastructure/messaging/sqs-consumer.service';
import { OutboxPublisherWorker } from './infrastructure/messaging/outbox-publisher.worker';
import { PendingReferenceWorker } from './infrastructure/messaging/pending-reference.worker';
import { MetricsService } from './infrastructure/observability/metrics.service';

@Module({
  imports: [DatabaseModule],
  controllers: [WalletsController, WageringController, HealthController],
  providers: [
    OpenWalletUseCase,
    GetWalletUseCase,
    GetLedgerUseCase,
    ReconcileWalletUseCase,
    ProcessWagerUseCase,
    MetricsService,
    SqsConsumerService,
    OutboxPublisherWorker,
    PendingReferenceWorker,
  ],
})
export class AppModule {}

