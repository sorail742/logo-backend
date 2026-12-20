import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BriefDto, CreateProjectDto, UpdateProjectDto } from './projects.dto';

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
