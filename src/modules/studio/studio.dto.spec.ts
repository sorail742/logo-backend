import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateStudioDesignDto,
  ExportStudioDesignDto,
  FavoriteStudioDesignDto,
  GenerateStudioImagesDto,
  ListStudioDesignsDto,
  StudioPresenceDto,
  StudioTranslateDto,
  StudioWritingDto,
  UpdateStudioDesignDto,
} from './studio.dto';

const base = { style: 'auto', aspect: 'square' };

describe('palette de génération d’images', () => {
  it('déduplique la même couleur répétée, casse différente incluse', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      ...base,
      prompt: 'logo vert',
      palette: ['#0F6B5C', '#0f6b5c', '#F2B705'],
    });
    expect(dto.palette).toEqual(['#0f6b5c', '#f2b705']);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('normalise les couleurs collées sans dièse ni casse canonique', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      ...base,
      prompt: 'logo vert',
      palette: [' 0F6B5C ', '#F2B705'],
    });
    expect(dto.palette).toEqual(['#0f6b5c', '#f2b705']);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse une palette réduite à une seule couleur distincte', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      ...base,
      prompt: 'logo vert',
      palette: ['#0F6B5C', '#0f6b5c'],
    });
    expect(dto.palette).toEqual(['#0f6b5c']);
    expect(await validate(dto)).not.toHaveLength(0);
  });
});

describe('prompt de génération d’images', () => {
  it('refuse un prompt fait seulement d’espaces', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, { ...base, prompt: '     ' });
    expect(dto.prompt).toBe('');
    expect(await validate(dto)).not.toHaveLength(0);
  });

  it('réduit les blancs internes avant validation et stockage', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      ...base,
      prompt: '  logo\n\n  vert   et\tambre  ',
    });
    expect(dto.prompt).toBe('logo vert et ambre');
    expect(await validate(dto)).toHaveLength(0);
  });

  // Contrat du compteur du main IA : la limite de 300 porte sur l'idée
  // normalisée, pas sur les espaces bruts tapés ou collés.
  it('accepte plus de 300 caractères bruts si l’idée normalisée tient en 300', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      ...base,
      prompt: `  ${'logo   vert   '.repeat(25)}  `,
    });
    expect(dto.prompt.length).toBeLessThanOrEqual(300);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse une idée normalisée de plus de 300 caractères', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      ...base,
      prompt: 'a'.repeat(301),
    });
    expect(await validate(dto)).not.toHaveLength(0);
  });
});

describe('nom de création Studio', () => {
  const design = { format: 'post-square', doc: {} };

  it('refuse un nom fait seulement d’espaces à la création comme au renommage', async () => {
    const created = plainToInstance(CreateStudioDesignDto, { ...design, name: '   ' });
    expect(created.name).toBe('');
    expect(await validate(created)).not.toHaveLength(0);
    const renamed = plainToInstance(UpdateStudioDesignDto, { name: '\n\t ' });
    expect(renamed.name).toBe('');
    expect(await validate(renamed)).not.toHaveLength(0);
  });

  it('réduit les blancs internes avant validation et stockage', async () => {
    const created = plainToInstance(CreateStudioDesignDto, {
      ...design,
      name: '  Logo\n\n  vert   et\tambre  ',
    });
    expect(created.name).toBe('Logo vert et ambre');
    expect(await validate(created)).toHaveLength(0);
    const renamed = plainToInstance(UpdateStudioDesignDto, { name: ' Affiche\n concert ' });
    expect(renamed.name).toBe('Affiche concert');
    expect(await validate(renamed)).toHaveLength(0);
  });
});

describe('énumérations Studio collées', () => {
  it('style, ratio et format en majuscules ou avec espaces acceptés en forme canonique', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      prompt: 'flyer formation',
      style: ' Wax ',
      aspect: 'PORTRAIT',
      format: ' Flyer-A5 ',
    });
    expect(dto.style).toBe('wax');
    expect(dto.aspect).toBe('portrait');
    expect(dto.format).toBe('flyer-a5');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('format fait d’espaces = absent, export « PDF » normalisé, inconnu refusé', async () => {
    const dto = plainToInstance(GenerateStudioImagesDto, {
      prompt: 'logo vert',
      style: 'AUTO',
      aspect: ' Square ',
      format: '   ',
    });
    expect(dto.format).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
    const exp = plainToInstance(ExportStudioDesignDto, { format: ' PDF ' });
    expect(exp.format).toBe('pdf');
    expect(await validate(exp)).toHaveLength(0);
    const bad = plainToInstance(GenerateStudioImagesDto, {
      prompt: 'logo vert',
      style: 'inconnu',
      aspect: 'square',
    });
    expect(await validate(bad)).not.toHaveLength(0);
  });
});

describe('écriture magique', () => {
  it('action collée et langue régionale normalisées, langue inconnue refusée', async () => {
    const dto = plainToInstance(StudioWritingDto, {
      text: '  Notre boutique ouvre ses portes.  ',
      action: ' Rewrite ',
      language: 'fr-FR',
    });
    expect(dto.text).toBe('Notre boutique ouvre ses portes.');
    expect(dto.action).toBe('rewrite');
    expect(dto.language).toBe('fr');
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(StudioWritingDto, {
      text: 'Bonjour',
      action: 'title',
      language: 'es-ES',
    });
    expect(bad.language).toBe('es');
    expect(await validate(bad)).not.toHaveLength(0);
  });

  it('texte fait seulement d’espaces et action inconnue refusés', async () => {
    const empty = plainToInstance(StudioWritingDto, { text: '   ', action: 'title' });
    expect(empty.text).toBe('');
    expect(await validate(empty)).not.toHaveLength(0);
    const bad = plainToInstance(StudioWritingDto, { text: 'Bonjour', action: 'translate' });
    expect(await validate(bad)).not.toHaveLength(0);
  });
});

