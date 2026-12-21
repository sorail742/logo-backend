import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateInvitationDto, CreateWorkspaceDto, DeleteWorkspaceDto, UpdateMemberDto, UpdateWorkspaceDto } from './workspaces.dto';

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

describe('e-mail d’invitation', () => {
  it('trim et minuscules avant validation, comme l’e-mail du compte', async () => {
    const dto = plainToInstance(CreateInvitationDto, { email: '  Aissatou@Example.ORG ', role: 'EDITOR' });
    expect(dto.email).toBe('aissatou@example.org');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('un e-mail fait d’espaces vaut invitation par lien, pas une erreur', async () => {
    const dto = plainToInstance(CreateInvitationDto, { email: '   ', role: 'VIEWER' });
    expect(dto.email).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('rôle d’espace', () => {
  it('trim et majuscules avant validation, invitation comme membre', async () => {
    const dto = plainToInstance(CreateInvitationDto, { role: ' editor ' });
    expect(dto.role).toBe('EDITOR');
    expect(await validate(dto)).toHaveLength(0);
    const patch = plainToInstance(UpdateMemberDto, { role: 'viewer' });
    expect(patch.role).toBe('VIEWER');
    expect(await validate(patch)).toHaveLength(0);
  });

  it('refuse toujours un rôle inconnu ou non invitable', async () => {
    expect((await validate(plainToInstance(CreateInvitationDto, { role: 'owner' }))).length).toBeGreaterThan(0);
    expect((await validate(plainToInstance(UpdateMemberDto, { role: 'admin' }))).length).toBeGreaterThan(0);
  });
});
