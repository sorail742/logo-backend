import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateMeDto } from '../../users/users.controller';
import {
  ForgotPasswordDto,
  GoogleLoginDto,
  LoginDto,
  OtpVerifyDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
  TotpCodeDto,
} from './auth.dto';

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

describe('e-mail', () => {
  it('trimé et en minuscules avant validation, inscription/connexion/oubli', async () => {
    const register = plainToInstance(RegisterDto, {
      email: '  Aissatou@Example.ORG ',
      password: 'motdepasse',
      fullName: 'Aïssatou Diallo',
    });
    expect(register.email).toBe('aissatou@example.org');
    expect(await validate(register)).toHaveLength(0);
    const login = plainToInstance(LoginDto, { email: '\tSORY@Example.org\n', password: 'x' });
    expect(login.email).toBe('sory@example.org');
    expect(await validate(login)).toHaveLength(0);
    const forgot = plainToInstance(ForgotPasswordDto, { email: '  Sory@Example.org ' });
    expect(forgot.email).toBe('sory@example.org');
    expect(await validate(forgot)).toHaveLength(0);
  });

  it('un e-mail fait d’espaces reste refusé', async () => {
    const dto = plainToInstance(ForgotPasswordDto, { email: '   ' });
    expect(dto.email).toBe('');
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});

describe('codes d’authentification', () => {
  it('retire les espaces d’un code collé et les séparateurs du téléphone', async () => {
    const totp = plainToInstance(TotpCodeDto, { code: ' 123 456 ' });
    expect(totp.code).toBe('123456');
    expect(await validate(totp)).toHaveLength(0);
    const otp = plainToInstance(OtpVerifyDto, { phone: '+224 624-28-48-74', code: '123 456' });
    expect(otp.phone).toBe('+224624284874');
    expect(otp.code).toBe('123456');
    expect(await validate(otp)).toHaveLength(0);
  });

  it('normalise le code de connexion collé, vide = absent, et trime les jetons', async () => {
    const login = plainToInstance(LoginDto, { email: 'sory@example.org', password: 'x', totpCode: ' 123 456 ' });
    expect(login.totpCode).toBe('123456');
    expect(await validate(login)).toHaveLength(0);
    const backup = plainToInstance(GoogleLoginDto, { idToken: '  jeton.google\n', totpCode: 'ABCD EFGH' });
    expect(backup.idToken).toBe('jeton.google');
    expect(backup.totpCode).toBe('abcdefgh');
    expect(await validate(backup)).toHaveLength(0);
    const empty = plainToInstance(LoginDto, { email: 'sory@example.org', password: 'x', totpCode: '  ' });
    expect(empty.totpCode).toBeUndefined();
    expect(await validate(empty)).toHaveLength(0);
    expect(plainToInstance(TokenDto, { token: '\n jeton.verif ' }).token).toBe('jeton.verif');
    const reset = plainToInstance(ResetPasswordDto, { token: ' jeton.reset\t', password: 'motdepasse1' });
    expect(reset.token).toBe('jeton.reset');
    expect(await validate(reset)).toHaveLength(0);
  });

  it('refuse un code de connexion illisible et un jeton vide après normalisation', async () => {
    const bad = plainToInstance(LoginDto, { email: 'sory@example.org', password: 'x', totpCode: '12 34' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
    expect((await validate(plainToInstance(TokenDto, { token: '   ' }))).length).toBeGreaterThan(0);
    expect((await validate(plainToInstance(GoogleLoginDto, { idToken: ' ' }))).length).toBeGreaterThan(0);
  });

  it('borne les jetons à 8192 caractères, refus propre avant vérification', async () => {
    const ok = 'a'.repeat(8192);
    const tooLong = 'a'.repeat(8193);
    expect(await validate(plainToInstance(GoogleLoginDto, { idToken: ok }))).toHaveLength(0);
    expect((await validate(plainToInstance(GoogleLoginDto, { idToken: tooLong }))).length).toBeGreaterThan(0);
    expect((await validate(plainToInstance(TokenDto, { token: tooLong }))).length).toBeGreaterThan(0);
    expect(
      (await validate(plainToInstance(ResetPasswordDto, { token: tooLong, password: 'motdepasse1' }))).length,
    ).toBeGreaterThan(0);
  });

  it('refuse toujours un code ou un téléphone invalides après normalisation', async () => {
    expect((await validate(plainToInstance(TotpCodeDto, { code: '12 34' }))).length).toBeGreaterThan(0);
    expect(
      (await validate(plainToInstance(OtpVerifyDto, { phone: '624 28 48', code: 'abcdef' }))).length,
    ).toBeGreaterThan(0);
  });
});

describe('locale et pays', () => {
  it('normalise locale collée et pays en minuscules, inscription comme profil', async () => {
    const register = plainToInstance(RegisterDto, {
      email: 'aissatou@example.org',
      password: 'mot-de-passe-1',
      fullName: 'Aïssatou Diallo',
      locale: ' FR-fr ',
    });
    expect(register.locale).toBe('fr');
    expect(await validate(register)).toHaveLength(0);
    const patch = plainToInstance(UpdateMeDto, { locale: 'en_US', country: ' gn ' });
    expect(patch.locale).toBe('en');
    expect(patch.country).toBe('GN');
    expect(await validate(patch)).toHaveLength(0);
  });

  it('espaces seuls = champ absent, locale/pays invalides toujours refusés', async () => {
    const patch = plainToInstance(UpdateMeDto, { locale: '  ', country: ' ' });
    expect(patch.locale).toBeUndefined();
    expect(patch.country).toBeUndefined();
    expect(await validate(patch)).toHaveLength(0);
    expect((await validate(plainToInstance(UpdateMeDto, { locale: 'de' }))).length).toBeGreaterThan(0);
    expect((await validate(plainToInstance(UpdateMeDto, { country: 'GIN' }))).length).toBeGreaterThan(0);
  });
});
