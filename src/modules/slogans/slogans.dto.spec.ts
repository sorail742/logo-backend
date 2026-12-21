import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GenerateSlogansDto, UpdateSloganDto } from './slogans.dto';

describe('retouche du texte d’un slogan', () => {
  it('réduit les blancs internes avant stockage', async () => {
    const dto = plainToInstance(UpdateSloganDto, { text: '  Des comptes\n\n justes,\t chaque jour.  ' });
    expect(dto.text).toBe('Des comptes justes, chaque jour.');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse un texte fait seulement d’espaces', async () => {
    const dto = plainToInstance(UpdateSloganDto, { text: '   \n\t ' });
    expect(dto.text).toBe('');
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});

describe('génération de slogans', () => {
  it('normalise ton, type et langue collés avant validation', async () => {
    const dto = plainToInstance(GenerateSlogansDto, {
      tone: ' inspiring ',
      kind: 'Devise',
      language: 'fr-FR',
    });
    expect(dto.tone).toBe('INSPIRING');
    expect(dto.kind).toBe('DEVISE');
    expect(dto.language).toBe('fr');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('des espaces seuls valent les défauts, une valeur inconnue reste refusée', async () => {
    const dto = plainToInstance(GenerateSlogansDto, { tone: '  ', kind: ' ', language: ' ' });
    expect(dto.tone).toBeUndefined();
    expect(dto.kind).toBeUndefined();
    expect(dto.language).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(GenerateSlogansDto, { tone: 'drole' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});
