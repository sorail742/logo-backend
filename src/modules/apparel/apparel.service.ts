import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApparelDesignStatus, PrintTechnique, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cleanPublicToken, randomToken } from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { REFERENCE_SIZE, RULES_DISCLAIMER } from './apparel-defaults';
import {
  checkDesign,
  checkRoster,
  Element,
  fitText,
  Issue,
  parseElementContent,
  parsePresetRules,
  parseRosterCsv,
  PresetRules,
  RosterRow,
  Zone,
} from './apparel-rules';
import {
  AdminRulePresetDto,
  AdminTemplateDto,
  CreateApparelDesignDto,
  DesignElementDto,
  JerseySheetDto,
  PrintShopDto,
  RosterEntryDto,
  UpdateApparelDesignDto,
} from './apparel.dto';
import {
  toDesignDto,
  toDesignSummaryDto,
  toPrintShopDto,
  toPublicProofDto,
  toRosterDto,
  toRulePresetDto,
  toTemplateDto,
} from './apparel.presenter';
import {
  layoutJerseySheet,
  type JerseySheetSize,
  type JerseyStyleId,
} from './jersey-sheet';

const DESIGN_INCLUDE = {
  template: { select: { id: true, name: true, category: true } },
  rulePreset: true,
  elements: { orderBy: { zIndex: 'asc' } },
  roster: { include: { entries: { orderBy: { number: 'asc' } } } },
} satisfies Prisma.ApparelDesignInclude;

/** Statuts qui exigent une nouvelle validation après toute modification. */
const LOCKED: ApparelDesignStatus[] = ['PROOF_SENT', 'APPROVED'];

