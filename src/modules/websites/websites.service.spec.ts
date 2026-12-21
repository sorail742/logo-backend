import { NotFoundException } from '@nestjs/common';
import { WebsitesService } from './websites.service';

describe('page publique du site', () => {
  function service(found: unknown) {
    const findUnique = jest.fn().mockResolvedValue(found);
    const prisma = { website: { findUnique }, $executeRaw: jest.fn().mockResolvedValue(1) };
    const svc = new WebsitesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { svc, findUnique };
  }

  it('retrouve le site sous une adresse collée ou accentuée', async () => {
    const { svc, findUnique } = service({
      id: 'site-1',
      html: '<html>ok</html>',
      published: true,
      project: { deletedAt: null },
    });
    await expect(svc.publicHtml('  Café__Conakry ! ')).resolves.toBe('<html>ok</html>');
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { slug: 'cafe-conakry' } }),
    );
  });

  it('adresse faite de séparateurs : introuvable sans requête', async () => {
    const { svc, findUnique } = service(null);
    await expect(svc.publicHtml(' -- !! ')).rejects.toBeInstanceOf(NotFoundException);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
