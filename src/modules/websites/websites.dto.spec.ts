import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AddWebsiteMediaDto } from './websites.dto';

const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';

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
