-- Domaine personnalise du site Studio : rattachement et preuve DNS par TXT.
ALTER TABLE "StudioDesign" ADD COLUMN "webDomain" TEXT;
ALTER TABLE "StudioDesign" ADD COLUMN "webDomainToken" TEXT;
ALTER TABLE "StudioDesign" ADD COLUMN "webDomainVerifiedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "StudioDesign_webDomain_key" ON "StudioDesign"("webDomain");
