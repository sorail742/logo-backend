import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3001),
  APP_URL: z.string().url().default('http://localhost:3000'),
  API_URL: z.string().url().default('http://localhost:3001'),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_ACTION_SECRET: z.string().min(32),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // « none » si le front et l'API sont sur deux domaines distincts (cookie alors sécurisé).
  REFRESH_COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  TOTP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, '32 octets encodés en hexadécimal'),
  GOOGLE_CLIENT_ID: z.string().optional(),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('Plateforme <no-reply@example.com>'),

  // Exécution des générations dans le processus API (sans worker séparé).
  // Mettre false uniquement si un worker BullMQ dédié tourne.
  JOBS_INLINE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),

  AI_PROVIDER: z.enum(['mock', 'groq']).default('mock'),
  // Groq (noms et slogans) : clé gratuite sur https://console.groq.com/keys
  // Sans clé, repli automatique sur le fournisseur de démonstration.
  GROQ_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  GROQ_MODEL: z.string().trim().min(1).default('openai/gpt-oss-120b'),
  // Cloudflare Workers AI (images du Studio, FLUX.1 schnell, quota gratuit
  // quotidien) : sans clés, repli sur les visuels de démonstration.
  CLOUDFLARE_ACCOUNT_ID: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  CLOUDFLARE_API_TOKEN: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),

  // Banque de photos du Studio (Pexels) : désactivée sans clé.
  PEXELS_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),

  // Détourage par IA du Studio (remove.bg) : désactivé sans clé.
  REMOVE_BG_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),

  // Stockage des fichiers générés (§11.1) : disque local en développement, S3/MinIO sinon.
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./storage'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('logo'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuration invalide :\n${issues}`);
  }
  return parsed.data;
}
