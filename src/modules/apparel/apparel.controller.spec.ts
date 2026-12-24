import { Reflector } from '@nestjs/core';
import { ApparelController, PublicProofController } from './apparel.controller';

describe('ApparelController cache', () => {
  it('modèles et préréglages en cache privé court', () => {
    const reflector = new Reflector();
    for (const method of ['templates', 'template', 'rulePresets'] as const) {
      const headers = reflector.get('__headers__', ApparelController.prototype[method]) as
        | { name: string; value: string }[]
        | undefined;
      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, max-age=60' });
    }
  });
});

describe('PublicProofController', () => {
  it('lecture et approbation du BAT jamais en cache', () => {
    const reflector = new Reflector();
    for (const method of ['get', 'approve'] as const) {
      const headers = reflector.get('__headers__', PublicProofController.prototype[method]) as
        | { name: string; value: string }[]
        | undefined;
      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
    }
  });
});

describe('ApparelController écritures bornées', () => {
  it('chaque écriture est limitée et jamais en cache', () => {
    const reflector = new Reflector();
    const limites = {
      create: 20, update: 60, remove: 10, saveElements: 60, check: 30,
      importRoster: 10, saveRoster: 30, proof: 20, createPrintShop: 20, updatePrintShop: 30,
    } as const;
    for (const [method, limite] of Object.entries(limites)) {
      const handler = ApparelController.prototype[method as keyof typeof limites];
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(limite);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
      const headers = reflector.get('__headers__', handler) as { name: string; value: string }[];
      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
    }
  });
});
