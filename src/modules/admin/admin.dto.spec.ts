import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdminListUsersDto,
  AdjustCreditsDto,
  AuditQueryDto,
  BlockedTermDto,
  AdminUpdateUserDto,
  CreditRequestDecisionDto,
  ListCreditRequestsDto,
  ReviewSignatureDto,
} from './admin.dto';

const workspaceId = '00000000-0000-4000-8000-000000000000';

describe('motifs et notes d’administration', () => {
  it('réduit les blancs internes avant validation (motif, notes, terme bloqué)', async () => {
    const adjust = plainToInstance(AdjustCreditsDto, {
      workspaceId,
      delta: 10,
      reason: '  Geste\n commercial\t approuvé  ',
    });
    expect(adjust.reason).toBe('Geste commercial approuvé');
    expect(await validate(adjust)).toHaveLength(0);

    const decision = plainToInstance(CreditRequestDecisionDto, {
      approve: false,
      note: '  Motif\n insuffisant  ',
    });
    expect(decision.note).toBe('Motif insuffisant');
    expect(await validate(decision)).toHaveLength(0);

    const review = plainToInstance(ReviewSignatureDto, {
      decision: 'REJECT',
      note: '  Cachet\n non conforme  ',
    });
    expect(review.note).toBe('Cachet non conforme');
    expect(await validate(review)).toHaveLength(0);

    const term = plainToInstance(BlockedTermDto, {
      term: '  terme\n officiel  ',
      language: ' FR ',
      scope: 'STAMP',
    });
    expect(term.term).toBe('terme officiel');
    expect(term.language).toBe('fr');
    expect(await validate(term)).toHaveLength(0);
  });

  it('espaces seuls : motif et terme refusés, notes absentes', async () => {
    const adjust = plainToInstance(AdjustCreditsDto, { workspaceId, delta: 10, reason: '     ' });
    expect(adjust.reason).toBe('');
    expect(await validate(adjust)).not.toHaveLength(0);

    const term = plainToInstance(BlockedTermDto, { term: '  ', language: 'fr', scope: 'NAME' });
    expect(await validate(term)).not.toHaveLength(0);

    const decision = plainToInstance(CreditRequestDecisionDto, { approve: true, note: '  \n\t ' });
    expect(decision.note).toBeUndefined();
    expect(await validate(decision)).toHaveLength(0);

    const review = plainToInstance(ReviewSignatureDto, { decision: 'APPROVE', note: '   ' });
    expect(review.note).toBeUndefined();
    expect(await validate(review)).toHaveLength(0);
  });
});

describe('recherche et filtres d’administration', () => {
  it('réduit les blancs internes (recherche utilisateurs, filtres d’audit)', async () => {
    const users = plainToInstance(AdminListUsersDto, { q: '  Sory\n Keita\t ' });
    expect(users.q).toBe('Sory Keita');
    expect(await validate(users)).toHaveLength(0);

    const audit = plainToInstance(AuditQueryDto, {
      action: ' credits.adjust ',
      entityType: ' Workspace ',
      entityId: ' abc\n123 ',
    });
    expect(audit.action).toBe('credits.adjust');
    expect(audit.entityType).toBe('Workspace');
    expect(audit.entityId).toBe('abc 123');
    expect(await validate(audit)).toHaveLength(0);
  });

  it('espaces seuls = filtre absent, pas une recherche vide', async () => {
    const users = plainToInstance(AdminListUsersDto, { q: '  \n\t ' });
    expect(users.q).toBeUndefined();
    expect(await validate(users)).toHaveLength(0);

    const audit = plainToInstance(AuditQueryDto, { action: '   ', entityType: ' ', entityId: '\t' });
    expect(audit.action).toBeUndefined();
    expect(audit.entityType).toBeUndefined();
    expect(audit.entityId).toBeUndefined();
    expect(await validate(audit)).toHaveLength(0);
  });
});

describe('énumérations d’administration collées', () => {
  it('normalise rôle, statut, portée et décision en majuscules', async () => {
    const users = plainToInstance(AdminListUsersDto, { role: ' admin ', suspended: ' TRUE ' });
    expect(users.role).toBe('ADMIN');
    expect(users.suspended).toBe(true);
    expect(await validate(users)).toHaveLength(0);

    const update = plainToInstance(AdminUpdateUserDto, { role: 'super_admin' });
    expect(update.role).toBe('SUPER_ADMIN');
    expect(await validate(update)).toHaveLength(0);

    const requests = plainToInstance(ListCreditRequestsDto, { status: 'Pending' });
    expect(requests.status).toBe('PENDING');
    expect(await validate(requests)).toHaveLength(0);

    const term = plainToInstance(BlockedTermDto, { term: 'officiel', language: 'fr', scope: ' stamp ' });
    expect(term.scope).toBe('STAMP');
    expect(await validate(term)).toHaveLength(0);

    const review = plainToInstance(ReviewSignatureDto, { decision: 'approve' });
    expect(review.decision).toBe('APPROVE');
    expect(await validate(review)).toHaveLength(0);
  });

  it('espaces seuls = absent ; valeurs inconnues et booléen illisible refusés', async () => {
    const users = plainToInstance(AdminListUsersDto, { role: '   ', suspended: ' ' });
    expect(users.role).toBeUndefined();
    expect(users.suspended).toBeUndefined();
    expect(await validate(users)).toHaveLength(0);

    const requests = plainToInstance(ListCreditRequestsDto, { status: ' ' });
    expect(requests.status).toBeUndefined();
    expect(await validate(requests)).toHaveLength(0);

    const badRole = plainToInstance(AdminUpdateUserDto, { role: 'owner' });
    expect(await validate(badRole)).not.toHaveLength(0);

    const badBool = plainToInstance(AdminListUsersDto, { suspended: 'oui' });
    expect(await validate(badBool)).not.toHaveLength(0);

    const badDecision = plainToInstance(ReviewSignatureDto, { decision: 'maybe' });
    expect(await validate(badDecision)).not.toHaveLength(0);
  });
});

describe('delta d’ajustement de crédits', () => {
  it('refuse zéro, les fractions et les valeurs hors Int32', async () => {
    for (const delta of [0, 1.5, 2_147_483_648, -2_147_483_648]) {
      const dto = plainToInstance(AdjustCreditsDto, { workspaceId, delta, reason: 'Motif valide' });
      expect(await validate(dto)).not.toHaveLength(0);
    }
    const ok = plainToInstance(AdjustCreditsDto, { workspaceId, delta: -10, reason: 'Motif valide' });
    expect(await validate(ok)).toHaveLength(0);
  });
});
