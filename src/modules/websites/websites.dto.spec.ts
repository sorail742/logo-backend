import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AddWebsiteMediaDto, SiteMessageDto, UpdateWebsiteDto } from './websites.dto';

const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';

describe('adresse publique du site', () => {
  it('normalise accents, majuscules et séparateurs collés', async () => {
    const dto = plainToInstance(UpdateWebsiteDto, { slug: '  Café__Conakry ! ' });
    expect(dto.slug).toBe('cafe-conakry');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('une adresse faite de séparateurs devient vide, refusée par le service', async () => {
    const dto = plainToInstance(UpdateWebsiteDto, { slug: ' -- !! ' });
    expect(dto.slug).toBe('');
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('texte alternatif des images de site', () => {
  it('réduit les blancs internes avant validation', async () => {
    const dto = plainToInstance(AddWebsiteMediaDto, {
      dataUrl,
      alt: '  Boutique\n  de\tConakry  ',
    });
    expect(dto.alt).toBe('Boutique de Conakry');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('espaces seuls = alt vide (image décorative), toujours valide', async () => {
    const dto = plainToInstance(AddWebsiteMediaDto, { dataUrl, alt: '   \n\t ' });
    expect(dto.alt).toBe('');
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('message du formulaire de contact', () => {
  it('réduit les blancs du nom et du téléphone, trime e-mail et message', async () => {
    const dto = plainToInstance(SiteMessageDto, {
      name: '  Aïcha\n  Diallo ',
      email: '  Aicha.Diallo@Example.COM ',
      phone: ' +224\n 624  28 ',
      message: '  Bonjour,\n\nje veux un devis.  ',
    });
    expect(dto.name).toBe('Aïcha Diallo');
    expect(dto.email).toBe('aicha.diallo@example.com');
    expect(dto.phone).toBe('+224 624 28');
    expect(dto.message).toBe('Bonjour,\n\nje veux un devis.');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('nom ou message fait d’espaces refusé, téléphone d’espaces = absent', async () => {
    const dto = plainToInstance(SiteMessageDto, { name: '  ', email: '  ', phone: ' \n ', message: ' \t ' });
    expect(dto.email).toBe('');
    expect(dto.phone).toBe('');
    const errors = await validate(dto);
    expect(errors.map((e) => e.property).sort()).toEqual(['message', 'name']);
  });
});

describe('logo affiché du site collé', () => {
  it('identifiant trimé en minuscules, espaces seuls = absent, null conservé', async () => {
    const dto = plainToInstance(UpdateWebsiteDto, { logoId: '  AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA ' });
    expect(dto.logoId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(await validate(dto)).toHaveLength(0);
    expect(plainToInstance(UpdateWebsiteDto, { logoId: '   ' }).logoId).toBeUndefined();
    expect(plainToInstance(UpdateWebsiteDto, { logoId: null }).logoId).toBeNull();
  });
});
