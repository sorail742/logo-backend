import { createHash } from 'node:crypto';
import { PasswordService } from './password.service';

describe('PasswordService — mots de passe compromis', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  it('mot de passe présent dans les fuites : refusé', async () => {
    const password = 'motdepasse123';
    const suffix = createHash('sha1').update(password).digest('hex').toUpperCase().slice(5);
    global.fetch = (async () =>
      new Response(`${suffix}:42\n${'A'.repeat(35)}:0\n`)) as unknown as typeof fetch;
    await expect(new PasswordService().assertStrong(password)).rejects.toThrow(/fuites/);
  });

  it('réponse démesurée annoncée : non bloquant, comme un service indisponible', async () => {
    global.fetch = (async () =>
      new Response('x', {
        headers: { 'content-length': String(50 * 1024 * 1024) },
      })) as unknown as typeof fetch;
    await expect(new PasswordService().assertStrong('motdepasse123')).resolves.toBeUndefined();
  });
});
