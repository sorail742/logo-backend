import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateMeDto } from './users.controller';

describe('users.dto', () => {
  it('avatar collé trimé, schéma et hôte canoniques, casse du chemin conservée', async () => {
    const dto = plainToInstance(UpdateMeDto, {
      avatarUrl: '  HTTPS://CDN.Exemple.GN/Photo.PNG  ',
    });
    expect(dto.avatarUrl).toBe('https://cdn.exemple.gn/Photo.PNG');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('avatar fait d’espaces = absent, http et texte illisible toujours refusés', async () => {
    const blank = plainToInstance(UpdateMeDto, { avatarUrl: '   ' });
    expect(blank.avatarUrl).toBeUndefined();
    expect(await validate(blank)).toHaveLength(0);
    const http = plainToInstance(UpdateMeDto, { avatarUrl: ' http://cdn.exemple.gn/a.png ' });
    expect((await validate(http)).length).toBeGreaterThan(0);
    const bad = plainToInstance(UpdateMeDto, { avatarUrl: ' pas une url ' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
    // null explicite = retirer l'avatar, conservé tel quel pour Prisma.
    const clear = plainToInstance(UpdateMeDto, { avatarUrl: null });
    expect(clear.avatarUrl).toBeNull();
    expect(await validate(clear)).toHaveLength(0);
  });

  it('avatar borné à 2048 caractères en forme canonique', async () => {
    const base = 'https://cdn.exemple.gn/';
    const ok = plainToInstance(UpdateMeDto, { avatarUrl: base + 'a'.repeat(2048 - base.length) });
    expect(ok.avatarUrl).toHaveLength(2048);
    expect(await validate(ok)).toHaveLength(0);
    const tooLong = plainToInstance(UpdateMeDto, {
      avatarUrl: base + 'a'.repeat(2049 - base.length),
    });
    expect((await validate(tooLong)).length).toBeGreaterThan(0);
  });
});
