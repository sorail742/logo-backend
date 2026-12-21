import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ShareKitDto } from './brand-kits.dto';

describe('brand-kits.dto', () => {
  it('mot de passe trimé aux bords, espaces internes conservés', async () => {
    const dto = plainToInstance(ShareKitDto, { enabled: true, password: '  mon mot  ' });
    expect(dto.password).toBe('mon mot');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('mot de passe fait d’espaces = absent, trop court après trim refusé', async () => {
    const blank = plainToInstance(ShareKitDto, { enabled: true, password: '    ' });
    expect(blank.password).toBeUndefined();
    expect(await validate(blank)).toHaveLength(0);
    const short = plainToInstance(ShareKitDto, { enabled: true, password: '  abc ' });
    expect((await validate(short)).length).toBeGreaterThan(0);
  });

  it('expiration collée trimée, espaces seuls = lien permanent, date illisible refusée', async () => {
    const dto = plainToInstance(ShareKitDto, { enabled: true, expiresAt: '  2030-01-01T00:00:00.000Z  ' });
    expect(dto.expiresAt).toBe('2030-01-01T00:00:00.000Z');
    expect(await validate(dto)).toHaveLength(0);
    const blank = plainToInstance(ShareKitDto, { enabled: true, expiresAt: '   ' });
    expect(blank.expiresAt).toBeNull();
    expect(await validate(blank)).toHaveLength(0);
    const bad = plainToInstance(ShareKitDto, { enabled: true, expiresAt: ' demain ' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });

  it('révocation jamais bloquée par un mot de passe ou une date périmés', async () => {
    const dto = plainToInstance(ShareKitDto, {
      enabled: false,
      password: ' ab ',
      expiresAt: ' demain ',
    });
    expect(await validate(dto)).toHaveLength(0);
  });
});
