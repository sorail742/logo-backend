import { Reflector } from '@nestjs/core';
import { ApparelController } from './apparel.controller';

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