@Injectable()
export class ApparelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  // ─── Planches maillots ───

  /**
   * Validation et mise en page d'une planche noms/numéros (papier blanc A4/A3, miroir presse).
   * Calcul pur borné, sans écriture : le front trace le SVG aux positions retournées.
   */
  jerseySheet(dto: JerseySheetDto) {
    return layoutJerseySheet({
      players: dto.players.map((p) => ({ name: (p.name ?? '').toUpperCase(), number: p.number })),
      styleId: dto.styleId as JerseyStyleId,
      fillColor: dto.fillColor,
      outlineColor: dto.outlineColor,
      numberHeightCm: dto.numberHeightCm,
      sheet: dto.sheet as JerseySheetSize,
      mirror: dto.mirror,
      nameArc: dto.nameArc,
    });
  }

  // ─── Supports et préréglages ───

  async templates() {
    const templates = await this.prisma.productTemplate.findMany({
      where: { isActive: true },
      include: { sizes: { orderBy: { sortOrder: 'asc' } }, zones: { orderBy: { key: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    return templates.map(toTemplateDto);
  }

  async template(id: string) {
    const template = await this.prisma.productTemplate.findUniqueOrThrow({
      where: { id },
      include: { sizes: { orderBy: { sortOrder: 'asc' } }, zones: { orderBy: { key: 'asc' } } },
    });
    return toTemplateDto(template);
  }

  async rulePresets() {
    const presets = await this.prisma.rulePreset.findMany({ orderBy: { name: 'asc' } });
    return { disclaimer: RULES_DISCLAIMER, presets: presets.map(toRulePresetDto) };
  }

  // ─── Tenues ───

  async createDesign(projectId: string, dto: CreateApparelDesignDto) {
    const template = await this.prisma.productTemplate.findUnique({
      where: { id: dto.templateId },
    });
    if (!template?.isActive) throw new BadRequestException('Support introuvable ou désactivé');
    if (dto.rulePresetId)
      await this.prisma.rulePreset.findUniqueOrThrow({ where: { id: dto.rulePresetId } });
    const design = await this.prisma.apparelDesign.create({
      data: { projectId, ...dto },
      include: DESIGN_INCLUDE,
    });
    return toDesignDto(design);
  }

  async listDesigns(projectId: string) {
    const designs = await this.prisma.apparelDesign.findMany({
      where: { projectId },
      include: {
        template: { select: { name: true, category: true } },
        _count: { select: { elements: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return designs.map(toDesignSummaryDto);
  }

  async getDesign(id: string) {
    const design = await this.prisma.apparelDesign.findUniqueOrThrow({
      where: { id },
      include: DESIGN_INCLUDE,
    });
    return toDesignDto(design);
  }

  async updateDesign(id: string, dto: UpdateApparelDesignDto) {
    const design = await this.prisma.apparelDesign.findUniqueOrThrow({ where: { id } });
    if (dto.rulePresetId)
      await this.prisma.rulePreset.findUniqueOrThrow({ where: { id: dto.rulePresetId } });
    const updated = await this.prisma.apparelDesign.update({
      where: { id },
      data: { ...dto, ...this.unlock(design.status) },
      include: DESIGN_INCLUDE,
    });
    return toDesignDto(updated);
  }

  async deleteDesign(id: string) {
    await this.prisma.apparelDesign.delete({ where: { id } });
  }

  /** Enregistre l'état complet de l'éditeur (remplacement). */
  async saveElements(id: string, elements: DesignElementDto[]) {
    const design = await this.prisma.apparelDesign.findUniqueOrThrow({
      where: { id },
      include: { template: { include: { zones: { select: { key: true } } } } },
    });
    const keys = new Set(design.template.zones.map((z) => z.key));
    const unknown = elements.filter((e) => !keys.has(e.zoneKey)).map((e) => e.zoneKey);
    if (unknown.length) {
      throw new BadRequestException(
        `Zones absentes de ce support : ${[...new Set(unknown)].join(', ')}`,
      );
    }

    await this.prisma.$transaction([
      this.prisma.designElement.deleteMany({ where: { designId: id } }),
      this.prisma.designElement.createMany({
        data: elements.map((e, i) => ({
          designId: id,
          zoneKey: e.zoneKey,
          kind: e.kind,
          content: e.content as Prisma.InputJsonValue,
          widthMm: e.widthMm,
          heightMm: e.heightMm,
          offsetXMm: e.offsetXMm,
          offsetYMm: e.offsetYMm,
          rotationDeg: e.rotationDeg ?? 0,
          zIndex: e.zIndex ?? i,
        })),
      }),
      this.prisma.apparelDesign.update({ where: { id }, data: this.unlock(design.status) }),
    ]);
    return this.getDesign(id);
  }

  /** Une tenue modifiée après envoi du BAT doit être revalidée. */
  private unlock(status: ApparelDesignStatus): Prisma.ApparelDesignUncheckedUpdateInput {
    return LOCKED.includes(status)
      ? { status: ApparelDesignStatus.DRAFT, approvedAt: null, proofToken: null }
      : {};
  }

  // ─── Contrôle de conformité (TEX-10, POST /check) ───

  async check(id: string, opts: { workspaceId?: string; printShopId?: string } = {}) {
    const design = await this.prisma.apparelDesign.findUniqueOrThrow({
      where: { id },
      include: {
        template: { include: { zones: true, sizes: true } },
        rulePreset: true,
        elements: true,
        roster: { include: { entries: true } },
      },
    });

    let minStrokeMm: Partial<Record<PrintTechnique, number>> | undefined;
    if (opts.printShopId) {
      const shop = await this.prisma.printShopProfile.findFirst({
        where: { id: opts.printShopId, ...(opts.workspaceId && { workspaceId: opts.workspaceId }) },
      });
      if (!shop) throw new NotFoundException('Profil atelier introuvable');
      minStrokeMm = (shop.minStrokeMm ?? undefined) as typeof minStrokeMm;
      if (!shop.techniques.includes(design.technique)) {
        throw new BadRequestException('Cet atelier ne propose pas la technique choisie');
      }
    }

    const preset = design.rulePreset ? parsePresetRules(design.rulePreset.rules) : null;
    const zones: Zone[] = design.template.zones;
    const elements: Element[] = design.elements.map((e) => ({
      ...e,
      content: parseElementContent(e.content),
    }));

    const issues: Issue[] = checkDesign({
      zones,
      elements,
      technique: design.technique,
      garmentColor: design.garmentColor,
      preset,
      minStrokeMm,
    });

    if (design.roster) {
      const entries = design.roster.entries;
      issues.push(
        ...checkRoster(
          entries,
          design.template.sizes.map((s) => s.label),
          preset,
        ),
      );
      issues.push(...this.checkNames(entries, zones, elements, preset));
    }

    const errors = issues.filter((i) => i.severity === 'error');
    return {
      ok: errors.length === 0,
      errors,
      warnings: issues.filter((i) => i.severity === 'warning'),
      disclaimer: design.rulePreset ? RULES_DISCLAIMER : undefined,
      referenceSize: REFERENCE_SIZE,
    };
  }

  /** Le nom le plus long doit tenir dans sa zone sans descendre sous le minimum (TEX-23). */
  private checkNames(
    entries: RosterRow[],
    zones: Zone[],
    elements: Element[],
    preset: PresetRules | null,
  ): Issue[] {
    const nameEl = elements.find((e) => e.kind === 'PLAYER_NAME');
    const zone = nameEl && zones.find((z) => z.key === nameEl.zoneKey);
    if (!nameEl || !zone) return [];
    const minHeight = preset?.names?.height?.min ?? 0;
    return entries.flatMap((e) => {
      const fit = fitText(e.displayName, zone.maxWidthMm, nameEl.heightMm, minHeight);
      if (fit.fits) return [];
      return [
        {
          code: 'NAME_TOO_LONG',
          severity: 'error' as const,
          zoneKey: zone.key,
          message: `« ${e.displayName} » ne tient pas dans ${zone.maxWidthMm} mm sans descendre sous ${minHeight / 10} cm : raccourcissez le nom imprimé`,
        },
      ];
    });
  }

  // ─── Effectif (TEX-40 à TEX-44) ───

  async getRoster(designId: string) {
    const roster = await this.prisma.teamRoster.findUnique({
      where: { designId },
      include: { entries: { orderBy: { number: 'asc' } } },
    });
    return toRosterDto(roster);
  }

  async importRoster(designId: string, csv: string, name?: string) {
    const { rows, errors } = parseRosterCsv(csv);
    if (errors.length)
      throw new UnprocessableEntityException({ message: 'Fichier d’effectif invalide', errors });
    return this.saveRoster(designId, name ?? 'Effectif', rows);
  }

  async saveRoster(designId: string, name: string, rows: (RosterRow | RosterEntryDto)[]) {
    const design = await this.prisma.apparelDesign.findUniqueOrThrow({
      where: { id: designId },
      include: { template: { include: { sizes: true } }, rulePreset: true },
    });
    // Blancs internes réduits aussi via l'import CSV, qui contourne le DTO :
    // le nom imprimé est relu sur le maillot et le BAT public.
    const clean = (v: string) => v.trim().replace(/\s+/g, ' ');
    const normalized: RosterRow[] = rows.map((r) => ({
      playerName: clean(r.playerName),
      displayName: clean(r.displayName),
      number: r.number?.trim() || null,
      size: clean(r.size).toUpperCase(),
      quantity: r.quantity ?? 1,
      role: r.role ? clean(r.role) || null : null,
    }));

    const issues = checkRoster(
      normalized,
      design.template.sizes.map((s) => s.label),
      design.rulePreset ? parsePresetRules(design.rulePreset.rules) : null,
    );
    if (issues.some((i) => i.severity === 'error')) {
      throw new UnprocessableEntityException({ message: 'Effectif non conforme', issues });
    }

    await this.prisma.$transaction(async (tx) => {
      const roster = await tx.teamRoster.upsert({
        where: { designId },
        create: { designId, name },
        update: { name },
      });
      await tx.rosterEntry.deleteMany({ where: { rosterId: roster.id } });
      await tx.rosterEntry.createMany({
        data: normalized.map((r) => ({ ...r, rosterId: roster.id, quantity: r.quantity ?? 1 })),
      });
    });

    const roster = await this.getRoster(designId);
    return { roster, summary: sizeSummary(normalized) };
  }

  // ─── BAT (TEX-37) ───

  async proof(designId: string, revoke = false) {
    const design = await this.prisma.apparelDesign.findUniqueOrThrow({ where: { id: designId } });
    if (revoke) {
      await this.prisma.apparelDesign.update({
        where: { id: designId },
        data: { proofToken: null, ...(design.status === 'PROOF_SENT' && { status: 'DRAFT' }) },
      });
      return { revoked: true };
    }
    if (design.status === 'APPROVED' || design.status === 'IN_PRODUCTION') {
      throw new ConflictException('Cette tenue est déjà approuvée');
    }
    const report = await this.check(designId);
    if (!report.ok) {
      throw new UnprocessableEntityException({
        message: 'Corrigez les erreurs avant d’envoyer le BAT',
        issues: report.errors,
      });
    }
    const token = design.proofToken ?? randomToken(24);
    await this.prisma.apparelDesign.update({
      where: { id: designId },
      data: { proofToken: token, status: 'PROOF_SENT' },
    });
    return { token, url: `${this.config.getOrThrow<string>('APP_URL')}/bat/${token}` };
  }

  async publicProof(rawToken: string) {
    const token = cleanPublicToken(rawToken);
    const design = await this.prisma.apparelDesign.findUnique({
      where: { proofToken: token },
      select: {
        name: true,
        technique: true,
        garmentColor: true,
        status: true,
        approvedAt: true,
        // Zones : la page du BAT place chaque élément sur le vêtement.
        template: {
          select: {
            name: true,
            category: true,
            views: true,
            zones: { orderBy: { key: 'asc' } },
          },
        },
        elements: { orderBy: { zIndex: 'asc' } },
        roster: {
          select: {
            name: true,
            entries: { select: { displayName: true, number: true, size: true, quantity: true } },
          },
        },
      },
    });
    if (!design) throw new NotFoundException('BAT introuvable ou révoqué');
    return toPublicProofDto(design);
  }

  /** Approbation horodatée et tracée (adresse IP, nom du signataire). */
  async approveProof(rawToken: string, approverName: string, ip: string) {
    const token = cleanPublicToken(rawToken);
    const design = await this.prisma.apparelDesign.findUnique({ where: { proofToken: token } });
    if (!design) throw new NotFoundException('BAT introuvable ou révoqué');
    if (design.status === 'APPROVED')
      return { status: design.status, approvedAt: design.approvedAt };
    if (design.status !== 'PROOF_SENT')
      throw new GoneException('Ce BAT n’est plus en attente d’approbation');

    const approvedAt = new Date();
    const updated = await this.prisma.apparelDesign.updateMany({
      where: { id: design.id, status: 'PROOF_SENT', proofToken: token },
      data: { status: 'APPROVED', approvedAt },
    });
    if (updated.count === 0) throw new GoneException('Ce BAT a été modifié entre-temps');

    await this.audit.log({
      actorId: null,
      action: 'apparel.proof.approve',
      entityType: 'ApparelDesign',
      entityId: design.id,
      after: { approverName, approvedAt },
      ip,
    });
    return { status: 'APPROVED', approvedAt };
  }

  // ─── Profils atelier (TEX-05) ───

  async printShops(workspaceId: string) {
    const shops = await this.prisma.printShopProfile.findMany({
      where: { workspaceId },
      orderBy: { name: 'asc' },
    });
    return shops.map(toPrintShopDto);
  }

  async createPrintShop(workspaceId: string, dto: PrintShopDto) {
    const data = toShopData(dto) as Omit<
      Prisma.PrintShopProfileUncheckedCreateInput,
      'workspaceId'
    >;
    const shop = await this.prisma.printShopProfile.create({ data: { ...data, workspaceId } });
    return toPrintShopDto(shop);
  }

  async updatePrintShop(workspaceId: string, id: string, dto: Partial<PrintShopDto>) {
    const shop = await this.prisma.printShopProfile.findFirst({ where: { id, workspaceId } });
    if (!shop) throw new NotFoundException('Profil atelier introuvable');
    const updated = await this.prisma.printShopProfile.update({
      where: { id },
      data: toShopData(dto),
    });
    return toPrintShopDto(updated);
  }

  // ─── Administration (TEX-04) ───

  async createTemplate(dto: AdminTemplateDto) {
    assertUniqueKeys(dto);
    const { sizes, zones, ...data } = dto;
    const template = await this.prisma.productTemplate.create({
      data: { ...data, sizes: { create: sizes }, zones: { create: zones.map(zoneData) } },
      include: { sizes: true, zones: true },
    });
    return toTemplateDto(template);
  }

  /** Remplace intégralement tailles et zones : un nouveau support sans déploiement. */
  async updateTemplate(id: string, dto: AdminTemplateDto) {
    assertUniqueKeys(dto);
    const { sizes, zones, ...data } = dto;
    const template = await this.prisma.$transaction(async (tx) => {
      await tx.productSize.deleteMany({ where: { templateId: id } });
      await tx.printZone.deleteMany({ where: { templateId: id } });
      return tx.productTemplate.update({
        where: { id },
        data: { ...data, sizes: { create: sizes }, zones: { create: zones.map(zoneData) } },
        include: { sizes: true, zones: true },
      });
    });
    return toTemplateDto(template);
  }

  async upsertRulePreset(dto: AdminRulePresetDto) {
    const data = { name: dto.name, rules: dto.rules as Prisma.InputJsonValue };
    const preset = await this.prisma.rulePreset.upsert({
      where: { code: dto.code },
      create: { code: dto.code, ...data },
      update: data,
    });
    return toRulePresetDto(preset);
  }
}

function sizeSummary(rows: RosterRow[]) {
  const bySize: Record<string, number> = {};
  for (const r of rows) bySize[r.size] = (bySize[r.size] ?? 0) + (r.quantity ?? 1);
  return {
    players: rows.length,
    garments: Object.values(bySize).reduce((a, b) => a + b, 0),
    bySize,
  };
}

function toShopData(dto: Partial<PrintShopDto>) {
  return {
    ...dto,
    minStrokeMm: dto.minStrokeMm as Prisma.InputJsonValue | undefined,
    vinylColors: dto.vinylColors as Prisma.InputJsonValue | undefined,
    garmentSizes: dto.garmentSizes as Prisma.InputJsonValue | undefined,
  } as Prisma.PrintShopProfileUncheckedUpdateInput;
}

function zoneData(z: AdminTemplateDto['zones'][number]) {
  return { ...z, rules: z.rules as Prisma.InputJsonValue | undefined };
}

function assertUniqueKeys(dto: AdminTemplateDto) {
  const dup = (arr: string[]) => arr.find((v, i) => arr.indexOf(v) !== i);
  const zone = dup(dto.zones.map((z) => z.key));
  const size = dup(dto.sizes.map((s) => s.label));
  if (zone || size) throw new BadRequestException(`Doublon : ${zone ?? size}`);
}