describe('export Studio — sélection, notes, qualité', () => {
  it('pages dédupliquées et triées, format JPG normalisé', async () => {
    const dto = plainToInstance(ExportStudioDesignDto, {
      format: ' JPG ',
      pages: [2, 0, 2, 1],
      includeNotes: true,
      quality: 70,
    });
    expect(dto.format).toBe('jpg');
    expect(dto.pages).toEqual([0, 1, 2]);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('GIF normalisé, durée et taille bornées', async () => {
    const dto = plainToInstance(ExportStudioDesignDto, {
      format: ' GIF ',
      gifSeconds: 2.5,
      gifSide: 720,
    });
    expect(dto.format).toBe('gif');
    expect(await validate(dto)).toHaveLength(0);
    for (const patch of [{ gifSeconds: 0.2 }, { gifSeconds: 5 }, { gifSide: 100 }, { gifSide: 721 }, { gifSide: 480.5 }]) {
      const bad = plainToInstance(ExportStudioDesignDto, { format: 'gif', ...patch });
      expect(await validate(bad)).not.toHaveLength(0);
    }
  });

  it('qualité hors 40..100, page négative ou au-delà de 30 pages refusées', async () => {
    for (const patch of [{ quality: 39 }, { quality: 101 }, { quality: 70.5 }, { pages: [-1] }, { pages: [30] }, { pages: [1.5] }]) {
      const dto = plainToInstance(ExportStudioDesignDto, { format: 'pdf', ...patch });
      expect(await validate(dto)).not.toHaveLength(0);
    }
  });
});

describe('corbeille, favori, traduction', () => {
  it('trash collé normalisé, autre texte refusé', async () => {
    expect(plainToInstance(ListStudioDesignsDto, { trash: ' TRUE ' }).trash).toBe(true);
    expect(plainToInstance(ListStudioDesignsDto, { trash: 'false' }).trash).toBe(false);
    expect(plainToInstance(ListStudioDesignsDto, {}).trash).toBeUndefined();
    const bad = plainToInstance(ListStudioDesignsDto, { trash: 'oui' });
    expect(await validate(bad)).not.toHaveLength(0);
  });

  it('favori : booléen strict', async () => {
    expect(await validate(plainToInstance(FavoriteStudioDesignDto, { isFavorite: true }))).toHaveLength(0);
    expect(await validate(plainToInstance(FavoriteStudioDesignDto, { isFavorite: 'oui' }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(FavoriteStudioDesignDto, {}))).not.toHaveLength(0);
  });

  it('traduction : 1..80 textes de 500 caractères au plus, cible fr/en', async () => {
    const ok = plainToInstance(StudioTranslateDto, { texts: ['Bonjour'], target: ' EN ' });
    expect(ok.target).toBe('en');
    expect(await validate(ok)).toHaveLength(0);
    const regional = plainToInstance(StudioTranslateDto, {
      texts: ['  Bonjour  ', 'Merci'],
      target: 'fr-FR',
    });
    expect(regional.texts).toEqual(['Bonjour', 'Merci']);
    expect(regional.target).toBe('fr');
    expect(await validate(regional)).toHaveLength(0);
    for (const patch of [
      { texts: [], target: 'en' },
      { texts: Array(81).fill('x'), target: 'en' },
      { texts: ['a'.repeat(501)], target: 'fr' },
      { texts: ['Bonjour'], target: 'es' },
      { texts: ['Bonjour', '   '], target: 'en' },
      { texts: [42], target: 'en' },
    ]) {
      expect(await validate(plainToInstance(StudioTranslateDto, patch))).not.toHaveLength(0);
    }
  });
});

describe('présence temps réel', () => {
  it('accepte un battement borné, curseur absent ou nul compris', async () => {
    for (const patch of [
      { sessionId: 'session-1', pageIndex: 0 },
      { sessionId: 'session-1', pageIndex: 999, cursor: null, selectionCount: 500 },
      { sessionId: 'abc-1234', pageIndex: 2, cursor: { x: -2_000, y: 20_000 } },
    ]) {
      expect(await validate(plainToInstance(StudioPresenceDto, patch))).toHaveLength(0);
    }
  });

  it('refuse session, page, curseur et sélection hors bornes', async () => {
    for (const patch of [
      { sessionId: 'court', pageIndex: 0 },
      { sessionId: 'session avec espaces', pageIndex: 0 },
      { sessionId: 'session-1', pageIndex: 1_000 },
      { sessionId: 'session-1', pageIndex: 1.5 },
      { sessionId: 'session-1', pageIndex: 0, cursor: { x: 20_001, y: 0 } },
      { sessionId: 'session-1', pageIndex: 0, cursor: { x: '10', y: 0 } },
      { sessionId: 'session-1', pageIndex: 0, selectionCount: 501 },
    ]) {
      expect(await validate(plainToInstance(StudioPresenceDto, patch))).not.toHaveLength(0);
    }
  });

  it('sessionId optionnel et borné sur la sauvegarde', async () => {
    expect(await validate(plainToInstance(UpdateStudioDesignDto, {}))).toHaveLength(0);
    expect(
      await validate(plainToInstance(UpdateStudioDesignDto, { sessionId: 'session-1' })),
    ).toHaveLength(0);
    expect(
      await validate(plainToInstance(UpdateStudioDesignDto, { sessionId: 'x' })),
    ).not.toHaveLength(0);
  });
});
