import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdminRulePresetDto,
  AdminTemplateDto,
  ApproveProofDto,
  CreateApparelDesignDto,
  DesignElementDto,
  JerseySheetDto,
  PrintShopDto,
  RosterImportDto,
  SaveRosterDto,
  UpdateApparelDesignDto,
} from './apparel.dto';

const base = {
  templateId: '00000000-0000-4000-8000-000000000000',
  technique: 'DTF',
  garmentColor: '#0B3D91',
};

describe('nom de création textile', () => {
  it('réduit les blancs internes avant validation, création et renommage', async () => {
    const created = plainToInstance(CreateApparelDesignDto, {
      ...base,
      name: '  Maillot\n domicile\t 2026  ',
    });
    expect(created.name).toBe('Maillot domicile 2026');
    expect(await validate(created)).toHaveLength(0);

    const renamed = plainToInstance(UpdateApparelDesignDto, { name: '  Tenue\n extérieure  ' });
    expect(renamed.name).toBe('Tenue extérieure');
    expect(await validate(renamed)).toHaveLength(0);
  });

  it('refuse un nom fait seulement d’espaces', async () => {
    const created = plainToInstance(CreateApparelDesignDto, { ...base, name: '   \n\t ' });
    expect(created.name).toBe('');
    expect(await validate(created)).not.toHaveLength(0);

    const renamed = plainToInstance(UpdateApparelDesignDto, { name: '   ' });
    expect(await validate(renamed)).not.toHaveLength(0);
  });
});

describe('nom d’effectif textile', () => {
  it('réduit les blancs internes, import et enregistrement', async () => {
    const imported = plainToInstance(RosterImportDto, {
      csv: 'nom,numero,taille\nA,1,M',
      name: '  Effectif\n seniors\t 2026  ',
    });
    expect(imported.name).toBe('Effectif seniors 2026');
    expect(await validate(imported)).toHaveLength(0);

    const saved = plainToInstance(SaveRosterDto, { name: '  Effectif\n juniors  ', entries: [] });
    expect(saved.name).toBe('Effectif juniors');
    expect(await validate(saved)).toHaveLength(0);
  });

  it('espaces seuls : absent à l’import, refusé à l’enregistrement', async () => {
    const imported = plainToInstance(RosterImportDto, { csv: 'x', name: '   \n\t ' });
    expect(imported.name).toBeUndefined();
    expect(await validate(imported)).toHaveLength(0);

    const saved = plainToInstance(SaveRosterDto, { name: '   ', entries: [] });
    expect(await validate(saved)).not.toHaveLength(0);
  });
});

describe('membres d’effectif textile', () => {
  it('réduit les blancs internes des champs relus sur le maillot et le BAT', async () => {
    const saved = plainToInstance(SaveRosterDto, {
      name: 'Effectif',
      entries: [
        {
          playerName: '  Mamadou\n Diallo\t ',
          displayName: '  M.\t DIALLO ',
          size: '  m ',
          role: '  Milieu\n défensif ',
        },
      ],
    });
    expect(saved.entries[0]).toMatchObject({
      playerName: 'Mamadou Diallo',
      displayName: 'M. DIALLO',
      size: 'm',
      role: 'Milieu défensif',
    });
    expect(await validate(saved)).toHaveLength(0);
  });

  it('numéro collé trimé, espaces seuls = aucun numéro, illisible refusé', async () => {
    const entry = (number: unknown) =>
      plainToInstance(SaveRosterDto, {
        name: 'Effectif',
        entries: [{ playerName: 'A', displayName: 'A', size: 'M', number }],
      });
    expect(entry(' 10 ').entries[0].number).toBe('10');
    expect(await validate(entry(' 10 '))).toHaveLength(0);
    expect(entry('   ').entries[0].number).toBeNull();
    expect(await validate(entry('   '))).toHaveLength(0);
    expect(await validate(entry(' 1a '))).not.toHaveLength(0);
  });

  it('refuse un membre aux champs faits d’espaces, poste d’espaces = absent', async () => {
    const saved = plainToInstance(SaveRosterDto, {
      name: 'Effectif',
      entries: [{ playerName: '   ', displayName: ' \n ', size: '  ', role: ' \t ' }],
    });
    expect(saved.entries[0].role).toBeUndefined();
    expect(await validate(saved)).not.toHaveLength(0);
  });
});

