import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: z.enum(['true', 'false']).default('false'),
  /** Sertifikat CA (PEM) Supabase. Bila diisi, sertifikat server diverifikasi penuh. */
  DATABASE_CA_CERT: z.string().optional(),
  SUPABASE_URL: z.url().transform((u) => u.replace(/\/+$/, '')),
  /** Hanya untuk proyek Supabase lama yang masih menandatangani JWT dengan HS256. */
  SUPABASE_JWT_SECRET: z.string().optional(),
  WEB_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((s) => s.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)),
  PORT: z.coerce.number().int().default(4000),
  /** Durasi nyata satu tick (= satu menit pasar) pada kecepatan 1x. */
  BASE_TICK_MS: z.coerce.number().int().min(50).default(1000),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Konfigurasi .env tidak valid:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
