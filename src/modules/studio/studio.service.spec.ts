import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MAX_STUDIO_VERSIONS, normalizeWebDomain, StudioService } from './studio.service';

// Faux Prisma en mémoire : assez fidèle pour les requêtes du service
// (filtres projet/corbeille, tri, skip/take, suppression par ids).
function makeService() {
  let seq = 0;
  const tick = () => new Date(1_700_000_000_000 + ++seq * 1000);
  type Row = Record<string, unknown> & { id: string; createdAt: Date; updatedAt?: Date };
  const designs = new Map<string, Row>();
  const versions: Row[] = [];
  const byDateDesc = (a: Row, b: Row) =>
    b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);

  const prisma = {
    studioDesign: {
      findUnique: async ({ where }: { where: { id?: string; webSlug?: string; webDomain?: string } }) =>
        where.webSlug
          ? ([...designs.values()].find((d) => d.webSlug === where.webSlug) ?? null)
          : where.webDomain
            ? ([...designs.values()].find((d) => d.webDomain === where.webDomain) ?? null)
            : (designs.get(where.id!) ?? null),
      findMany: async ({ where, take }: { where: Record<string, unknown>; take?: number }) =>
        [...designs.values()]
          .filter((d) => d.projectId === where.projectId)
          .filter((d) =>
            where.deletedAt === null
              ? !d.deletedAt
              : (where.deletedAt as { not: null })?.not === null
                ? !!d.deletedAt
                : true,
          )
          .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0))
          .slice(0, take ?? 200),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = {
          id: `design-${++seq}`,
          isFavorite: false,
          deletedAt: null,
          thumbnail: null,
          createdAt: tick(),
          updatedAt: tick(),
          ...data,
        };
        designs.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = designs.get(where.id)!;
        const patch = { ...data };
        const inc = patch.webViews as { increment?: number } | undefined;
        if (inc && typeof inc === 'object') patch.webViews = ((row.webViews as number) ?? 0) + (inc.increment ?? 0);
        Object.assign(row, patch, { updatedAt: tick() });
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; updatedAt?: Date; deletedAt?: null };
        data: Record<string, unknown>;
      }) => {
        const row = designs.get(where.id);
        if (!row || row.deletedAt) return { count: 0 };
        if (where.updatedAt && row.updatedAt?.getTime() !== where.updatedAt.getTime()) {
          return { count: 0 };
        }
        Object.assign(row, data, { updatedAt: tick() });
        return { count: 1 };
      },
    },
    studioDesignVersion: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        versions
          .filter((v) => v.designId === where.designId && (!where.id || v.id === where.id))
          .sort(byDateDesc)[0] ?? null,
      findMany: async ({
        where,
        skip = 0,
        take,
      }: {
        where: { designId: string };
        skip?: number;
        take?: number;
      }) =>
        versions
          .filter((v) => v.designId === where.designId)
          .sort(byDateDesc)
          .slice(skip, take === undefined ? undefined : skip + take),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: `version-${++seq}`, createdAt: tick(), ...data };
        versions.push(row);
        return row;
      },
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        for (let i = versions.length - 1; i >= 0; i--) {
          if (where.id.in.includes(versions[i].id)) versions.splice(i, 1);
        }
        return { count: where.id.in.length };
      },
    },
  };
  const enqueue = jest.fn(async (job: Record<string, unknown>) => ({ jobId: 'job-1', ...job }));
  const service = new StudioService(prisma as never, { enqueue } as never);
  return { service, designs, versions, enqueue };
}

const docNamed = (name: string, pages: Record<string, unknown>[] = [{}]) => ({
  version: 1,
  width: 1080,
  height: 1080,
  pages: pages.map((page, i) => ({
    id: `p${i + 1}`,
    name: i === 0 ? name : `Page ${i + 1}`,
    background: { type: 'solid', color: '#ffffff' },
    elements: [],
    ...page,
  })),
});