describe('signataire du BAT et atelier d’impression', () => {
  it('réduit les blancs internes avant validation', async () => {
    const proof = plainToInstance(ApproveProofDto, {
      approverName: '  Mamadou\n Diallo,\t président du club  ',
    });
    expect(proof.approverName).toBe('Mamadou Diallo, président du club');
    expect(await validate(proof)).toHaveLength(0);

    const shop = plainToInstance(PrintShopDto, {
      name: '  Atelier\n Sérigraphie\t Conakry  ',
      techniques: ['DTF'],
      maxPrintWMm: 400,
      maxPrintHMm: 500,
    });
    expect(shop.name).toBe('Atelier Sérigraphie Conakry');
    expect(await validate(shop)).toHaveLength(0);
  });

  it('refuse un nom fait seulement d’espaces', async () => {
    const proof = plainToInstance(ApproveProofDto, { approverName: '   \n\t ' });
    expect(proof.approverName).toBe('');
    expect(await validate(proof)).not.toHaveLength(0);

    const shop = plainToInstance(PrintShopDto, {
      name: '   ',
      techniques: ['DTF'],
      maxPrintWMm: 400,
      maxPrintHMm: 500,
    });
    expect(await validate(shop)).not.toHaveLength(0);
  });
});

describe('libellés d’administration textile', () => {
  const template = (name: string, sizeLabel: string, zoneLabel: string) => ({
    category: 'TSHIRT',
    name,
    views: { FRONT: 'templates/tshirt/front.svg' },
    sizes: [{ label: sizeLabel, chestWidthMm: 500, bodyLengthMm: 700, sortOrder: 1 }],
    zones: [
      {
        key: 'front_center',
        view: 'FRONT',
        label: zoneLabel,
        offsetXMm: 0,
        offsetYMm: 100,
        maxWidthMm: 300,
        maxHeightMm: 300,
        scaling: 'FIXED',
      },
    ],
  });

  it('réduit les blancs internes du support, des tailles, des zones et du préréglage', async () => {
    const tpl = plainToInstance(
      AdminTemplateDto,
      template('  T-shirt\n coton\t premium  ', '  12\n ANS ', '  Poitrine\t centrale '),
    );
    expect(tpl.name).toBe('T-shirt coton premium');
    expect(tpl.sizes[0].label).toBe('12 ANS');
    expect(tpl.zones[0].label).toBe('Poitrine centrale');
    expect(await validate(tpl)).toHaveLength(0);

    const preset = plainToInstance(AdminRulePresetDto, {
      code: 'LOCAL_LIGUE',
      name: '  Ligue\n locale\t Conakry ',
      rules: {},
    });
    expect(preset.name).toBe('Ligue locale Conakry');
    expect(await validate(preset)).toHaveLength(0);
  });

  it('refuse un libellé fait seulement d’espaces', async () => {
    const tpl = plainToInstance(AdminTemplateDto, template('   ', ' \n ', ' \t '));
    expect(tpl.name).toBe('');
    expect(await validate(tpl)).not.toHaveLength(0);

    const preset = plainToInstance(AdminRulePresetDto, {
      code: 'LOCAL_LIGUE',
      name: '   ',
      rules: {},
    });
    expect(await validate(preset)).not.toHaveLength(0);
  });
});

describe('couleur du vêtement', () => {
  it('normalise une couleur collée, création et mise à jour', async () => {
    const created = plainToInstance(CreateApparelDesignDto, {
      ...base,
      name: 'Maillot domicile',
      garmentColor: ' 0B3D91 ',
    });
    expect(created.garmentColor).toBe('#0b3d91');
    expect(await validate(created)).toHaveLength(0);

    const updated = plainToInstance(UpdateApparelDesignDto, { garmentColor: '#F2B705' });
    expect(updated.garmentColor).toBe('#f2b705');
    expect(await validate(updated)).toHaveLength(0);
  });
});

