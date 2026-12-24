import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ExportLogoDto, GenerateLogosDto, ImportLogoDto, ListLogosDto, SaveVersionDto } from './logos.dto';

describe('étiquette de version de logo', () => {
  it('réduit les blancs internes avant validation', async () => {
    const dto = plainToInstance(SaveVersionDto, { spec: {}, label: '  Version\n validée\t par  le bureau  ' });
    expect(dto.label).toBe('Version validée par le bureau');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('traite une étiquette faite seulement d’espaces comme absente', async () => {
    const dto = plainToInstance(SaveVersionDto, { spec: {}, label: '   \n\t ' });
    expect(dto.label).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('palette de logo', () => {
  it('normalise les couleurs collées et retire les doublons', async () => {
    const dto = plainToInstance(GenerateLogosDto, {
      type: 'WORDMARK',
      style: 'MODERN',
      palette: [' 0F766E ', '#F59E0B', '#0f766e'],
    });
    expect(dto.palette).toEqual(['#0f766e', '#f59e0b']);
    expect(await validate(dto)).toHaveLength(0);

    const imported = plainToInstance(ImportLogoDto, { palette: [' #ABCDEF '] });
    expect(imported.palette).toEqual(['#abcdef']);
    expect(await validate(imported)).toHaveLength(0);
  });

  it('refuse toujours une couleur invalide', async () => {
    const dto = plainToInstance(GenerateLogosDto, {
      type: 'WORDMARK',
      style: 'MODERN',
      palette: ['vert', '#f59e0b'],
    });
    expect(await validate(dto)).not.toHaveLength(0);
  });
});

describe('énumérations de logo', () => {
  it('normalise type, style et moteur collés avant validation', async () => {
    const dto = plainToInstance(GenerateLogosDto, {
      type: ' wordmark ',
      style: 'Modern',
      engine: ' image_vectorize ',
    });
    expect(dto.type).toBe('WORDMARK');
    expect(dto.style).toBe('MODERN');
    expect(dto.engine).toBe('IMAGE_VECTORIZE');
    expect(await validate(dto)).toHaveLength(0);

    const blank = plainToInstance(GenerateLogosDto, { type: 'EMBLEM', style: 'AFRICAN', engine: '   ' });
    expect(blank.engine).toBeUndefined();
    expect(await validate(blank)).toHaveLength(0);
  });

  it('normalise formats et tailles d’export collés, doublons retirés', async () => {
    const dto = plainToInstance(ExportLogoDto, {
      formats: [' PDF ', 'png', 'Pdf', ''],
      sizes: [' 512 ', 1024, '512'],
    });
    expect(dto.formats).toEqual(['pdf', 'png']);
    expect(dto.sizes).toEqual([512, 1024]);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse toujours une énumération inconnue', async () => {
    const dto = plainToInstance(GenerateLogosDto, { type: 'rond', style: 'MODERN' });
    expect(await validate(dto)).not.toHaveLength(0);
    const exp = plainToInstance(ExportLogoDto, { formats: ['tiff'], sizes: [300] });
    expect(await validate(exp)).not.toHaveLength(0);
  });
});

describe('liste des logos : booléen de requête collé', () => {
  it('accepte « TRUE »/« false », espaces seuls = absent, texte illisible refusé', async () => {
    expect(plainToInstance(ListLogosDto, { favorites: ' TRUE ' }).favorites).toBe(true);
    expect(plainToInstance(ListLogosDto, { favorites: 'false' }).favorites).toBe(false);
    const blank = plainToInstance(ListLogosDto, { favorites: '   ' });
    expect(blank.favorites).toBeUndefined();
    expect(await validate(blank)).toHaveLength(0);
    expect(await validate(plainToInstance(ListLogosDto, { favorites: 'oui' }))).not.toHaveLength(0);
  });
});
