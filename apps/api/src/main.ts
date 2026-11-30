import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { BigIntSerializerInterceptor } from './common/interceptors/bigint-serializer.interceptor';

async function bootstrap() {
  const logger = new Logger('BiznexAPI');
  const app = await NestFactory.create(AppModule);

  app.use(helmet());
  app.use(cookieParser());

  const origins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins,
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalInterceptors(new BigIntSerializerInterceptor());

  // OpenAPI / Swagger — ready for Web client & future Flutter / React Native Android APK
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

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  logger.log(`Biznex ERP API listening on http://localhost:${port}/api/v1`);
  logger.log(`Swagger OpenAPI Docs available at http://localhost:${port}/api/docs`);
}

bootstrap();
