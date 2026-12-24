import { RdapClient } from './rdap.client';

const bootstrap = (services: unknown) =>
  new Response(JSON.stringify({ services }), {
    headers: { 'content-type': 'application/json' },
  });

describe('client RDAP', () => {
  const fetchMock = jest.spyOn(global, 'fetch');
  afterEach(() => fetchMock.mockReset());

  it('trouve le serveur du registre puis lit le statut', async () => {
    fetchMock
      .mockResolvedValueOnce(bootstrap([[['com'], ['https://rdap.example/']]]))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(new RdapClient().lookup('marka.com')).resolves.toEqual({
      status: 'AVAILABLE',
      server: 'https://rdap.example/',
    });
  });

  it('amorçage démesuré ou illisible : UNKNOWN, jamais AVAILABLE', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(`{"services":[["${'x'.repeat(2 * 1024 * 1024)}"]]}`),
    );
    const result = await new RdapClient().lookup('marka.com');
    expect(result.status).toBe('UNKNOWN');

    fetchMock.mockResolvedValueOnce(bootstrap('pas un tableau'));
    const again = await new RdapClient().lookup('marka.com');
    expect(again.status).toBe('UNKNOWN');
  });
});
