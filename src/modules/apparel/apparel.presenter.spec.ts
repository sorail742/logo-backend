import {
  toDesignDto,
  toDesignSummaryDto,
  toPrintShopDto,
  toPublicProofDto,
  toRosterDto,
  toRulePresetDto,
  toTemplateDto,
} from './apparel.presenter';

describe('apparel.presenter', () => {
  it('support : ni clés de stockage, ni identifiants de lignes, zones hors forme écartées', () => {
    const dto = toTemplateDto({
      id: 'tpl-1',
      category: 'INCONNUE',
      name: 'Maillot',
      views: { FRONT: 'templates/secret.svg' },
      isActive: true,
      sizes: [{ id: 's1', templateId: 'tpl-1', label: 'M', chestWidthMm: 500, bodyLengthMm: 700, sortOrder: 99 }],
      zones: [
        { id: 'z1', templateId: 'tpl-1', key: 'front', view: 'FRONT', label: 'Devant', offsetXMm: 0, offsetYMm: 100, maxWidthMm: 250, maxHeightMm: 200, scaling: 'FIXED', rules: { minStrokeMm: 2 } },
        { key: 'ZONE INVALIDE', view: 'FRONT', label: 'X' },
      ],
    });
    expect(dto.category).toBe('OTHER');
    expect(dto).not.toHaveProperty('views');
    expect(dto.sizes[0]).toEqual({ label: 'M', chestWidthMm: 500, bodyLengthMm: 700, sortOrder: 0 });
    expect(dto.zones).toHaveLength(1);
    expect(dto.zones[0]).not.toHaveProperty('rules');
    expect(dto.zones[0]).not.toHaveProperty('id');
  });

  it('préréglage et liste des tenues : règles et jeton du BAT jamais exposés', () => {
    expect(toRulePresetDto({ id: 'p1', code: 'LOCAL', name: 'Ligue', rules: { blocking: true } })).toEqual({
      id: 'p1',
      code: 'LOCAL',
      name: 'Ligue',
    });
    const summary = toDesignSummaryDto({
      id: 'd1',
      projectId: 'pr1',
      templateId: 'tpl-1',
      name: 'Domicile',
      technique: 'DTF',
      garmentColor: '#0B3D91',
      status: 'PROOF_SENT',
      proofToken: 'jeton-secret',
      approvedAt: null,
      updatedAt: new Date('2026-12-24T09:00:00Z'),
      template: { name: 'Maillot', category: 'FOOTBALL_JERSEY' },
      _count: { elements: 3 },
    });
    expect(summary).not.toHaveProperty('proofToken');
    expect(summary).not.toHaveProperty('projectId');
    expect(summary._count.elements).toBe(3);
  });

  it('tenue complète : statut inconnu en brouillon, jeton hors forme écarté, effectif sans identifiants', () => {
    const dto = toDesignDto({
      id: 'd1',
      projectId: 'pr1',
      templateId: 'tpl-1',
      rulePresetId: null,
      name: 'Domicile',
      technique: 'INCONNUE',
      garmentColor: 'rouge',
      status: 'VALIDE',
      proofToken: 'pas un jeton !',
      approvedAt: 'date-invalide',
      createdAt: new Date('2026-12-24T09:00:00Z'),
      updatedAt: new Date('2026-12-24T09:00:00Z'),
      template: { id: 'tpl-1', name: 'Maillot', category: 'FOOTBALL_JERSEY' },
      rulePreset: { id: 'p1', code: 'LOCAL', name: 'Ligue', rules: {} },
      elements: [
        { id: 'e1', designId: 'd1', zoneKey: 'front', kind: 'LOGO', content: { text: 'X' }, widthMm: 100, heightMm: 50, offsetXMm: 0, offsetYMm: 0, rotationDeg: 0, zIndex: 0 },
        { zoneKey: 'front', kind: 'INCONNU', content: {}, widthMm: 10, heightMm: 10 },
      ],
      roster: {
        id: 'r1',
        designId: 'd1',
        name: 'Seniors',
        entries: [{ id: 'en1', rosterId: 'r1', playerName: 'Mamadou Diallo', displayName: 'DIALLO', number: '10', size: 'M', quantity: 2, role: 'Joueur' }],
      },
    });
    expect(dto.status).toBe('DRAFT');
    expect(dto.technique).toBe('DTF');
    expect(dto.garmentColor).toBe('#FFFFFF');
    expect(dto.proofToken).toBeNull();
    expect(dto.approvedAt).toBeNull();
    expect(dto.elements).toHaveLength(1);
    expect(dto.elements[0]).not.toHaveProperty('designId');
    expect(dto.roster?.entries[0]).toEqual({
      playerName: 'Mamadou Diallo',
      displayName: 'DIALLO',
      number: '10',
      size: 'M',
      quantity: 2,
      role: 'Joueur',
    });
  });

  it('BAT public et atelier : aucun nom de joueur, JSON relus bornés', () => {
    const proof = toPublicProofDto({
      name: 'Domicile',
      technique: 'DTF',
      garmentColor: '#0B3D91',
      status: 'PROOF_SENT',
      approvedAt: null,
      template: { name: 'Maillot', category: 'FOOTBALL_JERSEY', views: { FRONT: 'x.svg' }, zones: [] },
      elements: [],
      roster: { name: 'Seniors', entries: [{ playerName: 'Mamadou Diallo', displayName: 'DIALLO', number: '10', size: 'M', quantity: 1 }] },
    });
    expect(proof.template).not.toHaveProperty('views');
    expect(proof.roster?.entries[0]).not.toHaveProperty('playerName');

    const shop = toPrintShopDto({
      id: 'shop1',
      workspaceId: 'ws1',
      name: 'Atelier',
      techniques: ['DTF', 'INCONNUE'],
      maxPrintWMm: 400,
      maxPrintHMm: 500,
      minStrokeMm: { DTF: 1, INCONNUE: 2, FLOCK: -5 },
      vinylColors: [{ name: 'Blanc', hex: '#FFFFFF' }, { name: 'Cassé', hex: 'blanc' }],
      garmentSizes: { M: 500 },
      mirrorDefault: 'oui',
    });
    expect(shop).not.toHaveProperty('workspaceId');
    expect(shop.techniques).toEqual(['DTF']);
    expect(shop.minStrokeMm).toEqual({ DTF: 1 });
    expect(shop.vinylColors).toEqual([{ name: 'Blanc', hex: '#FFFFFF' }]);
    expect(shop.mirrorDefault).toBe(false);
    expect(toRosterDto(null)).toBeNull();
  });
});
