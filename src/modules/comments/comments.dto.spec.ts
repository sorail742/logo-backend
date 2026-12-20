import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCommentDto } from './comments.dto';

const base = { targetType: 'PROJECT', targetId: '11111111-1111-4111-8111-111111111111' };

describe('texte de commentaire', () => {
  it('retire les blancs des bords en conservant les paragraphes internes', async () => {
    const dto = plainToInstance(CreateCommentDto, { ...base, body: '  Beau logo.\n\n  Version verte ?  ' });
    expect(dto.body).toBe('Beau logo.\n\n  Version verte ?');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('refuse un commentaire fait seulement d’espaces', async () => {
    const dto = plainToInstance(CreateCommentDto, { ...base, body: '   \n\t ' });
    expect(dto.body).toBe('');
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});
