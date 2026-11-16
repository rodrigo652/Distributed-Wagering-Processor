import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response, Request } from 'express';
import { DomainError } from '../../domain/common/domain-error.base';
import {
  ApplicationException,
  IdempotencyConflictException,
  WalletNotFoundException,
  TransactionNotFoundException,
  WalletAlreadyExistsException,
} from '../../application/exceptions/application-exceptions';
import { InvalidMoneyAmountError, CurrencyMismatchError } from '../../domain/money/money.errors';
import { InsufficientBalanceError } from '../../domain/wallet/wallet.errors';
import { InvalidTransactionPayloadError } from '../../domain/wager-transaction/wager-transaction.errors';

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      code = 'HTTP_EXCEPTION';
      message = typeof res === 'string' ? res : (res as Record<string, unknown>).message as string || exception.message;
    } else if (exception instanceof WalletNotFoundException || exception instanceof TransactionNotFoundException) {
      status = HttpStatus.NOT_FOUND;
      code = exception.code;
      message = exception.message;
    } else if (exception instanceof WalletAlreadyExistsException || exception instanceof IdempotencyConflictException) {
      status = HttpStatus.CONFLICT;
      code = exception.code;
      message = exception.message;
    } else if (exception instanceof InsufficientBalanceError) {
      status = HttpStatus.UNPROCESSABLE_ENTITY;
      code = 'INSUFFICIENT_FUNDS';
      message = exception.message;
    } else if (
      exception instanceof InvalidMoneyAmountError ||
      exception instanceof CurrencyMismatchError ||
      exception instanceof InvalidTransactionPayloadError
    ) {
      status = HttpStatus.BAD_REQUEST;
      code = 'INVALID_PAYLOAD';
      message = exception.message;
    } else if (exception instanceof DomainError) {
      status = HttpStatus.UNPROCESSABLE_ENTITY;
      code = 'DOMAIN_ERROR';
      message = exception.message;
    } else if (exception instanceof ApplicationException) {
      status = exception.statusCode;
      code = exception.code;
      message = exception.message;
    } else if (exception instanceof Error) {
      message = exception.message;
      this.logger.error(`Unhandled error: ${exception.message}`, exception.stack);
    }

    response.status(status).json({
      statusCode: status,
      code,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}

