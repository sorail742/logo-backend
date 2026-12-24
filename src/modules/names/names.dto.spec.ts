import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GenerateLogosDto } from '../logos/logos.dto';
import { GenerateNamesDto, ListNamesDto, PublicNameTryDto } from './names.dto';

describe('retour de relance (noms et logos)', () => {
  it('réduit les blancs internes avant envoi au fournisseur', async () => {
    const names = plainToInstance(GenerateNamesDto, { feedback: '  plus\n\n  court\t et sérieux  ' });
    expect(names.feedback).toBe('plus court et sérieux');
    expect(await validate(names)).toHaveLength(0);
    const logos = plainToInstance(GenerateLogosDto, {
      type: 'ICON_TEXT',
      style: 'MODERN',
      feedback: '  plus\n simple  ',
    });
    expect(logos.feedback).toBe('plus simple');
    expect(await validate(logos)).toHaveLength(0);
  });

  it('un retour fait seulement d’espaces devient absent, pas une instruction vide', async () => {
    const names = plainToInstance(GenerateNamesDto, { feedback: '   \n\t ' });
    expect(names.feedback).toBeUndefined();
    expect(await validate(names)).toHaveLength(0);
    const logos = plainToInstance(GenerateLogosDto, {
      type: 'ICON_TEXT',
      style: 'MODERN',
      feedback: '   ',
    });
    expect(logos.feedback).toBeUndefined();
    expect(await validate(logos)).toHaveLength(0);
  });
});

describe('essai public de noms', () => {
  it('normalise secteur, mission et listes avant envoi au fournisseur', async () => {
    const dto = plainToInstance(PublicNameTryDto, {
      entityType: 'ASSOCIATION',
      sector: '  Éducation\n  jeunesse  ',
      mission: '  Aider\tles jeunes  ',
      values: [' Solidarité ', 'solidarité', '  ', 'Jeunesse'],
      keywords: ['École  pour tous', 'école pour tous'],
    });
    expect(dto.sector).toBe('Éducation jeunesse');
    expect(dto.mission).toBe('Aider les jeunes');
    expect(dto.values).toEqual(['Solidarité', 'Jeunesse']);
    expect(dto.keywords).toEqual(['École pour tous']);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse un secteur démesuré venu de la pilule accueil (borné à 120)', async () => {
    const dto = plainToInstance(PublicNameTryDto, {
      entityType: 'ASSOCIATION',
      sector: 'x'.repeat(121),
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('refuse un secteur fait seulement d’espaces, mission vide = absente', async () => {
    const dto = plainToInstance(PublicNameTryDto, {
      entityType: 'ASSOCIATION',
      sector: '   \n\t ',
      mission: '   ',
    });
    expect(dto.sector).toBe('');
    expect(dto.mission).toBeUndefined();
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});

describe('essai public : énumérations collées', () => {
  it('normalise type d’entité, styles et langue avant validation', async () => {
    const dto = plainToInstance(PublicNameTryDto, {
      entityType: ' association ',
      sector: 'Éducation',
      nameStyles: [' descriptive ', 'DESCRIPTIVE', 'invented', ' '],
      language: 'EN_us',
    });
    expect(dto.entityType).toBe('ASSOCIATION');
    expect(dto.nameStyles).toEqual(['DESCRIPTIVE', 'INVENTED']);
    expect(dto.language).toBe('en');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('un type inconnu ou fait d’espaces reste refusé, langue vide = absente', async () => {
    const bad = plainToInstance(PublicNameTryDto, { entityType: '  ', sector: 'Éducation', language: ' ' });
    expect(bad.language).toBeUndefined();
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});

describe('liste des noms : booléens de requête collés', () => {
  it('accepte « TRUE »/« false », espaces seuls = absent, texte illisible refusé', async () => {
    const dto = plainToInstance(ListNamesDto, { favorites: ' TRUE ', rejected: 'False' });
    expect(dto.favorites).toBe(true);
    expect(dto.rejected).toBe(false);
    const blank = plainToInstance(ListNamesDto, { favorites: '  ', rejected: '' });
    expect(blank.favorites).toBeUndefined();
    expect(blank.rejected).toBeUndefined();
    expect(await validate(blank)).toHaveLength(0);
    expect(await validate(plainToInstance(ListNamesDto, { rejected: 'oui' }))).not.toHaveLength(0);
  });
});
