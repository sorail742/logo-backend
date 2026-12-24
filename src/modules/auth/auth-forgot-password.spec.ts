import { AuthService } from './auth.service';

/** Mot de passe oublié : délai de renvoi par compte, réponse toujours identique. */
describe('AuthService.forgotPassword', () => {
  const user = { id: 'u1', email: 'a@exemple.gn', deletedAt: null, passwordHash: 'h' };

  function build(redisSet: jest.Mock) {
    const mail = { sendPasswordReset: jest.fn().mockResolvedValue(undefined) };
    const service = new AuthService(
      { user: { findUnique: jest.fn().mockResolvedValue(user) } } as never,
      {} as never,
      {} as never,
      { signAsync: jest.fn().mockResolvedValue('jeton') } as never,
      { get: jest.fn(), getOrThrow: jest.fn().mockReturnValue('secret') } as never,
      mail as never,
      { set: redisSet } as never,
    );
    return { service, mail };
  }

  it('envoie le premier e-mail et pose le délai de 60 s', async () => {
    const set = jest.fn().mockResolvedValue('OK');
    const { service, mail } = build(set);
    await service.forgotPassword('A@exemple.gn');
    expect(set).toHaveBeenCalledWith('reset-mail:u1', '1', 'EX', 60, 'NX');
    expect(mail.sendPasswordReset).toHaveBeenCalledTimes(1);
  });

  it('ne renvoie rien pendant le délai, sans erreur visible', async () => {
    const { service, mail } = build(jest.fn().mockResolvedValue(null));
    await expect(service.forgotPassword('a@exemple.gn')).resolves.toBeUndefined();
    expect(mail.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('envoie quand même si Redis est indisponible', async () => {
    const { service, mail } = build(jest.fn().mockRejectedValue(new Error('redis')));
    await service.forgotPassword('a@exemple.gn');
    expect(mail.sendPasswordReset).toHaveBeenCalledTimes(1);
  });
});
