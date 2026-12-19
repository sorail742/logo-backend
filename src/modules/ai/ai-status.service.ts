import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface AiStatus {
  /** Fournisseur actif selon AI_PROVIDER. */
  provider: 'groq' | 'mock';
  /** Texte (noms, logos, slogans) réellement branché : fournisseur groq + clé présente. */
  groq: { configured: boolean };
  /** Images réellement branchées : fournisseur groq + compte et jeton Cloudflare présents. */
  cloudflare: { configured: boolean };
}

/**
 * Diagnostic IA sans secret : uniquement des booléens « configuré ou non »,
 * jamais une clé, un compte ni un jeton. Permet au front d'expliquer le
 * badge « Démonstration » au lieu de laisser deviner.
 */
@Injectable()
export class AiStatusService {
  constructor(private readonly config: ConfigService) {}

  status(): AiStatus {
    const provider = this.config.get<string>('AI_PROVIDER') === 'groq' ? 'groq' : 'mock';
    const present = (key: string) => Boolean(this.config.get<string>(key)?.trim());
    return {
      provider,
      groq: { configured: provider === 'groq' && present('GROQ_API_KEY') },
      cloudflare: {
        configured:
          provider === 'groq' &&
          present('CLOUDFLARE_ACCOUNT_ID') &&
          present('CLOUDFLARE_API_TOKEN'),
      },
    };
  }
}
