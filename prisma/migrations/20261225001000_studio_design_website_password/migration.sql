-- Mot de passe du site web publié depuis le Studio (empreinte scrypt).
ALTER TABLE "StudioDesign" ADD COLUMN "webPasswordHash" TEXT;