describe('énumérations textile', () => {
  it('normalise technique, type d’élément, atelier et administration collés', async () => {
    const created = plainToInstance(CreateApparelDesignDto, {
      ...base,
      name: 'Maillot domicile',
      technique: ' dtf ',
    });
    expect(created.technique).toBe('DTF');
    expect(await validate(created)).toHaveLength(0);

    const updated = plainToInstance(UpdateApparelDesignDto, { technique: 'sublimation' });
    expect(updated.technique).toBe('SUBLIMATION');
    expect(await validate(updated)).toHaveLength(0);

    const element = plainToInstance(DesignElementDto, {
      zoneKey: ' Front_Center ',
      kind: ' logo ',
      content: {},
      widthMm: 100,
      heightMm: 100,
      offsetXMm: 0,
      offsetYMm: 0,
    });
    expect(element.zoneKey).toBe('front_center');
    expect(element.kind).toBe('LOGO');
    expect(await validate(element)).toHaveLength(0);

    const shop = plainToInstance(PrintShopDto, {
      name: 'Atelier Conakry',
      techniques: [' dtf ', 'DTF', 'flock', ' '],
      maxPrintWMm: 400,
      maxPrintHMm: 500,
    });
    expect(shop.techniques).toEqual(['DTF', 'FLOCK']);
    expect(await validate(shop)).toHaveLength(0);

    const tpl = plainToInstance(AdminTemplateDto, {
      category: ' football_jersey ',
      name: 'Maillot',
      views: { FRONT: 'templates/jersey/front.svg' },
      sizes: [{ label: 'M', chestWidthMm: 500, bodyLengthMm: 700, sortOrder: 1 }],
      zones: [
        {
          key: 'front_center',
          view: 'front',
          label: 'Poitrine',
          offsetXMm: 0,
          offsetYMm: 100,
          maxWidthMm: 300,
          maxHeightMm: 300,
          scaling: 'proportional',
        },
      ],
    });
    expect(tpl.category).toBe('FOOTBALL_JERSEY');
    expect(tpl.zones[0].view).toBe('FRONT');
    expect(tpl.zones[0].scaling).toBe('PROPORTIONAL');
    expect(await validate(tpl)).toHaveLength(0);
  });

  it('ordre de taille borné 0–49 et listes tailles/zones plafonnées à 50', async () => {
    const tpl = (sortOrder: number, sizes = 1, zones = 1) =>
      plainToInstance(AdminTemplateDto, {
        category: 'TSHIRT', name: 'T-shirt', views: { FRONT: 'templates/tshirt/front.svg' },
        sizes: Array.from({ length: sizes }, (_, i) => ({
          label: `T${i}`, chestWidthMm: 500, bodyLengthMm: 700, sortOrder: i === 0 ? sortOrder : i,
        })),
        zones: Array.from({ length: zones }, (_, i) => ({
          key: `zone_${i}`, view: 'FRONT', label: `Zone ${i}`, offsetXMm: 0, offsetYMm: 100,
          maxWidthMm: 300, maxHeightMm: 300, scaling: 'FIXED',
        })),
      });
    expect(await validate(tpl(0))).toHaveLength(0);
    expect(await validate(tpl(49))).toHaveLength(0);
    expect(await validate(tpl(-1))).not.toHaveLength(0);
    expect(await validate(tpl(50))).not.toHaveLength(0);
    expect(await validate(tpl(2_147_483_648))).not.toHaveLength(0);
    expect(await validate(tpl(0, 51))).not.toHaveLength(0);
    expect(await validate(tpl(0, 1, 51))).not.toHaveLength(0);
  });

  it('ordre d’élément borné 0–99 (100 éléments max), hors borne refusé', async () => {
    const el = (zIndex: number) =>
      plainToInstance(DesignElementDto, {
        zoneKey: 'front_center', kind: 'LOGO', content: {},
        widthMm: 100, heightMm: 100, offsetXMm: 0, offsetYMm: 0, zIndex,
      });
    expect(await validate(el(0))).toHaveLength(0);
    expect(await validate(el(99))).toHaveLength(0);
    expect(await validate(el(-1))).not.toHaveLength(0);
    expect(await validate(el(100))).not.toHaveLength(0);
    expect(await validate(el(2_147_483_648))).not.toHaveLength(0);
  });

  it('technique d’espaces = absente en mise à jour, inconnue toujours refusée', async () => {
    const updated = plainToInstance(UpdateApparelDesignDto, { technique: '   ' });
    expect(updated.technique).toBeUndefined();
    expect(await validate(updated)).toHaveLength(0);

    const created = plainToInstance(CreateApparelDesignDto, {
      ...base,
      name: 'Maillot domicile',
      technique: 'peinture',
    });
    expect(await validate(created)).not.toHaveLength(0);
  });

  it('profil atelier borné : trait minimum, couleurs vinyle, mesures', async () => {
    const shop = (extra: Record<string, unknown>) =>
      plainToInstance(PrintShopDto, {
        name: 'Atelier Conakry',
        techniques: ['DTF'],
        maxPrintWMm: 400,
        maxPrintHMm: 500,
        ...extra,
      });
    expect(
      await validate(
        shop({
          minStrokeMm: { DTF: 1, FLOCK: 3 },
          vinylColors: [{ name: ' Blanc ', hex: 'ffffff', ref: 'Poli-Flex 4410' }],
          garmentSizes: { M: { chestMm: 520 } },
        }),
      ),
    ).toHaveLength(0);
    // Trait qui désactiverait le contrôle, technique inconnue, valeur textuelle.
    expect(await validate(shop({ minStrokeMm: { DTF: -1 } }))).not.toHaveLength(0);
    expect(await validate(shop({ minStrokeMm: { DTF: 0 } }))).not.toHaveLength(0);
    expect(await validate(shop({ minStrokeMm: { DTF: 11 } }))).not.toHaveLength(0);
    expect(await validate(shop({ minStrokeMm: { PEINTURE: 1 } }))).not.toHaveLength(0);
    expect(await validate(shop({ minStrokeMm: { DTF: '1' } }))).not.toHaveLength(0);
    // Couleurs vinyle : plafond et forme vérifiée.
    expect(
      await validate(
        shop({ vinylColors: Array.from({ length: 65 }, () => ({ name: 'Blanc', hex: '#FFFFFF' })) }),
      ),
    ).not.toHaveLength(0);
    expect(
      await validate(shop({ vinylColors: [{ name: 'Blanc', hex: 'rouge' }] })),
    ).not.toHaveLength(0);
    expect(await validate(shop({ vinylColors: ['blanc'] }))).not.toHaveLength(0);
    // Mesures : nombre de clés et taille sérialisée bornés.
    expect(
      await validate(
        shop({
          garmentSizes: Object.fromEntries(
            Array.from({ length: 51 }, (_, i) => [`taille_${i}`, i]),
          ),
        }),
      ),
    ).not.toHaveLength(0);
    expect(
      await validate(shop({ garmentSizes: { M: 'x'.repeat(9000) } })),
    ).not.toHaveLength(0);
  });
});

