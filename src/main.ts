import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { shouldExposeApiDocs } from './common/utils/api-docs.util';
import { applyHttpServerTimeouts } from './common/utils/http-server.util';
import {
  API_HELMET_OPTIONS,
  permissionsPolicyMiddleware,
} from './common/utils/security-headers.util';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService);

  app.useLogger(app.get(Logger));
  app.set('trust proxy', 1);
  app.use(helmet(API_HELMET_OPTIONS));
  app.use(permissionsPolicyMiddleware);
  app.use(cookieParser());
  // Import de logos (PNG jusqu'à 2 Mo en data URL, LOGO-07) et créations du Studio, dont les
  // images sont intégrées au document (14 Mo au plus, vérifié par le service).
  app.useBodyParser('json', { limit: '16mb' });
  app.enableCors({ origin: config.getOrThrow<string>('APP_URL'), credentials: true });
  app.enableShutdownHooks();
  // Keep-alive plus long que celui du proxy Render : pas de 502 sur
  // connexion réutilisée fermée par Node (voir http-server.util).
  applyHttpServerTimeouts(app.getHttpServer());

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  // Jamais de documentation Swagger en production : elle cartographierait l'API.
  if (shouldExposeApiDocs(config.get<string>('NODE_ENV'))) {
    const doc = new DocumentBuilder()
      .setTitle('Plateforme d’identité de marque — API')
      .setDescription(
        'Noms, logos, signatures et kits de marque. Erreurs au format application/problem+json.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, doc));
  }

  await app.listen(config.getOrThrow<number>('PORT'));
}

void bootstrap();
