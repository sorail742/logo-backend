import { Reflector } from '@nestjs/core';
import { LibraryController } from './library.controller';

describe('LibraryController cache', () => {
  it('modèles, icônes et polices en cache privé court', () => {
    const reflector = new Reflector();
    for (const method of ['templates', 'icons', 'fonts'] as const) {
      const headers = reflector.get('__headers__', LibraryController.prototype[method]) as
        | { name: string; value: string }[]
        | undefined;
      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, max-age=60' });
    }
  });
});
