import { UnauthorizedException } from '@nestjs/common';
import { BrandKitsService } from './brand-kits.service';

describe('kit public protégé par mot de passe', () => {
  function service() {
    const findUnique = jest.fn().mockResolvedValue({
      sharePasswordHash: 'empreinte-illisible',
      shareExpiresAt: null,
      project: { deletedAt: null },
    });
    const prisma = { brandKit: { findUnique } };
    return new BrandKitsService(prisma as never, {} as never, {} as never);
  }

  async function codeOf(promise: Promise<unknown>): Promise<string> {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(UnauthorizedException);
      return ((error as UnauthorizedException).getResponse() as { code: string }).code;
    }
    throw new Error('aucune erreur levée');
  }

  it('sans mot de passe : PASSWORD_REQUIRED', async () => {
    expect(await codeOf(service().publicKit('jeton', undefined))).toBe('PASSWORD_REQUIRED');
  });

  it('essai de plus de 100 caractères : PASSWORD_INVALID sans vérification', async () => {
    expect(await codeOf(service().publicKit('jeton', 'x'.repeat(101)))).toBe('PASSWORD_INVALID');
  });

  it('essai court incorrect : PASSWORD_INVALID', async () => {
    expect(await codeOf(service().publicKit('jeton', 'faux'))).toBe('PASSWORD_INVALID');
  });
});
