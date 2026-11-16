import { Injectable } from '@nestjs/common';

@Injectable()
export class MetricsService {
  private transactionsProcessed = 0;
  private transactionsRejected = 0;
  private transactionsPendingReference = 0;
  private duplicatesDetected = 0;
  private lockConflicts = 0;
  private retriesCount = 0;

  incrementTransaction(status: string) {
    if (status === 'PROCESSED') this.transactionsProcessed++;
    else if (status === 'REJECTED') this.transactionsRejected++;
    else if (status === 'PENDING_REFERENCE') this.transactionsPendingReference++;
  }

  incrementDuplicate() {
    this.duplicatesDetected++;
  }

  incrementLockConflict() {
    this.lockConflicts++;
  }

  incrementRetry() {
    this.retriesCount++;
  }

  getMetricsSummary() {
    return {
      transactions: {
        processed: this.transactionsProcessed,
        rejected: this.transactionsRejected,
        pendingReference: this.transactionsPendingReference,
      },
      duplicatesDetected: this.duplicatesDetected,
      lockConflicts: this.lockConflicts,
      retries: this.retriesCount,
      timestamp: new Date().toISOString(),
    };
  }
}

