import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCommentDto, ListCommentsDto } from './comments.dto';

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

  it('type collé en minuscules normalisé, inconnu refusé, filtre blanc = absent', async () => {
    const dto = plainToInstance(CreateCommentDto, { ...base, targetType: ' logo ', body: 'Beau.' });
    expect(dto.targetType).toBe('LOGO');
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(CreateCommentDto, { ...base, targetType: 'photo', body: 'Beau.' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
    const list = plainToInstance(ListCommentsDto, { targetType: '   ' });
    expect(list.targetType).toBeUndefined();
    expect(await validate(list)).toHaveLength(0);
  });
});

describe('identifiants de commentaire collés', () => {
  it('cible et parent trimés en minuscules, parent blanc = absent, illisible refusé', async () => {
    const dto = plainToInstance(CreateCommentDto, {
      targetType: 'PROJECT',
      targetId: '  AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA\n',
      body: 'Beau.',
      parentId: '   ',
    });
    expect(dto.targetId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(dto.parentId).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(CreateCommentDto, { ...base, targetId: ' pas-un-id ', body: 'Beau.' });
    expect((await validate(bad)).length).toBeGreaterThan(0);
    const list = plainToInstance(ListCommentsDto, { targetId: '  ' });
    expect(list.targetId).toBeUndefined();
    expect(await validate(list)).toHaveLength(0);
  });
});

describe('épingle de commentaire', () => {
  it('pageId trimé (casse conservée), pageId blanc refusé', async () => {
    const dto = plainToInstance(CreateCommentDto, { ...base, body: 'Ici.', anchor: { pageId: '  Page-1\n', x: 0.5, y: 0.25 } });
    expect(dto.anchor?.pageId).toBe('Page-1');
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(CreateCommentDto, { ...base, body: 'Ici.', anchor: { pageId: '   ', x: 0.5, y: 0.25 } });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});
