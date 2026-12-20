import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GenerateLogosDto, ImportLogoDto, SaveVersionDto } from './logos.dto';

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
