import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateMeDto } from '../../users/users.controller';
import { RegisterDto } from './auth.dto';

describe('nom complet', () => {
  it('réduit les blancs du nom avant stockage, à l’inscription comme au profil', async () => {
    const dto = plainToInstance(RegisterDto, {
      email: 'aissatou@example.org',
      password: 'motdepasse-solide',
      fullName: '  Aïssatou\n  Diallo ',
    });
    expect(dto.fullName).toBe('Aïssatou Diallo');
    expect(await validate(dto)).toHaveLength(0);
    const patch = plainToInstance(UpdateMeDto, { fullName: ' Sory\t Keita ' });
    expect(patch.fullName).toBe('Sory Keita');
    expect(await validate(patch)).toHaveLength(0);
  });

  it('refuse un nom fait seulement d’espaces', async () => {
    const dto = plainToInstance(RegisterDto, {
      email: 'aissatou@example.org',
      password: 'motdepasse-solide',
      fullName: '   \n\t ',
    });
    expect(dto.fullName).toBe('');
    expect((await validate(dto)).length).toBeGreaterThan(0);
    const patch = plainToInstance(UpdateMeDto, { fullName: '   ' });
    expect((await validate(patch)).length).toBeGreaterThan(0);
  });
});
