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
