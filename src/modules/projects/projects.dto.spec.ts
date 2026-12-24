import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BriefDto, CreateProjectDto, ListProjectsDto, UpdateProjectDto } from './projects.dto';

const base = {
  sector: 'Éducation',
  mission: '',
  values: [],
  languages: ['fr'],
  nameStyles: [],
  mustInclude: [],
  mustAvoid: [],
};

describe('brief de nommage', () => {
  it('réduit les blancs et déduplique les listes avant stockage', async () => {
    const dto = plainToInstance(BriefDto, {
      ...base,
      sector: '  Éducation\n  jeunesse ',
      mission: ' Aider\tchaque  enfant. ',
      values: [' Solidarité ', 'solidarité', '  ', 'Jeunesse'],
      audience: ' Familles\n de Conakry ',
      mustInclude: ['Sory', ' sory '],
      tone: ' inspirant ',
    });
    expect(dto.sector).toBe('Éducation jeunesse');
    expect(dto.mission).toBe('Aider chaque enfant.');
    expect(dto.values).toEqual(['Solidarité', 'Jeunesse']);
    expect(dto.audience).toBe('Familles de Conakry');
    expect(dto.mustInclude).toEqual(['Sory']);
    expect(dto.tone).toBe('inspirant');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse un secteur fait seulement d’espaces', async () => {
    const dto = plainToInstance(BriefDto, { ...base, sector: '   \n\t ' });
    expect(dto.sector).toBe('');
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});

describe('titre de projet et nom existant', () => {
  it('réduit les blancs du titre et du nom retenu avant stockage', async () => {
    const dto = plainToInstance(CreateProjectDto, {
      entityType: 'ASSOCIATION',
      title: '  Projet\n  jeunesse ',
      existingName: ' Marka\t Guinée ',
    });
    expect(dto.title).toBe('Projet jeunesse');
    expect(dto.existingName).toBe('Marka Guinée');
    expect(await validate(dto)).toHaveLength(0);
    const patch = plainToInstance(UpdateProjectDto, { title: ' Nouveau\n titre ' });
    expect(patch.title).toBe('Nouveau titre');
    expect(await validate(patch)).toHaveLength(0);
  });

  it('refuse un titre d’espaces et traite un nom d’espaces comme absent', async () => {
    const dto = plainToInstance(CreateProjectDto, {
      entityType: 'ASSOCIATION',
      title: '   \n\t ',
      existingName: '   ',
    });
    expect(dto.title).toBe('');
    expect(dto.existingName).toBeUndefined();
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});

describe('recherche de projets', () => {
  it('réduit les blancs de la recherche comme le titre stocké', async () => {
    const dto = plainToInstance(ListProjectsDto, { q: '  Projet\n  jeunesse\t' });
    expect(dto.q).toBe('Projet jeunesse');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('traite une recherche d’espaces seuls comme aucun filtre', async () => {
    const dto = plainToInstance(ListProjectsDto, { q: '   \n\t ' });
    expect(dto.q).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('énumérations projet et brief', () => {
  it('canonicalise type, statut, langues et styles collés', async () => {
    const created = plainToInstance(CreateProjectDto, { entityType: ' association ', title: 'Projet' });
    expect(created.entityType).toBe('ASSOCIATION');
    expect(await validate(created)).toHaveLength(0);
    const patch = plainToInstance(UpdateProjectDto, { entityType: 'company', status: ' in_progress ' });
    expect(patch.entityType).toBe('COMPANY');
    expect(patch.status).toBe('IN_PROGRESS');
    expect(await validate(patch)).toHaveLength(0);
    const list = plainToInstance(ListProjectsDto, { type: 'event', status: '  ' });
    expect(list.type).toBe('EVENT');
    expect(list.status).toBeUndefined();
    expect(await validate(list)).toHaveLength(0);
    const brief = plainToInstance(BriefDto, { ...base, languages: ['FR', 'fr-FR', ' EN_us ', ''], nameStyles: [' descriptive ', 'DESCRIPTIVE', ''] });
    expect(brief.languages).toEqual(['fr', 'en']);
    expect(brief.nameStyles).toEqual(['DESCRIPTIVE']);
    expect(await validate(brief)).toHaveLength(0);
  });

  it('refuse toujours les valeurs inconnues', async () => {
    const created = plainToInstance(CreateProjectDto, { entityType: 'inconnu', title: 'Projet' });
    expect((await validate(created)).length).toBeGreaterThan(0);
    const brief = plainToInstance(BriefDto, { ...base, languages: ['de'], nameStyles: ['inconnu'] });
    expect((await validate(brief)).length).toBeGreaterThan(0);
  });
});

describe('corbeille des projets', () => {
  it('accepte un booléen collé sans retomber sur la liste active', async () => {
    const dto = plainToInstance(ListProjectsDto, { trash: ' TRUE ' });
    expect(dto.trash).toBe(true);
    expect(await validate(dto)).toHaveLength(0);
    const off = plainToInstance(ListProjectsDto, { trash: 'false' });
    expect(off.trash).toBe(false);
    expect(await validate(off)).toHaveLength(0);
  });

  it('refuse un texte illisible plutôt que de le lire comme faux', async () => {
    const dto = plainToInstance(ListProjectsDto, { trash: 'oui' });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('normalise le tri projets et refuse un tri inconnu', async () => {
    const dto = plainToInstance(ListProjectsDto, { sort: ' NAME ' });
    expect(dto.sort).toBe('name');
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(ListProjectsDto, { sort: 'random' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});
