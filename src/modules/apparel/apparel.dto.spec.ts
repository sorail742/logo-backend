import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateApparelDesignDto, UpdateApparelDesignDto } from './apparel.dto';

const base = {
  templateId: '00000000-0000-4000-8000-000000000000',
  technique: 'DTF',
  garmentColor: '#0B3D91',
};

describe('nom de création textile', () => {
  it('réduit les blancs internes avant validation, création et renommage', async () => {
    const created = plainToInstance(CreateApparelDesignDto, {
      ...base,
      name: '  Maillot\n domicile\t 2026  ',
    });
    expect(created.name).toBe('Maillot domicile 2026');
    expect(await validate(created)).toHaveLength(0);

    const renamed = plainToInstance(UpdateApparelDesignDto, { name: '  Tenue\n extérieure  ' });
    expect(renamed.name).toBe('Tenue extérieure');
    expect(await validate(renamed)).toHaveLength(0);
  });

  it('refuse un nom fait seulement d’espaces', async () => {
    const created = plainToInstance(CreateApparelDesignDto, { ...base, name: '   \n\t ' });
    expect(created.name).toBe('');
    expect(await validate(created)).not.toHaveLength(0);

    const renamed = plainToInstance(UpdateApparelDesignDto, { name: '   ' });
    expect(await validate(renamed)).not.toHaveLength(0);
  });
});
