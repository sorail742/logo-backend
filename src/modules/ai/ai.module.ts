import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiProvider } from './ai-provider';
import { GroqAiProvider } from './providers/groq.provider';
import { MockAiProvider } from './providers/mock.provider';

/** Choix du fournisseur actif par configuration (AI_PROVIDER). */
@Global()
@Module({
  providers: [
    MockAiProvider,
    GroqAiProvider,
    {
      provide: AiProvider,
      inject: [ConfigService, MockAiProvider, GroqAiProvider],
      useFactory: (
        config: ConfigService,
        mock: MockAiProvider,
        groq: GroqAiProvider,
      ): AiProvider => {
        switch (config.get<string>('AI_PROVIDER')) {
          case 'groq':
            return groq;
          case 'mock':
          default:
            return mock;
        }
      },
    },
  ],
  exports: [AiProvider],
})
export class AiModule {}
