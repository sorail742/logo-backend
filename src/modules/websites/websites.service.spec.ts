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

describe('contenu de site relu en base', () => {
  function service(site: unknown) {
    const prisma = {
      website: { findUnique: jest.fn().mockResolvedValue(site) },
      websiteMessage: { count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn(),
    };
    const render = { identity: jest.fn().mockResolvedValue(null) };
    const svc = new WebsitesService(prisma as never, {} as never, render as never, {} as never);
    return { svc, prisma, render };
  }

  it('lecture : contenu corrompu refusé proprement, rien renvoyé à l’éditeur', async () => {
    const { svc, render } = service({
      id: 'site-1',
      projectId: 'p1',
      slug: 'cafe',
      logoId: null,
      content: { sections: 'pas-une-liste' },
      media: [],
    });
    await expect(svc.get('p1')).rejects.toMatchObject({ status: 400 });
    expect(render.identity).not.toHaveBeenCalled();
  });

  it('suppression d’image : contenu corrompu refusé avant toute écriture', async () => {
    const { svc, prisma } = service({
      id: 'site-1',
      content: null,
      media: [{ id: 'media-1', storageKey: 'k' }],
    });
    await expect(svc.removeMedia('site-1', 'media-1')).rejects.toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
