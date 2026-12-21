-- Favoris et corbeille des créations du Studio (suppression douce).
ALTER TABLE "StudioDesign" ADD COLUMN "isFavorite" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StudioDesign" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- CreateTable : historique des versions (instantanés du document).
CREATE TABLE "StudioDesignVersion" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "thumbnail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioDesignVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudioDesignVersion_designId_createdAt_idx" ON "StudioDesignVersion"("designId", "createdAt");

-- AddForeignKey
ALTER TABLE "StudioDesignVersion" ADD CONSTRAINT "StudioDesignVersion_designId_fkey" FOREIGN KEY ("designId") REFERENCES "StudioDesign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
