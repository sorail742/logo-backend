import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WorkspaceRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length } from 'class-validator';

/** Nom relu partout (barre latérale, en-tête de l’espace) = nom stocké : blancs réduits. */
const normalizeName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** E-mail d’invitation collé avec espaces/majuscules : forme canonique du compte invité ; espaces seuls = lien. */
const normalizeInvitationEmail = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const email = value.trim().toLowerCase();
  return email === '' ? undefined : email;
};

export class CreateWorkspaceDto {
  @ApiProperty({ example: 'Association Jeunesse Verte' })
  @Transform(normalizeName)
  @IsString()
  @Length(2, 80)
  name: string;
}

export class UpdateWorkspaceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeName)
  @IsString()
  @Length(2, 80)
  name?: string;

  @ApiPropertyOptional({ description: 'Les lecteurs peuvent télécharger fichiers et exports (§3)' })
  @IsOptional()
  @IsBoolean()
  viewerDownloads?: boolean;
}

export class DeleteWorkspaceDto {
  @ApiProperty({ description: 'Nom exact de l’espace, en confirmation' })
  @Transform(normalizeName)
  @IsString()
  @Length(1, 80)
  confirm: string;
}

const normalizeRole = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const INVITABLE_ROLES = [WorkspaceRole.EDITOR, WorkspaceRole.VIEWER] as const;

export class CreateInvitationDto {
  @ApiPropertyOptional({
    description: 'Absent : crée un lien d’invitation réutilisable jusqu’à expiration',
  })
  @IsOptional()
  @Transform(normalizeInvitationEmail)
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ description: 'Créer un lien d’invitation même si une adresse est fournie' })
  @IsOptional()
  @IsBoolean()
  asLink?: boolean;

  @ApiProperty({ enum: INVITABLE_ROLES })
  @Transform(normalizeRole)
  @IsIn(INVITABLE_ROLES)
  role: WorkspaceRole;
}

export class UpdateMemberDto {
  @ApiProperty({ enum: WorkspaceRole })
  @Transform(normalizeRole)
  @IsIn(Object.values(WorkspaceRole))
  role: WorkspaceRole;
}
