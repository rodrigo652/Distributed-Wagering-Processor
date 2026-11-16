import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request, Response } from 'express';

@Injectable()
export class StructuredLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const start = Date.now();
    const correlationId =
      req.headers['x-correlation-id'] ||
      req.headers['idempotency-key'] ||
      'unknown-corr-id';

    const providerId = req.body?.providerId || req.params?.providerId;
    const walletId = req.body?.walletId || req.params?.walletId;

    return next.handle().pipe(
      tap({
        next: (responseBody) => {
          const durationMs = Date.now() - start;
          const transactionId = responseBody?.transactionId;

          // Structured log in JSON format (no sensitive data / full financial payload)
          this.logger.log(
            JSON.stringify({
              level: 'INFO',
              method: req.method,
              url: req.url,
              statusCode: res.statusCode,
              durationMs,
              correlationId,
              providerId,
              walletId,
              transactionId,
              timestamp: new Date().toISOString(),
            })
          );
        },
        error: (err) => {
          const durationMs = Date.now() - start;
          this.logger.warn(
            JSON.stringify({
              level: 'WARN',
              method: req.method,
              url: req.url,
              statusCode: err.status || 500,
              durationMs,
              correlationId,
              providerId,
              walletId,
              error: err.message,
              timestamp: new Date().toISOString(),
            })
          );
        },
      })
    );
  }
}

