import { Controller, Get, Res, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { EntityManager } from '@mikro-orm/postgresql';
import { SQSClient, ListQueuesCommand } from '@aws-sdk/client-sqs';
import { MetricsService } from '../../infrastructure/observability/metrics.service';

@Controller()
export class HealthController {
  private readonly sqsClient: SQSClient;

  constructor(
    private readonly em: EntityManager,
    private readonly metricsService: MetricsService,
  ) {
    this.sqsClient = new SQSClient({
      endpoint: process.env.SQS_ENDPOINT || 'http://localhost:4566',
      region: process.env.AWS_REGION || 'us-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
      },
    });
  }

  @Get('health/live')
  getLive() {
    return {
      status: 'UP',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health/ready')
  async getReady(@Res() res: Response) {
    let pgStatus = 'UP';
    let sqsStatus = 'UP';
    let isHealthy = true;

    try {
      await this.em.getConnection().execute('SELECT 1');
    } catch {
      pgStatus = 'DOWN';
      isHealthy = false;
    }

    try {
      await this.sqsClient.send(new ListQueuesCommand({ MaxResults: 1 }));
    } catch {
      sqsStatus = 'DOWN';
      isHealthy = false;
    }

    const httpStatus = isHealthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
    return res.status(httpStatus).json({
      status: isHealthy ? 'UP' : 'DOWN',
      checks: {
        postgres: pgStatus,
        sqs: sqsStatus,
      },
      timestamp: new Date().toISOString(),
    });
  }

  @Get('metrics')
  getMetrics() {
    return this.metricsService.getMetricsSummary();
  }
}