async function createDesign(service: StudioService, name = 'Affiche') {
  return service.create(
    { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
    { name, format: 'flyer-a4', doc: docNamed('v1') },
  );
}

describe('Studio — co-édition, sauvegarde sur version de base', () => {
  it('base à jour : sauvegarde acceptée, nouvelle version renvoyée', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    const saved = await service.update(design.id, {
      doc: docNamed('v2'),
      baseUpdatedAt: design.updatedAt.toISOString(),
    });
    expect(saved.updatedAt.getTime()).toBeGreaterThan(design.updatedAt.getTime());
    const fresh = await service.get(design.id);
    expect((fresh.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v2');
  });

  it('base dépassée : 409 sans écraser la version de l’autre membre', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    const base = design.updatedAt.toISOString();
    // Un autre membre enregistre d’abord, sur la même base.
    await service.update(design.id, { doc: docNamed('autre membre'), baseUpdatedAt: base });
    await expect(
      service.update(design.id, { doc: docNamed('écrasement'), baseUpdatedAt: base }),
    ).rejects.toBeInstanceOf(ConflictException);
    const fresh = await service.get(design.id);
    expect((fresh.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('autre membre');
  });

  it('sans base déclarée : sauvegarde inchangée (anciens clients)', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    await service.update(design.id, { doc: docNamed('v2') });
    await service.update(design.id, { doc: docNamed('v3') });
    const fresh = await service.get(design.id);
    expect((fresh.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v3');
  });
});

describe('Studio — historique des versions', () => {
  it('snapshot de l’ancien document à chaque sauvegarde qui le change', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    expect(await service.listVersions(design.id)).toEqual([]);

    await service.update(design.id, { doc: docNamed('v2') });
    await service.update(design.id, { doc: docNamed('v3') });
    const list = await service.listVersions(design.id);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ name: 'Affiche', pageCount: 1 });
    expect(list[0].createdAt).toBeInstanceOf(Date);
    // Le plus récent d'abord : v2 puis v1 (vérifié par restauration).
    const restored = await service.restoreVersion(design.id, list[0].id);
    expect((restored.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v2');
  });

  it('pas de snapshot si le document ne change pas (autosave, renommage)', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    await service.update(design.id, { doc: docNamed('v1') });
    await service.update(design.id, { name: 'Affiche renommée' });
    expect(await service.listVersions(design.id)).toEqual([]);
  });

  it('plafond de 20 instantanés : les plus anciens sont purgés', async () => {
    const { service, versions } = makeService();
    const design = await createDesign(service);
    for (let i = 2; i <= 30; i++) {
      await service.update(design.id, { doc: docNamed(`v${i}`) });
    }
    expect(versions).toHaveLength(MAX_STUDIO_VERSIONS);
    const list = await service.listVersions(design.id);
    expect(list).toHaveLength(MAX_STUDIO_VERSIONS);
    // Dernier instantané = v29 (état avant la sauvegarde v30), v1..v9 purgés.
    const restored = await service.restoreVersion(design.id, list[0].id);
    expect((restored.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v29');
  });

  it('restauration : l’état courant part d’abord dans l’historique', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    await service.update(design.id, { doc: docNamed('v2') });
    const [v1] = await service.listVersions(design.id);
    const restored = await service.restoreVersion(design.id, v1.id);
    expect((restored.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v1');
    // Historique : v2 (état avant restauration) puis v1.
    const list = await service.listVersions(design.id);
    expect(list).toHaveLength(2);
    const again = await service.restoreVersion(design.id, list[0].id);
    expect((again.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v2');
  });

  it('duplication d’une version : nouvelle création résumé, même projet', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    await service.update(design.id, { doc: docNamed('v2') });
    const [v1] = await service.listVersions(design.id);
    const copy = await service.duplicateVersion(design.id, v1.id, 'user-1');
    expect(copy).toMatchObject({
      name: 'Affiche (copie)',
      projectId: 'project-1',
      isFavorite: false,
      deletedAt: null,
    });
    expect(copy).not.toHaveProperty('doc');
    const full = await service.get(copy.id);
    expect((full.doc as ReturnType<typeof docNamed>).pages[0].name).toBe('v1');
  });

  it('version d’une autre création ou inconnue : 404', async () => {
    const { service } = makeService();
    const a = await createDesign(service, 'A');
    const b = await createDesign(service, 'B');
    await service.update(a.id, { doc: docNamed('v2') });
    const [versionOfA] = await service.listVersions(a.id);
    await expect(service.restoreVersion(b.id, versionOfA.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.duplicateVersion(a.id, 'inconnue', 'user-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('Studio — document relu corrompu', () => {
  it('version corrompue : pageCount 0, restauration et duplication refusées sans écriture', async () => {
    const { service, versions } = makeService();
    const design = await createDesign(service);
    versions.push({
      id: 'version-corrompue',
      designId: design.id,
      name: 'Cassée',
      doc: null,
      thumbnail: null,
      createdAt: new Date(1_800_000_000_000),
    });
    const list = await service.listVersions(design.id);
    expect(list).toEqual([expect.objectContaining({ id: 'version-corrompue', pageCount: 0 })]);
    await expect(service.restoreVersion(design.id, 'version-corrompue')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.duplicateVersion(design.id, 'version-corrompue', 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Aucun instantané ajouté, création inchangée.
    expect(versions).toHaveLength(1);
    expect((await service.get(design.id)).name).toBe('Affiche');
  });

  it('document courant corrompu : duplication et export refusés, aucune tâche', async () => {
    const { service, designs, enqueue } = makeService();
    const design = await createDesign(service);
    designs.get(design.id)!.doc = { version: 1, width: 'large', pages: 'aucune' };
    await expect(service.duplicate(design.id, 'user-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.requestExport(
        { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
        design.id,
        { format: 'pdf' },
        'key-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(enqueue).not.toHaveBeenCalled();
    expect(designs.size).toBe(1);
    // La lecture pour l'éditeur refuse aussi, au lieu de renvoyer le document tel quel.
    await expect(service.get(design.id)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lecture : document validé et dimensions du document, pas de la ligne', async () => {
    const { service, designs } = makeService();
    const design = await createDesign(service);
    designs.get(design.id)!.width = 9999;
    const full = await service.get(design.id);
    expect(full.width).toBe((full.doc as ReturnType<typeof docNamed>).width);
    expect(full.width).not.toBe(9999);
  });
});

describe('Studio — favoris et corbeille', () => {
  it('favori basculé et présent dans les résumés', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    expect(design).toMatchObject({ isFavorite: false, deletedAt: null });
    const fav = await service.setFavorite(design.id, true);
    expect(fav.isFavorite).toBe(true);
    expect((await service.list('project-1'))[0].isFavorite).toBe(true);
    expect((await service.setFavorite(design.id, false)).isFavorite).toBe(false);
  });

  it('suppression douce : 404 partout, corbeille listable, undelete restaure', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    await service.remove(design.id);

    await expect(service.get(design.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.duplicate(design.id, 'user-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update(design.id, { name: 'x' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.setFavorite(design.id, true)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.listVersions(design.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.requestExport(
        { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
        design.id,
        { format: 'pdf' },
        'key-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(design.id)).rejects.toBeInstanceOf(NotFoundException);

    expect(await service.list('project-1')).toEqual([]);
    const trash = await service.list('project-1', true);
    expect(trash).toHaveLength(1);
    expect(trash[0].deletedAt).toBeInstanceOf(Date);

    const restored = await service.undelete(design.id);
    expect(restored.deletedAt).toBeNull();
    expect((await service.get(design.id)).id).toBe(design.id);
    // Idempotent : déjà active, résumé inchangé.
    expect((await service.undelete(design.id)).deletedAt).toBeNull();
    await expect(service.undelete('inconnue')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('Studio — demande d’export', () => {
  it('pages masquées exclues de la sélection, options transmises à la tâche', async () => {
    const { service, enqueue } = makeService();
    const design = await service.create(
      { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
      {
        name: 'Présentation',
        format: 'presentation',
        doc: docNamed('v1', [{}, { hidden: true }, {}]),
      },
    );
    await service.requestExport(
      { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
      design.id,
      { format: 'jpg', pages: [2, 1, 0, 2], includeNotes: true, quality: 70 },
      'key-1',
    );
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          designId: design.id,
          format: 'jpg',
          pages: [0, 2],
          cropMarks: false,
          includeNotes: true,
          quality: 70,
          gifSeconds: 2,
          gifSide: 720,
        },
      }),
    );
  });

  it('toutes pages masquées : erreur claire, aucune tâche créée', async () => {
    const { service, enqueue } = makeService();
    const design = await service.create(
      { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
      { name: 'Cachée', format: 'flyer-a4', doc: docNamed('v1', [{ hidden: true }]) },
    );
    await expect(
      service.requestExport(
        { projectId: 'project-1', workspaceId: 'ws-1', actorId: 'user-1' },
        design.id,
        { format: 'pdf' },
        'key-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('Studio — site web depuis la création', () => {
  it('publie, sert la page publique, compte les vues, dépublie', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    expect(await service.webStatus(design.id)).toMatchObject({ published: false, slug: null, views: 0 });
    const state = await service.publishWeb(design.id);
    expect(state.published).toBe(true);
    expect(state.slug).toMatch(/^affiche-[0-9a-f]{8}$/);
    const html = await service.publicWebHtml(state.slug!);
    expect(html).toContain('<title>Affiche</title>');
    expect((await service.webStatus(design.id)).views).toBe(1);
    const again = await service.publishWeb(design.id);
    expect(again.slug).toBe(state.slug);
    const off = await service.unpublishWeb(design.id);
    expect(off).toMatchObject({ published: false, slug: state.slug });
    await expect(service.publicWebHtml(state.slug!)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.publicWebHtml('../etc')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('mot de passe : verrouille, ouvre avec le bon mot, invalide au changement', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    const state = await service.publishWeb(design.id);
    expect(state.passwordProtected).toBe(false);
    const locked = await service.setWebPassword(design.id, 'conakry2026');
    expect(locked.passwordProtected).toBe(true);
    const lockHtml = await service.publicWebHtml(state.slug!);
    expect(lockHtml).toContain('Site protégé');
    expect(lockHtml).not.toContain('<svg');
    expect((await service.webStatus(design.id)).views).toBe(0);
    expect(await service.unlockWeb(state.slug!, 'mauvais')).toBeNull();
    const token = await service.unlockWeb(state.slug!, 'conakry2026');
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    const html = await service.publicWebHtml(state.slug!, token!);
    expect(html).toContain('<title>Affiche</title>');
    expect((await service.webStatus(design.id)).views).toBe(1);
    await service.setWebPassword(design.id, 'autre-mot');
    expect(await service.publicWebHtml(state.slug!, token!)).toContain('Site protégé');
    const open = await service.setWebPassword(design.id, null);
    expect(open.passwordProtected).toBe(false);
    expect(await service.publicWebHtml(state.slug!)).toContain('<title>Affiche</title>');
    await expect(service.setWebPassword(design.id, 'abc')).rejects.toThrow();
  });

  it('domaine personnalisé : rattache, prouve par TXT, sert par nom d’hôte', async () => {
    const { service } = makeService();
    const design = await createDesign(service);
    await service.publishWeb(design.id);
    expect(normalizeWebDomain('HTTPS://x.gn')).toBeNull();
    expect(normalizeWebDomain('boutique')).toBeNull();
    expect(normalizeWebDomain('192.168.0.1')).toBeNull();
    expect(normalizeWebDomain('www.boutique.gn.')).toBe('www.boutique.gn');
    await expect(service.setWebDomain(design.id, 'pas un domaine')).rejects.toBeInstanceOf(BadRequestException);
    const attached = await service.setWebDomain(design.id, 'WWW.Boutique.GN');
    expect(attached.domain).toBe('www.boutique.gn');
    expect(attached.domainVerified).toBe(false);
    expect(attached.domainTxtHost).toBe('_marka.www.boutique.gn');
    expect(attached.domainTxtValue).toMatch(/^marka-verification=[0-9a-f]{32}$/);
    // Non prouvé : le domaine ne sert rien.
    await expect(service.publicWebHtmlByDomain('www.boutique.gn')).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.verifyWebDomain(design.id, async () => [['autre-valeur']]),
    ).rejects.toBeInstanceOf(BadRequestException);
    const verified = await service.verifyWebDomain(design.id, async (host) => {
      expect(host).toBe('_marka.www.boutique.gn');
      return [[attached.domainTxtValue!.slice(0, 10), attached.domainTxtValue!.slice(10)]];
    });
    expect(verified.domainVerified).toBe(true);
    const { html } = await service.publicWebHtmlByDomain('www.boutique.gn:443');
    expect(html).toContain('<title>Affiche</title>');
    // Conflit avec une autre création, puis retrait.
    const other = await createDesign(service);
    await expect(service.setWebDomain(other.id, 'www.boutique.gn')).rejects.toBeInstanceOf(ConflictException);
    const removed = await service.setWebDomain(design.id, null);
    expect(removed).toMatchObject({ domain: null, domainVerified: false, domainTxtValue: null });
    await expect(service.publicWebHtmlByDomain('www.boutique.gn')).rejects.toBeInstanceOf(NotFoundException);
  });
});
