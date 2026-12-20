import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SaveVersionDto } from './logos.dto';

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
