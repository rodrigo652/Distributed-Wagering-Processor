import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { MikroORM } from '@mikro-orm/postgresql';
import { AppModule } from './app.module';
import { GlobalHttpExceptionFilter } from './presentation/filters/http-exception.filter';
import { StructuredLoggingInterceptor } from './presentation/interceptors/logging.interceptor';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  app.useGlobalFilters(new GlobalHttpExceptionFilter());
  app.useGlobalInterceptors(new StructuredLoggingInterceptor());
  app.enableShutdownHooks();

  // Executa migrations automaticamente se o banco estiver acessível
  try {
    const orm = app.get(MikroORM);
    await orm.migrator.up();
    logger.log('Database migrations applied successfully.');
  } catch (migErr: any) {
    logger.warn(`Auto-migration note: ${migErr.message}`);
  }

  const port = process.env.PORT || 3000;
  await app.listen(port);
  logger.log(`Distributed Wagering Processor is running on port ${port}`);
}

bootstrap().catch((err) => {
  console.error('Fatal bootstrap error:', err);
  process.exit(1);
});

