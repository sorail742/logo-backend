import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CursorPaginationDto } from './pagination.dto';

describe('pagination par curseur', () => {
  it('normalise un curseur et une limite collés', async () => {
    const dto = plainToInstance(CursorPaginationDto, {
      cursor: '  550E8400-E29B-41D4-A716-446655440000 ',
      limit: ' 20 ',
    });
    expect(dto.cursor).toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(dto.limit).toBe(20);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('traite curseur et limite vides comme absents, refuse le texte illisible', async () => {
    const empty = plainToInstance(CursorPaginationDto, { cursor: '   ', limit: '  ' });
    expect(empty.cursor).toBeUndefined();
    expect(empty.limit).toBe(20);
    expect(await validate(empty)).toHaveLength(0);
    const bad = plainToInstance(CursorPaginationDto, { cursor: 'pas-un-id', limit: 'beaucoup' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});
