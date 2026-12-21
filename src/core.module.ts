import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { PrismaModule } from './common/prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { StorageModule } from './common/storage/storage.module';
import { maskSensitiveUrl } from './common/utils/log-url.util';
import { redisConnection } from './common/utils/redis-connection.util';
import { validateEnv } from './config/env';
import { AiModule } from './modules/ai/ai.module';
import { AuditModule } from './modules/audit/audit.module';
import { CreditsModule } from './modules/credits/credits.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { MailModule } from './modules/mail/mail.module';
import { ModerationModule } from './modules/moderation/moderation.module';
import { NotificationsModule } from './modules/notifications/notifications.module';

/** Socle partagé par l'API et les workers : configuration, logs, base, Redis, files, stockage, services transverses. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, cache: true }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: {
          level: config.get('NODE_ENV') === 'production' ? 'info' : 'debug',
          transport:
            config.get('NODE_ENV') === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
          // Ni jeton d'accès, ni cookie de session, ni mot de passe du kit
          // partagé (en-tête) dans les journaux ; l'URL journalisée garde sa
          // forme mais perd jetons publics et signatures de fichiers.
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-kit-password"]',
              'res.headers["set-cookie"]',
              'req.url',
            ],
            censor: (value: unknown, path: string[]) =>
              path.join('.') === 'req.url' && typeof value === 'string'
                ? maskSensitiveUrl(value)
                : '[Redacted]',
          },
          autoLogging: { ignore: (req) => req.url?.includes('/health') ?? false },
        },
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: redisConnection(config.getOrThrow<string>('REDIS_URL')),
      }),
    }),
    PrismaModule,
    RedisModule,
    StorageModule,
    AuditModule,
    CreditsModule,
    MailModule,
    AiModule,
    ModerationModule,
    NotificationsModule,
    JobsModule,
  ],
})
export class CoreModule {}
