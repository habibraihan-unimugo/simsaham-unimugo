import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));

/** URL dan kunci stack Supabase lokal. Gagal bila stack tidak berjalan. */
export function localSupabase() {
  let out = "";
  try {
    out = execSync("npx --no-install supabase status -o json", { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {}
  const s = out.includes("{") ? JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) : {};
  if (!/127\.0\.0\.1|localhost/.test(s.DB_URL ?? "")) {
    throw new Error("Supabase lokal tidak berjalan. Jalankan dulu: npm run db:start");
  }
  return { dbUrl: s.DB_URL, apiUrl: s.API_URL, publishableKey: s.PUBLISHABLE_KEY, secretKey: s.SECRET_KEY };
}

/** Isi cloudflare-engine/.dev.vars: rahasia engine saat berjalan di komputer sendiri. */
export const devVars = (s) =>
  `SUPABASE_URL=${s.apiUrl}\nSUPABASE_SECRET_KEY=${s.secretKey}\n` +
  "# Alamat `next dev`, dan port engine bila diakses lewat perantara.\n" +
  "WEB_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,http://localhost:8787\n";
