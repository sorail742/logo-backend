import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListTemplatesDto, SearchIconsDto, SearchPhotosDto } from './library.controller';

describe('requêtes bibliothèque collées', () => {
  it('normalise recherche, type de modèle, orientation et locale avant validation', async () => {
    const icons = plainToInstance(SearchIconsDto, { q: '  école\n primaire  ' });
    expect(icons.q).toBe('école primaire');
    expect(await validate(icons)).toHaveLength(0);

    const templates = plainToInstance(ListTemplatesDto, { kind: ' stamp ' });
    expect(templates.kind).toBe('STAMP');
    expect(await validate(templates)).toHaveLength(0);

    const photos = plainToInstance(SearchPhotosDto, {
      q: '  marché\tcoloré ',
      orientation: ' Portrait ',
      locale: ' FR ',
    });
    expect(photos.q).toBe('marché coloré');
    expect(photos.orientation).toBe('portrait');
    expect(photos.locale).toBe('fr');
    expect(await validate(photos)).toHaveLength(0);
  });

  it('espaces seuls = filtres absents, valeurs inconnues refusées', async () => {
    const photos = plainToInstance(SearchPhotosDto, { q: '   ', orientation: ' ', locale: '\n' });
    expect(photos.q).toBeUndefined();
    expect(photos.orientation).toBeUndefined();
    expect(photos.locale).toBeUndefined();
    expect(await validate(photos)).toHaveLength(0);

    const templates = plainToInstance(ListTemplatesDto, { kind: '  ' });
    expect(templates.kind).toBeUndefined();
    expect(await validate(templates)).toHaveLength(0);

    const invalid = plainToInstance(SearchPhotosDto, { orientation: 'diagonal', locale: 'gn' });
    expect(await validate(invalid)).not.toHaveLength(0);
  });
});
