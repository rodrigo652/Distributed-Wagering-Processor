import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import {
  SQSClient,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  Message,
} from '@aws-sdk/client-sqs';
import { ProcessWagerUseCase } from '../../application/use-cases/process-wager.use-case';
import { ProcessWagerCommand } from '../../application/dtos/process-wager.dto';

export interface SqsWagerMessagePayload {
  messageId: string;
  type: string;
  occurredAt: string;
  data: {
    providerId: string;
    externalTransactionId: string;
    idempotencyKey: string;
    playerId: string;
    walletId: string;
    roundId: string;
    gameId: string;
    kind: any;
    money: { amount: string; currency: string };
    referenceExternalTransactionId?: string;
  };
}

@Injectable()
export class SqsConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SqsConsumerService.name);
  private readonly sqsClient: SQSClient;
  private readonly queueUrl: string;
  private isRunning = false;
  private activeProcessingCount = 0;

  constructor(private readonly processWagerUseCase: ProcessWagerUseCase) {
    this.sqsClient = new SQSClient({
      endpoint: process.env.SQS_ENDPOINT || 'http://localhost:4566',
      region: process.env.AWS_REGION || 'us-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
      },
    });

    this.queueUrl =
      process.env.SQS_QUEUE_URL ||
      'http://localhost:4566/000000000000/wager-transactions.fifo';
  }

  onModuleInit() {
    this.isRunning = true;
    this.startPollingLoop().catch((err) =>
      this.logger.error(`Polling loop crashed: ${err.message}`, err.stack)
    );
  }

  async onModuleDestroy() {
    this.logger.log('SIGTERM/Shutdown received. Stopping SQS consumer loop...');
    this.isRunning = false;

    // Graceful shutdown: aguardar mensagens em andamento
    const maxWaitMs = 10000;
    const start = Date.now();
    while (this.activeProcessingCount > 0 && Date.now() - start < maxWaitMs) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    this.logger.log('SQS consumer stopped cleanly.');
  }

  private async startPollingLoop(): Promise<void> {
    while (this.isRunning) {
      try {
        const response = await this.sqsClient.send(
          new ReceiveMessageCommand({
            QueueUrl: this.queueUrl,
            MaxNumberOfMessages: 5,
            WaitTimeSeconds: 2,
            VisibilityTimeout: 30,
            AttributeNames: ['All'],
          })
        );

        if (response.Messages && response.Messages.length > 0) {
          await Promise.all(response.Messages.map((msg) => this.handleMessage(msg)));
        }
      } catch (error: any) {
        if (!this.isRunning) break;
        // Se a fila ainda não foi criada localmente ou erro de conexão, aguardar um pouco
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  private async handleMessage(msg: Message): Promise<void> {
    if (!msg.Body || !msg.ReceiptHandle) return;

    this.activeProcessingCount++;
    try {
      const payload: SqsWagerMessagePayload = JSON.parse(msg.Body);
      const data = payload.data;

      const command: ProcessWagerCommand = {
        providerId: data.providerId,
        externalTransactionId: data.externalTransactionId,
        idempotencyKey: data.idempotencyKey || `${data.providerId}:${data.externalTransactionId}`,
        playerId: data.playerId,
        walletId: data.walletId,
        roundId: data.roundId,
        gameId: data.gameId,
        kind: data.kind,
        money: data.money,
        referenceExternalTransactionId: data.referenceExternalTransactionId,
        correlationId: payload.messageId,
        inboxMessage: {
          consumerName: 'sqs-wager-consumer',
          messageId: payload.messageId || msg.MessageId || 'unknown-msg',
        },
      };

      // Executa o use case transacional
      await this.processWagerUseCase.execute(command);

      // Ack somente APÓS o commit bem-sucedido
      await this.sqsClient.send(
        new DeleteMessageCommand({
          QueueUrl: this.queueUrl,
          ReceiptHandle: msg.ReceiptHandle,
        })
      );
    } catch (err: any) {
      this.logger.warn(`Failed to process SQS message: ${err.message}`);
      // Deixa a mensagem na fila; após esgotar maxReceiveCount, o SQS encaminha para DLQ
    } finally {
      this.activeProcessingCount--;
    }
  }
}

