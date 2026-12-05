import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { BigIntSerializerInterceptor } from './common/interceptors/bigint-serializer.interceptor';
import { AllExceptionsFilter } from './common/logging/all-exceptions.filter';
import { createHttpRequestLoggerMiddleware } from './common/logging/http-request-logger.middleware';
import { apiNestLogger } from './common/logging/logging.module';
import { RequestContextInterceptor } from './common/logging/request-context.interceptor';
import { createApiRateLimitMiddleware } from './common/security/rate-limit.middleware';

async function bootstrap() {
  const biznexLogger = apiNestLogger.getLogger();
  const logger = new Logger('BiznexAPI');

  process.on('unhandledRejection', (reason) => {
    biznexLogger.fatal('Unhandled Promise Rejection in Biznex API', reason);
  });
  process.on('uncaughtException', (err) => {
    biznexLogger.fatal('Uncaught Exception in Biznex API', err);
    process.exit(1);
  });

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: apiNestLogger,
    rawBody: true,
  });
  app.useLogger(apiNestLogger);
  app.useBodyParser('json', {
    limit: '10mb',
    verify: (req: unknown, _res: unknown, buf: Buffer) => {
      (req as { rawBody?: Buffer }).rawBody = buf;
    },
  });
  app.useBodyParser('urlencoded', { limit: '10mb', extended: true });

  app.use(helmet());
  app.use(cookieParser());

  const origins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins,
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
  });

  app.use(createHttpRequestLoggerMiddleware(biznexLogger));
  app.use(createApiRateLimitMiddleware());

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalInterceptors(
    new RequestContextInterceptor(),
    new BigIntSerializerInterceptor(),
  );

  app.useGlobalFilters(new AllExceptionsFilter(biznexLogger));

  const swaggerEnabled =
    process.env.NODE_ENV !== 'production' ||
    process.env.ENABLE_SWAGGER === 'true';

  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Biznex ERP API')
      .setDescription(
        'Multi-Business E-Commerce, Offline POS & Manufacturing ERP REST API (Integer Poisha Accounting + Multi-Tenant RBAC)',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  logger.log(`Biznex ERP API listening on http://localhost:${port}/api/v1`);
  if (swaggerEnabled) {
    logger.log(`Swagger OpenAPI Docs available at http://localhost:${port}/api/docs`);
  }
}

bootstrap();
