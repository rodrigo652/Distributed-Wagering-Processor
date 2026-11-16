import {
  Controller,
  Post,
  Get,
  Body,
  Headers,
  Param,
  Res,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { EntityManager } from '@mikro-orm/postgresql';
import { ProcessWagerUseCase } from '../../application/use-cases/process-wager.use-case';
import { MoneyProps } from '../../domain/money/money.props';
import { WagerTransactionKind } from '../../domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../domain/wager-transaction/wager-transaction-status.enum';
import { WagerTransactionEntity } from '../../infrastructure/persistence/entities/wager-transaction.entity';
import { TransactionNotFoundException } from '../../application/exceptions/application-exceptions';

export interface SubmitTransactionRequest {
  providerId: string;
  externalTransactionId: string;
  playerId: string;
  walletId: string;
  roundId: string;
  gameId: string;
  kind: WagerTransactionKind;
  money: MoneyProps;
  referenceExternalTransactionId?: string;
}

@Controller()
export class WageringController {
  constructor(
    private readonly processWagerUseCase: ProcessWagerUseCase,
    private readonly em: EntityManager,
  ) {}

  @Post('wagering/transactions')
  async submitTransaction(
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Headers('x-correlation-id') correlationIdHeader: string | undefined,
    @Body() body: SubmitTransactionRequest,
    @Res() res: Response,
  ) {
    if (!idempotencyKeyHeader || idempotencyKeyHeader.trim().length === 0) {
      throw new BadRequestException("Header 'Idempotency-Key' is required");
    }

    if (!body || !body.providerId || !body.externalTransactionId || !body.walletId || !body.kind || !body.money) {
      throw new BadRequestException('Missing required transaction fields');
    }

    const result = await this.processWagerUseCase.execute({
      providerId: body.providerId,
      externalTransactionId: body.externalTransactionId,
      idempotencyKey: idempotencyKeyHeader.trim(),
      playerId: body.playerId,
      walletId: body.walletId,
      roundId: body.roundId,
      gameId: body.gameId,
      kind: body.kind,
      money: body.money,
      referenceExternalTransactionId: body.referenceExternalTransactionId,
      correlationId: correlationIdHeader ?? idempotencyKeyHeader,
    });

    let statusCode = HttpStatus.OK;
    if (result.status === WagerTransactionStatus.PendingReference) {
      statusCode = HttpStatus.ACCEPTED;
    } else if (result.status === WagerTransactionStatus.Rejected) {
      statusCode = HttpStatus.UNPROCESSABLE_ENTITY;
    }

    return res.status(statusCode).json(result);
  }

  @Get('wagering/transactions/:transactionId')
  async getTransactionById(@Param('transactionId') transactionId: string) {
    const tx = await this.em.findOne(WagerTransactionEntity, { id: transactionId });
    if (!tx) {
      throw new TransactionNotFoundException(transactionId);
    }
    return tx;
  }

  @Get('providers/:providerId/wagering/transactions/:externalTransactionId')
  async getTransactionByProviderExternalId(
    @Param('providerId') providerId: string,
    @Param('externalTransactionId') externalTransactionId: string,
  ) {
    const tx = await this.em.findOne(WagerTransactionEntity, {
      providerId,
      externalTransactionId,
    });

    if (!tx) {
      throw new TransactionNotFoundException(`${providerId}:${externalTransactionId}`);
    }
    return tx;
  }
}

