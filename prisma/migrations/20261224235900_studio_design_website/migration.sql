-- Site web depuis le Studio : adresse publique, instantane publie, vues reelles.
ALTER TABLE "StudioDesign" ADD COLUMN "webSlug" TEXT;
ALTER TABLE "StudioDesign" ADD COLUMN "webPublishedAt" TIMESTAMP(3);
ALTER TABLE "StudioDesign" ADD COLUMN "webDoc" JSONB;
ALTER TABLE "StudioDesign" ADD COLUMN "webViews" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "StudioDesign_webSlug_key" ON "StudioDesign"("webSlug");
