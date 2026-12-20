import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateSloganDto } from './slogans.dto';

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
