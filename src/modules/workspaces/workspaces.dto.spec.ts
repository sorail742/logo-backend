import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateWorkspaceDto, DeleteWorkspaceDto, UpdateWorkspaceDto } from './workspaces.dto';

describe('nom d’espace', () => {
  it('réduit les blancs du nom avant stockage, à la création comme au renommage', async () => {
    const dto = plainToInstance(CreateWorkspaceDto, { name: '  Association\n  Jeunesse   Verte ' });
    expect(dto.name).toBe('Association Jeunesse Verte');
    expect(await validate(dto)).toHaveLength(0);
    const patch = plainToInstance(UpdateWorkspaceDto, { name: ' Studio\t Kaloum ' });
    expect(patch.name).toBe('Studio Kaloum');
    expect(await validate(patch)).toHaveLength(0);
    const confirm = plainToInstance(DeleteWorkspaceDto, { confirm: ' Association  Jeunesse\nVerte ' });
    expect(confirm.confirm).toBe('Association Jeunesse Verte');
    expect(await validate(confirm)).toHaveLength(0);
  });

  it('refuse un nom fait seulement d’espaces', async () => {
    const dto = plainToInstance(CreateWorkspaceDto, { name: '   \n\t ' });
    expect(dto.name).toBe('');
    expect((await validate(dto)).length).toBeGreaterThan(0);
    const patch = plainToInstance(UpdateWorkspaceDto, { name: '   ' });
    expect((await validate(patch)).length).toBeGreaterThan(0);
  });
});
