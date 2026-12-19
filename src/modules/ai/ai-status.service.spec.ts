import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AiController } from './ai.controller';
import { AiStatusService } from './ai-status.service';

function service(values: Record<string, string | undefined>): AiStatusService {
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  return new AiStatusService(config);
}

describe('AiStatusService', () => {
  it('tout branché : booléens vrais, aucune valeur secrète dans la réponse', () => {
    const status = service({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'valeur-secrete-groq',
      CLOUDFLARE_ACCOUNT_ID: 'compte-secret',
      CLOUDFLARE_API_TOKEN: 'jeton-secret',
    }).status();
    expect(status).toEqual({
      provider: 'groq',
      groq: { configured: true },
      cloudflare: { configured: true },
    });
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('valeur');
  });

  it('clés Cloudflare absentes : images non configurées, texte configuré', () => {
    const status = service({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'x' }).status();
    expect(status.groq.configured).toBe(true);
    expect(status.cloudflare.configured).toBe(false);
  });

  it('fournisseur mock : rien n’est configuré même si des clés traînent', () => {
    const status = service({
      AI_PROVIDER: 'mock',
      GROQ_API_KEY: 'x',
      CLOUDFLARE_ACCOUNT_ID: 'y',
      CLOUDFLARE_API_TOKEN: 'z',
    }).status();
    expect(status).toEqual({
      provider: 'mock',
      groq: { configured: false },
      cloudflare: { configured: false },
    });
  });

  it('valeurs vides ou espaces : comptées comme absentes', () => {
    const status = service({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: '   ',
      CLOUDFLARE_ACCOUNT_ID: '',
      CLOUDFLARE_API_TOKEN: 'z',
    }).status();
    expect(status.groq.configured).toBe(false);
    expect(status.cloudflare.configured).toBe(false);
  });

  it('le contrôleur n’est pas public : la garde JWT globale s’applique', () => {
    const reflector = new Reflector();
    // Même clé que le décorateur @Public() du projet : absente ici = authentifié.
    expect(reflector.get('isPublic', AiController)).toBeUndefined();
    expect(reflector.get('isPublic', AiController.prototype.status)).toBeUndefined();
  });

  it('réponse jamais mise en cache : Cache-Control private, no-store', () => {
    const headers = Reflect.getMetadata('__headers__', AiController.prototype.status) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
