import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { WorkspaceGuard } from './common/guards/workspace.guard';
import { CoreModule } from './core.module';
import { AdminModule } from './modules/admin/admin.module';
import { ApparelModule } from './modules/apparel/apparel.module';
import { AuthModule } from './modules/auth/auth.module';
import { BillingModule } from './modules/billing/billing.module';
import { BrandKitsModule } from './modules/brand-kits/brand-kits.module';
import { CommentsModule } from './modules/comments/comments.module';
import { HealthModule } from './modules/health/health.module';
import { LibraryModule } from './modules/library/library.module';
import { LogosModule } from './modules/logos/logos.module';
import { GenerationRunnerModule } from './modules/jobs/generation-runner.module';
import { NamesModule } from './modules/names/names.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PlannerModule } from './modules/planner/planner.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { SignaturesModule } from './modules/signatures/signatures.module';
import { SlogansModule } from './modules/slogans/slogans.module';
import { StudioModule } from './modules/studio/studio.module';
import { UsersModule } from './modules/users/users.module';
import { WebsitesModule } from './modules/websites/websites.module';
import { WorkspacesModule } from './modules/workspaces/workspaces.module';

@Module({
  imports: [
    CoreModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: { expiresIn: config.getOrThrow<string>('JWT_ACCESS_TTL') as `${number}m` },
      }),
    }),
    // 60 requêtes par minute par client (§13.1) ; les routes d'authentification sont à 10.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 60 }]),
    HealthModule,
    AuthModule,
    UsersModule,
    WorkspacesModule,
    ProjectsModule,
    GenerationRunnerModule,
    NamesModule,
    LogosModule,
    SlogansModule,
    SignaturesModule,
    BrandKitsModule,
    CommentsModule,
    StudioModule,
    PlannerModule,
    LibraryModule,
    BillingModule,
    NotificationsModule,
    AdminModule,
    ApparelModule,
    WebsitesModule,
  ],
  providers: [
    // Ordre d'exécution : limitation de débit, authentification, rôle plateforme, rôle d'espace.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: WorkspaceGuard },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}