describe('planche maillots — bornes', () => {
  const sheet = {
    players: [{ name: 'KEITA', number: '10' }],
    styleId: 'contour-double-bloc',
    fillColor: '#ffffff',
    outlineColor: '#0b3d91',
    numberHeightCm: 25,
    sheet: 'A4',
    mirror: true,
    nameArc: true,
  };

  it('accepte une planche valide et normalise couleurs et feuille', async () => {
    const dto = plainToInstance(JerseySheetDto, { ...sheet, fillColor: 'FFFFFF', sheet: 'a3' });
    expect(dto.fillColor).toBe('#ffffff');
    expect(dto.sheet).toBe('A3');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse style inconnu, numéro non numérique, hauteur hors bornes, équipe trop grande', async () => {
    for (const bad of [
      { ...sheet, styleId: 'club-connu' },
      { ...sheet, players: [{ name: 'A', number: '10A' }] },
      { ...sheet, numberHeightCm: 60 },
      { ...sheet, players: Array.from({ length: 61 }, (_, i) => ({ name: '', number: String(i) })) },
      { ...sheet, players: [] },
      { ...sheet, mirror: 'oui' },
    ]) {
      expect(await validate(plainToInstance(JerseySheetDto, bad))).not.toHaveLength(0);
    }
  });
});
