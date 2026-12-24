import {
  presentWebsiteEnvelope,
  toWebsiteBrandDto,
  toWebsiteMediaDto,
  toWebsiteMessageDto,
} from './websites.presenter';

describe('websites presenter', () => {
  it('borne un média relu et ne laisse sortir ni clé de stockage ni parent', () => {
    const dto = toWebsiteMediaDto(
      {
        id: 'm1',
        websiteId: 'w1',
        storageKey: 'sites/w1/media/m1',
        mimeType: 'image/gif',
        sizeBytes: -5,
        alt: 'x'.repeat(300),
      },
      'https://api.example.test/api/v1/public/site-media/m1',
    );
    expect(dto).toEqual({
      id: 'm1',
      url: 'https://api.example.test/api/v1/public/site-media/m1',
      alt: 'x'.repeat(160),
      mimeType: 'image/png',
      sizeBytes: 0,
    });
    expect(toWebsiteMediaDto({ id: 'm2' }, 'javascript:alert(1)').url).toBe('');
  });

  it('borne un message reçu comme à la réception', () => {
    const dto = toWebsiteMessageDto({
      id: 'msg1',
      websiteId: 'w1',
      name: 'n'.repeat(200),
      email: '',
      phone: 'p'.repeat(80),
      message: 'm'.repeat(5000),
      readAt: 'pas une date',
      createdAt: new Date('2026-12-24T09:00:00Z'),
    });
    expect(dto.name).toHaveLength(120);
    expect(dto.email).toBeNull();
    expect(dto.phone).toHaveLength(40);
    expect(dto.message).toHaveLength(4000);
    expect(dto.readAt).toBeNull();
    expect(dto.createdAt).toBe('2026-12-24T09:00:00.000Z');
  });

  it('borne l’identité : SVG, dimensions et couleurs', () => {
    const dto = toWebsiteBrandDto({
      name: 'n'.repeat(300),
      logoId: 'logo1',
      assets: {
        logo: { color: { svg: '<svg/>', width: 400, height: -1 } },
        mark: {},
        colors: { primary: 'rouge', secondary: '#f59e0b', background: '#ffffff' },
        name: 'Marque',
      },
    });
    expect(dto.name).toHaveLength(200);
    expect(dto.assets.logo.color).toEqual({ svg: '<svg/>', width: 400, height: 0 });
    expect(dto.assets.logo.white).toEqual({ svg: '', width: 0, height: 0 });
    expect(dto.assets.colors.primary).toBe('#111827');
    expect(dto.assets.colors.secondary).toBe('#f59e0b');
  });

  it('borne l’enveloppe : adresse canonique, compteurs, booléens, liens', () => {
    const dto = presentWebsiteEnvelope(
      {
        id: 'w1',
        projectId: 'p1',
        slug: 'Café Conakry!',
        logoId: '',
        published: 'oui',
        publishedAt: 'pas une date',
        views: -3,
        html: '<html>page publiée</html>',
        createdAt: new Date('2026-12-24T09:00:00Z'),
        updatedAt: null,
      },
      {
        url: 'https://marka.example.test/site/cafe',
        formUrl: 'javascript:alert(1)',
        assetsUrl: '',
        unreadMessages: 2.5,
        displayedLogoId: 'logo1',
        free: undefined,
        dirty: 1,
      },
    );
    expect(dto.slug).toBe('');
    expect(dto.logoId).toBeNull();
    expect(dto.published).toBe(false);
    expect(dto.publishedAt).toBeNull();
    expect(dto.views).toBe(0);
    expect(dto.url).toBe('https://marka.example.test/site/cafe');
    expect(dto.formUrl).toBe('');
    expect(dto.unreadMessages).toBe(0);
    expect(dto.displayedLogoId).toBe('logo1');
    expect(dto.free).toBe(true);
    expect(dto.dirty).toBe(false);
    expect(dto).not.toHaveProperty('html');
  });
});
