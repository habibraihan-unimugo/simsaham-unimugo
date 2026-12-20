import { execSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

export interface Local {
  dbUrl: string;
  apiUrl: string;
  publishableKey: string;
  secretKey: string;
}
declare module 'vitest' {
  export interface ProvidedContext {
    local: Local;
  }
}

/** Uji hanya pernah menyentuh stack Supabase LOKAL. */
export default function setup(project: TestProject) {
  const out = execSync('npx --no-install supabase status -o json', { cwd: '..', encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const s = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)) as Record<string, string>;
  if (!/127\.0\.0\.1|localhost/.test(s.DB_URL ?? '')) throw new Error('Supabase lokal tidak berjalan. Jalankan: npm run db:start');
  project.provide('local', { dbUrl: s.DB_URL!, apiUrl: s.API_URL!, publishableKey: s.PUBLISHABLE_KEY!, secretKey: s.SECRET_KEY! });
}
